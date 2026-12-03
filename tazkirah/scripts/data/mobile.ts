/**
 * Exports the corpus as static JSON for the offline Android app (out/data/…).
 * Run after `next build` with BUILD_TARGET=android:  npm run android:data
 *
 *   quran/{surah}.json            alternative translations for the reader
 *   ayah/{ayahId}.json            hadiths quoting an ayah (an Arabic excerpt when there is no translation)
 *   hadith/{c}/{chapter}.json     full narrations of a chapter (ar, bn, en, grades, quoted ayahs, merged
 *                                 numbers), and the last/first ref of the chapters before/after it
 *   hadith/{c}/refs.json          ref → chapter; "=ref" for a number the source merged into another record
 *   search/quran.json             ayah texts for on-device search
 *   search/hadith/{bn,en,ar}/{c}.json  [ref, chapter, text, grade] for each narration that has that text
 *                                 (Bengali, English, normalised Arabic)
 *   search/hadith/index.json      the collections with a file for each script, in collection order
 *   search/vocab-{bn,en}.json     [word, how often] for every word of the searched texts, most used first:
 *                                 near spellings and pasted texts (src/lib/search-fuzzy.ts, search-vocab.ts)
 *   books/{c}.json                the printed Bangla books' numbers (bukhari, muslim): edition → number →
 *                                 ["ref", "ref|part"], for "বুখারী আধুনিক ৬৯৫" (scripts/data/book-numbers.ts);
 *                                 the chapter files give each record its own as `bk`
 *   library.json                  the verified reminder library
 *   duas.json                     the dua pages (দোয়া ও যিকির, সকাল-সন্ধ্যার আমল, কুরআনের দোয়া), from
 *                                 src/content/generated/duas.json (scripts/data/duas.ts)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { corpus } from "@/server/corpus";
import { citeBn } from "@/lib/citation";
import { quoteExcerpt } from "@/lib/arabic";
import type { BookIndex, BookNum } from "@/lib/book-numbers";

const OUT = path.resolve(process.argv[2] ?? "out/data");
const db = corpus();
let files = 0;
let bytes = 0;
let packed = 0;
/**
 * Every file is stored gzipped as `.jsonz` (not `.gz`: Android's asset packager silently
 * un-gzips `.gz` assets). The app inflates it on the phone (see lib/app-data.ts).
 */
const write = (rel: string, data: unknown) => {
  const file = path.join(OUT, rel + "z");
  mkdirSync(path.dirname(file), { recursive: true });
  const json = Buffer.from(typeof data === "string" ? data : JSON.stringify(data));
  const gz = gzipSync(json, { level: 9 });
  writeFileSync(file, gz);
  files++;
  bytes += json.length;
  packed += gz.length;
};

// ── Quran ──
const ayahs = db
  .prepare(`SELECT id, surah, ayah, ar, bn_zakaria, bn_taisirul, bn_muhiuddin, en_sahih, ar_plain FROM ayah ORDER BY id`)
  .all() as { id: number; surah: number; ayah: number; ar: string; bn_zakaria: string; bn_taisirul: string; bn_muhiuddin: string; en_sahih: string; ar_plain: string }[];
const linkCounts = new Map<number, number>();
for (const r of db.prepare(`SELECT ayah_id, COUNT(*) n FROM ayah_hadith GROUP BY ayah_id`).all() as { ayah_id: number; n: number }[]) {
  linkCounts.set(r.ayah_id, r.n);
}
for (let s = 1; s <= 114; s++) {
  const list = ayahs.filter((a) => a.surah === s);
  write(`quran/${s}.json`, {
    ids: list.map((a) => a.id),
    ar: list.map((a) => a.ar),
    links: list.map((a) => linkCounts.get(a.id) ?? 0),
    zakaria: list.map((a) => a.bn_zakaria),
    taisirul: list.map((a) => a.bn_taisirul),
    muhiuddin: list.map((a) => a.bn_muhiuddin),
    en: list.map((a) => a.en_sahih),
  });
}
write("search/quran.json", ayahs.map((a) => [a.id, a.surah, a.ayah, a.bn_zakaria, a.bn_taisirul, a.en_sahih, a.ar_plain]));

// ── ayah → hadith quotations ──
const ayahPlain = new Map(ayahs.map((a) => [a.id, a.ar_plain]));
const links = db
  .prepare(
    `SELECT l.ayah_id, h.collection, h.ref, h.grade_class, l.coverage, h.bn, h.en, h.ar
     FROM ayah_hadith l JOIN hadith h ON h.id = l.hadith_id ORDER BY l.ayah_id, l.score DESC`,
  )
  .all() as { ayah_id: number; collection: string; ref: string; grade_class: string; coverage: number; bn: string | null; en: string | null; ar: string | null }[];
const byAyah = new Map<number, unknown[]>();
for (const l of links) {
  const list = byAyah.get(l.ayah_id) ?? [];
  list.push({
    collection: l.collection,
    ref: l.ref,
    citation: citeBn(`${l.collection}:${l.ref}`),
    grade: l.grade_class,
    coverage: l.coverage,
    bn: l.bn,
    en: l.bn ? null : l.en,
    // only for narrations with no translation (Sunan ad-Darimi): the words around the quotation
    ar: !l.bn && !l.en && l.ar ? quoteExcerpt(l.ar, ayahPlain.get(l.ayah_id) ?? "") : null,
  });
  byAyah.set(l.ayah_id, list);
}
for (const [id, items] of byAyah) write(`ayah/${id}.json`, { items });

// ── hadith ──
const quoted = new Map<number, [number, number][]>();
for (const r of db
  .prepare(`SELECT l.hadith_id, a.surah, a.ayah FROM ayah_hadith l JOIN ayah a ON a.id = l.ayah_id ORDER BY a.id`)
  .all() as { hadith_id: number; surah: number; ayah: number }[]) {
  const list = quoted.get(r.hadith_id) ?? [];
  list.push([r.surah, r.ayah]);
  quoted.set(r.hadith_id, list);
}
const aliasRows = db.prepare(`SELECT collection, ref, canonical, seq FROM hadith_alias ORDER BY collection, seq`).all() as {
  collection: string; ref: string; canonical: string; seq: number;
}[];
type SearchRow = [ref: string, chapter: number, text: string, grade: string];
const SCRIPTS = ["bn", "en", "ar"] as const;
const searchIndex: Record<(typeof SCRIPTS)[number], string[]> = { bn: [], en: [], ar: [] };
const collections = db.prepare(`SELECT slug FROM collection ORDER BY ord`).all() as { slug: string }[];
for (const { slug } of collections) {
  const rows = db
    .prepare(`SELECT id, ref, seq, chapter, in_chapter, ar, ar_plain, bn, en, grades, grade_class FROM hadith WHERE collection = ? ORDER BY seq, id`)
    .all(slug) as {
      id: number; ref: string; seq: number; chapter: number; in_chapter: number | null; ar: string | null; ar_plain: string | null;
      bn: string | null; en: string | null; grades: string | null; grade_class: string;
    }[];
  // numbers the source merged into one record: 301 holds 299 and 300
  const aliases = aliasRows.filter((a) => a.collection === slug);
  const merged = new Map<string, { ref: string; seq: number }[]>();
  for (const a of aliases) merged.set(a.canonical, [...(merged.get(a.canonical) ?? []), { ref: a.ref, seq: a.seq }]);

  // the printed Bangla books' numbers (hadith_book, when this corpus has it)
  const bookRows = (
    db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'hadith_book'`).get()
      ? db.prepare(`SELECT ref, edition, num, part FROM hadith_book WHERE collection = ? ORDER BY edition, num, ord`).all(slug)
      : []
  ) as { ref: string; edition: BookNum["e"]; num: number; part: string | null }[];
  const bookNums = new Map<string, BookNum[]>();
  const bookIndex: BookIndex = {};
  for (const b of bookRows) {
    bookNums.set(b.ref, [...(bookNums.get(b.ref) ?? []), b.part ? { e: b.edition, n: b.num, p: b.part } : { e: b.edition, n: b.num }]);
    const byNum = (bookIndex[b.edition] ??= {});
    const entry = b.part ? `${b.ref}|${b.part}` : b.ref;
    const list = (byNum[String(b.num)] ??= []);
    if (!list.some((x) => x === b.ref || x.startsWith(`${b.ref}|`))) list.push(entry);
  }
  if (bookRows.length) write(`books/${slug}.json`, bookIndex);

  const chapters = new Map<number, { ref: string }[]>();
  const refs: Record<string, number | string> = {};
  const search: Record<(typeof SCRIPTS)[number], SearchRow[]> = { bn: [], en: [], ar: [] };
  for (const h of rows) {
    const list = chapters.get(h.chapter) ?? [];
    const m = merged.get(h.ref);
    list.push({
      ref: h.ref,
      n: h.in_chapter,
      ar: h.ar,
      bn: h.bn,
      en: h.en,
      g: h.grade_class,
      gr: h.grades ? JSON.parse(h.grades) : [],
      q: quoted.get(h.id) ?? [],
      ...(bookNums.has(h.ref) ? { bk: bookNums.get(h.ref) } : {}),
      ...(m ? { merged: [...m, { ref: h.ref, seq: h.seq }].sort((x, y) => x.seq - y.seq).map((x) => x.ref) } : {}),
    } as { ref: string });
    chapters.set(h.chapter, list);
    refs[h.ref] = h.chapter;
    if (h.bn) search.bn.push([h.ref, h.chapter, h.bn, h.grade_class]);
    if (h.en) search.en.push([h.ref, h.chapter, h.en, h.grade_class]);
    if (h.ar_plain) search.ar.push([h.ref, h.chapter, h.ar_plain, h.grade_class]);
  }
  for (const a of aliases) refs[a.ref] = `=${a.canonical}`;

  // previous/next across chapters, in the order the chapter list shows them
  const nums = [...chapters.keys()].sort((x, y) => x - y);
  nums.forEach((num, k) => {
    const items = chapters.get(num)!;
    const before = k > 0 ? chapters.get(nums[k - 1])!.slice(-1)[0].ref : undefined;
    const after = k + 1 < nums.length ? chapters.get(nums[k + 1])![0].ref : undefined;
    write(`hadith/${slug}/${num}.json`, { items, ...(before ? { before } : {}), ...(after ? { after } : {}) });
  });
  write(`hadith/${slug}/refs.json`, refs);
  for (const script of SCRIPTS) {
    if (!search[script].length) continue;
    write(`search/hadith/${script}/${slug}.json`, search[script]);
    searchIndex[script].push(slug);
  }

  // files an older export left behind: the one-file-per-book search and chapters that no longer exist
  rmSync(path.join(OUT, `search/hadith/${slug}.jsonz`), { force: true });
  const dir = path.join(OUT, `hadith/${slug}`);
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) if (/^\d+\.jsonz$/.test(f) && !chapters.has(Number(f.slice(0, -6)))) rmSync(path.join(dir, f));
  }
}
write("search/hadith/index.json", searchIndex);

// ── the search's vocabulary (search_vocab, when this corpus has it) ──
if (db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'search_vocab'`).get()) {
  for (const script of ["bn", "en"] as const) {
    const rows = db.prepare(`SELECT token, n FROM search_vocab WHERE script = ? ORDER BY n DESC, token`).raw().all(script) as [string, number][];
    write(`search/vocab-${script}.json`, rows);
  }
}

// ── reminder library ──
write("library.json", readFileSync(path.resolve("src/content/generated/library.json"), "utf8"));

// ── the dua pages (re-serialised without the indentation) ──
write("duas.json", JSON.parse(readFileSync(path.resolve("src/content/generated/duas.json"), "utf8")));

console.log(`Wrote ${files} files: ${(bytes / 1e6).toFixed(1)} MB of JSON, ${(packed / 1e6).toFixed(1)} MB gzipped → ${path.relative(process.cwd(), OUT)}`);
