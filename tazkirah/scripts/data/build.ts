/**
 * Builds data/corpus.db from data/raw/ (see fetch.ts).
 *
 *  - surah / ayah            Quran: Uthmani Arabic + 3 Bengali + 1 English translation
 *  - collection / chapter / hadith   17 hadith books (Arabic, Bengali where available, English, grades)
 *  - quran_fts / hadith_fts  full-text search (Bengali, English, normalised Arabic)
 *  - ayah_hadith             hadiths whose Arabic text literally quotes an ayah
 *
 * Nothing here is generated: every text is copied verbatim from the sources;
 * only footnote markers (commentary) are removed from translations.
 */
import Database from "better-sqlite3";
import { readFileSync, existsSync, rmSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { normalizeArabic } from "../../src/lib/arabic";
import { citationNumber } from "../../src/lib/refs";
import { COLLECTIONS } from "../../src/content/collections";
import { SURAH_NAMES_BN } from "../../src/content/surah-names";
import { summarizeGrades, type Grade } from "../../src/lib/grades";

const RAW = path.resolve("data/raw");
const OUT = path.resolve("data/corpus.db");
const TMP = OUT + ".tmp";

const load = <T = any>(p: string): T => JSON.parse(readFileSync(path.join(RAW, p), "utf8"));

/** Bengali combining marks (ঁ ং ঃ ় া–ৄ ে ৈ ো ৌ ্ ৗ ৢ ৣ) + ZWNJ/ZWJ, kept inside tokens. */
const BN_MARKS = "\u0981\u0982\u0983\u09BC\u09BE\u09BF\u09C0\u09C1\u09C2\u09C3\u09C4\u09C7\u09C8\u09CB\u09CC\u09CD\u09D7\u09E2\u09E3\u200C\u200D";
const FTS_TOKENIZER = `unicode61 remove_diacritics 2 tokenchars '${BN_MARKS}'`;

function must(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

// ───────────────────────────── schema ─────────────────────────────
mkdirSync(path.dirname(OUT), { recursive: true });
if (existsSync(TMP)) rmSync(TMP);
const db = new Database(TMP);
db.pragma("journal_mode = OFF");
db.pragma("synchronous = OFF");

db.exec(`
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE surah (
  id INTEGER PRIMARY KEY, name_bn TEXT, name_ar TEXT, name_en TEXT, meaning_en TEXT,
  revelation TEXT, revelation_order INTEGER, ayah_count INTEGER, bismillah INTEGER,
  first_ayah_id INTEGER
);
CREATE TABLE ayah (
  id INTEGER PRIMARY KEY, surah INTEGER NOT NULL, ayah INTEGER NOT NULL, juz INTEGER,
  ar TEXT NOT NULL, ar_plain TEXT NOT NULL,
  bn_zakaria TEXT, bn_taisirul TEXT, bn_muhiuddin TEXT, en_sahih TEXT
);
CREATE UNIQUE INDEX ayah_key ON ayah(surah, ayah);
CREATE TABLE juz (id INTEGER PRIMARY KEY, first_ayah_id INTEGER, last_ayah_id INTEGER, start_surah INTEGER, start_ayah INTEGER);

CREATE TABLE collection (
  slug TEXT PRIMARY KEY, ord INTEGER, name_bn TEXT, name_en TEXT, name_ar TEXT,
  total INTEGER, has_bn INTEGER, graded INTEGER, source TEXT, grp TEXT
);
CREATE TABLE chapter (
  collection TEXT NOT NULL, num INTEGER NOT NULL, name_en TEXT, name_ar TEXT,
  count INTEGER DEFAULT 0, first_id INTEGER, is_tafsir INTEGER DEFAULT 0,
  PRIMARY KEY (collection, num)
);
CREATE TABLE hadith (
  id INTEGER PRIMARY KEY, collection TEXT NOT NULL, ref TEXT NOT NULL, seq REAL NOT NULL,
  chapter INTEGER, in_chapter INTEGER,
  ar TEXT, ar_plain TEXT, bn TEXT, en TEXT,
  grades TEXT, grade_class TEXT
);
CREATE UNIQUE INDEX hadith_key ON hadith(collection, ref);
CREATE INDEX hadith_chapter ON hadith(collection, chapter, seq);

CREATE TABLE ayah_hadith (
  ayah_id INTEGER NOT NULL, hadith_id INTEGER NOT NULL, score REAL NOT NULL, coverage REAL NOT NULL,
  PRIMARY KEY (ayah_id, hadith_id)
) WITHOUT ROWID;
CREATE INDEX ayah_hadith_rev ON ayah_hadith(hadith_id);
`);

// ───────────────────────────── Quran ─────────────────────────────
console.log("Quran…");
const chapters = load("quran/chapters-en.json").chapters as any[];
const uthmani = load("quran/uthmani.json").verses as any[];
const imlaei = load("quran/imlaei.json").verses as any[];
const zakaria = load("quran/bn-zakaria.json").translations as any[];
const taisirul = load("quran/bn-taisirul.json").translations as any[];
const sahih = load("quran/en-sahih.json").translations as any[];
const muhiuddin = load("quran/bn-muhiuddin.json").quran as any[];
const juzs = load("quran/juzs.json").juzs as any[];

for (const arr of [uthmani, imlaei, zakaria, taisirul, sahih, muhiuddin]) {
  must(arr.length === 6236, `Expected 6236 verses, got ${arr.length}`);
}

const stripTags = (s: string) => s.replace(/<sup[^>]*>.*?<\/sup>/g, "").replace(/<[^>]+>/g, "");
const cleanBn = (s: string) =>
  stripTags(s)
    .replace(/^\s*[০-৯0-9]+\.\s+/, "") // a few source lines repeat the verse number ("১. আলিফ- লাম- মিম")
    .replace(/\s*\[[০-৯0-9]+\]/g, "") // translator footnote markers (commentary) removed
    .replace(/\s+([।,;:?!])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim()
    .normalize("NFC");
const cleanEn = (s: string) => stripTags(s).replace(/\s{2,}/g, " ").trim();

const juzOf = new Map<string, number>();
for (const j of juzs) {
  for (const [s, range] of Object.entries(j.verse_mapping as Record<string, string>)) {
    const [a, b] = range.split("-").map(Number);
    for (let v = a; v <= b; v++) juzOf.set(`${s}:${v}`, j.juz_number);
  }
}

const insAyah = db.prepare(
  `INSERT INTO ayah (id, surah, ayah, juz, ar, ar_plain, bn_zakaria, bn_taisirul, bn_muhiuddin, en_sahih)
   VALUES (?,?,?,?,?,?,?,?,?,?)`,
);
const ayahPlain: { id: number; words: string[] }[] = [];
db.transaction(() => {
  for (let i = 0; i < 6236; i++) {
    const u = uthmani[i];
    const [s, a] = u.verse_key.split(":").map(Number);
    must(imlaei[i].verse_key === u.verse_key, `imlaei misaligned at ${u.verse_key}`);
    must(muhiuddin[i].chapter === s && muhiuddin[i].verse === a, `muhiuddin misaligned at ${u.verse_key}`);
    const plain = normalizeArabic(imlaei[i].text_imlaei);
    ayahPlain.push({ id: u.id, words: plain.split(" ").filter(Boolean) });
    insAyah.run(
      u.id, s, a, juzOf.get(u.verse_key) ?? null,
      u.text_uthmani.trim(), plain,
      cleanBn(zakaria[i].text), cleanBn(taisirul[i].text), cleanBn(muhiuddin[i].text), cleanEn(sahih[i].text),
    );
  }
})();

const insSurah = db.prepare(`INSERT INTO surah VALUES (?,?,?,?,?,?,?,?,?,?)`);
db.transaction(() => {
  for (const c of chapters) {
    const first = db.prepare(`SELECT id FROM ayah WHERE surah=? AND ayah=1`).get(c.id) as { id: number };
    insSurah.run(
      c.id, SURAH_NAMES_BN[c.id - 1], c.name_arabic, c.name_simple, c.translated_name?.name ?? null,
      c.revelation_place, c.revelation_order, c.verses_count, c.bismillah_pre ? 1 : 0, first.id,
    );
  }
})();
const insJuz = db.prepare(`INSERT OR IGNORE INTO juz VALUES (?,?,?,?,?)`);
for (const j of juzs) {
  const firstSurah = Object.keys(j.verse_mapping).map(Number).sort((a, b) => a - b)[0];
  const firstAyah = Number(String(j.verse_mapping[firstSurah]).split("-")[0]);
  insJuz.run(j.juz_number, j.first_verse_id, j.last_verse_id, firstSurah, firstAyah);
}

// ───────────────────────────── Hadith ─────────────────────────────
console.log("Hadith…");
const insCollection = db.prepare(`INSERT INTO collection VALUES (?,?,?,?,?,?,?,?,?,?)`);
const insChapter = db.prepare(
  `INSERT OR IGNORE INTO chapter (collection, num, name_en, name_ar, is_tafsir) VALUES (?,?,?,?,?)`,
);
const insHadith = db.prepare(
  `INSERT INTO hadith (collection, ref, seq, chapter, in_chapter, ar, ar_plain, bn, en, grades, grade_class)
   VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
);

const cleanHadithBn = (s: string) =>
  s
    .replace(/^[\s।.​]+/, "")
    .normalize("NFC")
    .replace(/^রেওয়ায়ত\s*[০-৯0-9]+\s*[.।]?\s*/, "") // Muwatta print-edition counter (not a citation)
    .replace(/\s{2,}/g, " ")
    .trim();
const cleanHadithEn = (s: string) => stripTags(s).replace(/\s{2,}/g, " ").trim();
const isTafsirChapter = (name: string) => /tafs[ei]e?r|commentary on the qur/i.test(name);

let skipped = 0;
const usedRefs = new Map<string, Set<string>>();

function uniqueRef(collection: string, ref: string) {
  const set = usedRefs.get(collection) ?? new Set<string>();
  usedRefs.set(collection, set);
  let candidate = ref;
  let n = 1;
  while (set.has(candidate)) candidate = `${ref}${String.fromCharCode(96 + ++n)}`; // rare duplicates → 12b, 12c…
  set.add(candidate);
  return candidate;
}

db.transaction(() => {
  COLLECTIONS.forEach((meta, ord) => {
    let total = 0;
    if (meta.source === "fawazahmed0") {
      const dir = `hadith/${meta.slug}`;
      const ara = load(`${dir}/ara.json`);
      const eng = load(`${dir}/eng.json`);
      const ben = meta.hasBn ? load(`${dir}/ben.json`) : null;
      const sections = eng.metadata.sections as Record<string, string>;
      for (const [num, name] of Object.entries(sections)) {
        if (Number(num) === 0 && !name) continue;
        insChapter.run(meta.slug, Number(num), name || meta.en, null, isTafsirChapter(name) ? 1 : 0);
      }
      const hs = eng.hadiths as any[];
      must(ara.hadiths.length === hs.length, `${meta.slug}: ara/eng length mismatch`);
      if (ben) must(ben.hadiths.length === hs.length, `${meta.slug}: ben/eng length mismatch`);
      hs.forEach((h, i) => {
        const a = ara.hadiths[i];
        const b = ben?.hadiths[i];
        must(a.hadithnumber === h.hadithnumber, `${meta.slug}: misaligned at ${h.hadithnumber}`);
        if (b) must(b.hadithnumber === h.hadithnumber, `${meta.slug}: bn misaligned at ${h.hadithnumber}`);
        const arText = (a.text ?? "").trim();
        const enText = cleanHadithEn(h.text ?? "");
        const bnText = b ? cleanHadithBn(b.text ?? "") : "";
        if (!arText && !enText && !bnText) return void skipped++;
        // Sahih Muslim is cited by Fuad Abdul-Baqi numbering (sunnah.com style: 82a, 82b…)
        let rawNum: string | number = h.hadithnumber;
        if (meta.slug === "muslim") {
          if (h.arabicnumber == null || h.arabicnumber === "") return void skipped++;
          rawNum = String(h.arabicnumber);
        }
        const ref = uniqueRef(meta.slug, citationNumber(rawNum));
        const grades: Grade[] = (h.grades ?? []).map((g: Grade) => ({ name: g.name, grade: String(g.grade).trim() }));
        insHadith.run(
          meta.slug, ref, Number(h.hadithnumber), h.reference?.book ?? null, h.reference?.hadith ?? null,
          arText, normalizeArabic(arText), bnText || null, enText || null,
          grades.length ? JSON.stringify(grades) : null, summarizeGrades(grades, meta.sahihByDefault),
        );
        total++;
      });
    } else {
      const book = load(`extra/${meta.slug}.json`);
      for (const c of book.chapters as any[]) {
        insChapter.run(meta.slug, c.id, c.english || null, c.arabic || null, isTafsirChapter(c.english ?? "") ? 1 : 0);
      }
      const perChapter = new Map<number, number>();
      for (const h of book.hadiths as any[]) {
        const arText = (h.arabic ?? "").trim();
        const narrator = (h.english?.narrator ?? "").trim();
        const body = (h.english?.text ?? "").trim();
        const enText = cleanHadithEn([narrator, body].filter(Boolean).join(" "));
        if (!arText && !enText) {
          skipped++;
          continue;
        }
        const k = (perChapter.get(h.chapterId) ?? 0) + 1;
        perChapter.set(h.chapterId, k);
        insHadith.run(
          meta.slug, uniqueRef(meta.slug, String(h.idInBook)), h.idInBook, h.chapterId, k,
          arText, normalizeArabic(arText), null, enText || null, null, "unknown",
        );
        total++;
      }
    }
    insCollection.run(meta.slug, ord, meta.bn, meta.en, meta.ar, total, meta.hasBn ? 1 : 0, meta.graded ? 1 : 0, meta.source, meta.group);
    console.log(`  ${meta.slug.padEnd(16)} ${total}`);
  });
})();
console.log(`  (skipped ${skipped} empty placeholder entries)`);

db.exec(`
UPDATE chapter SET
  count = (SELECT COUNT(*) FROM hadith h WHERE h.collection = chapter.collection AND h.chapter = chapter.num),
  first_id = (SELECT MIN(id) FROM hadith h WHERE h.collection = chapter.collection AND h.chapter = chapter.num);
DELETE FROM chapter WHERE count = 0;
`);

// ───────────────────────────── full-text search ─────────────────────────────
console.log("Search index…");
// unicode61 treats Bengali vowel signs / virama / nukta as separators unless declared
// token characters — without this "নামাজ" would be indexed as "ন ম জ".
db.exec(`
CREATE VIRTUAL TABLE quran_fts USING fts5(
  bn_zakaria, bn_taisirul, bn_muhiuddin, en_sahih, ar_plain,
  content='ayah', content_rowid='id', tokenize="${FTS_TOKENIZER}"
);
INSERT INTO quran_fts(quran_fts) VALUES('rebuild');
CREATE VIRTUAL TABLE hadith_fts USING fts5(
  bn, en, ar_plain,
  content='hadith', content_rowid='id', tokenize="${FTS_TOKENIZER}"
);
INSERT INTO hadith_fts(hadith_fts) VALUES('rebuild');
`);
{
  // self-check: a Bengali word must survive tokenisation intact
  const probe = db.prepare(`SELECT COUNT(*) n FROM quran_fts WHERE quran_fts MATCH ?`);
  const whole = (probe.get(`bn_zakaria: "সালাত"`) as { n: number }).n;
  const split = (probe.get(`bn_zakaria: "স ল ত"`) as { n: number }).n;
  must(whole > 50 && split === 0, `Bengali tokenisation broken (whole=${whole}, split=${split})`);
}

// ─────────────── ayah ↔ hadith: literal quotations of an ayah inside a hadith ───────────────
console.log("Linking hadith that quote ayahs…");
const N = 4;
const wordIds = new Map<string, number>();
const toId = (w: string) => {
  let id = wordIds.get(w);
  if (id === undefined) wordIds.set(w, (id = wordIds.size));
  return id;
};
const grams = new Map<string, number[]>(); // "a,b,c,d" → [ayahId, pos, ayahId, pos, …]
const gramTotal = new Map<number, number>();
for (const { id, words } of ayahPlain) {
  if (words.length < N) continue; // too short to attribute reliably
  const ids = words.map(toId);
  const count = ids.length - N + 1;
  gramTotal.set(id, count);
  for (let p = 0; p < count; p++) {
    const key = ids.slice(p, p + N).join(",");
    const list = grams.get(key) ?? [];
    list.push(id, p);
    grams.set(key, list);
  }
}

const tafsirChapters = new Set(
  (db.prepare(`SELECT collection || ':' || num AS k FROM chapter WHERE is_tafsir = 1`).all() as { k: string }[]).map((r) => r.k),
);
const weight: Record<string, number> = { bukhari: 0.3, muslim: 0.25 };
const insLink = db.prepare(`INSERT OR REPLACE INTO ayah_hadith VALUES (?,?,?,?)`);
const rows = db.prepare(`SELECT id, collection, chapter, ar_plain, grade_class FROM hadith WHERE ar_plain <> ''`).iterate() as Iterable<{
  id: number; collection: string; chapter: number; ar_plain: string; grade_class: string;
}>;
type Link = [number, number, number, number];
const candidates: { link: Link; partialKey: string | null }[] = [];
const spanUse = new Map<string, number>();
for (const h of rows) {
  const ids = h.ar_plain.split(" ").map((w) => wordIds.get(w) ?? -1);
  const hits = new Map<number, Set<number>>();
  for (let i = 0; i + N <= ids.length; i++) {
    const win = ids.slice(i, i + N);
    if (win.includes(-1)) continue;
    const list = grams.get(win.join(","));
    if (!list) continue;
    for (let k = 0; k < list.length; k += 2) {
      const set = hits.get(list[k]) ?? new Set<number>();
      set.add(list[k + 1]);
      hits.set(list[k], set);
    }
  }
  for (const [ayahId, set] of hits) {
    const total = gramTotal.get(ayahId)!;
    const matched = set.size;
    const coverage = matched / total;
    // longest run of consecutive matched 4-grams (run of k grams = k+3 consecutive words)
    let longest = 0;
    let run = 0;
    let prev = -2;
    for (const p of [...set].sort((a, b) => a - b)) {
      run = p === prev + 1 ? run + 1 : 1;
      prev = p;
      longest = Math.max(longest, run);
    }
    let opening = 0; // hadiths often name an ayah by quoting its first words
    while (set.has(opening)) opening++;
    let runStart = -1; // start of the longest run, used to detect shared formulas
    {
      let r = 0;
      let pv = -2;
      for (const p of [...set].sort((a, b) => a - b)) {
        r = p === pv + 1 ? r + 1 : 1;
        pv = p;
        if (r === longest) runStart = p - r + 1;
      }
    }
    const quoted =
      coverage >= 0.999 || // whole ayah
      (coverage >= 0.5 && matched >= 2) || // most of it
      longest >= 5 || // 8+ consecutive words
      opening >= 3; // its first 6+ words
    if (!quoted) continue;
    const score =
      coverage +
      Math.min(longest, 10) / 20 +
      (tafsirChapters.has(`${h.collection}:${h.chapter}`) ? 0.6 : 0) +
      (weight[h.collection] ?? 0.1) +
      (h.grade_class === "sahih" || h.grade_class === "hasan" ? 0.1 : 0);
    const partialKey = coverage < 0.5 ? `${ayahId}:${runStart}:${longest}` : null;
    if (partialKey) spanUse.set(partialKey, (spanUse.get(partialKey) ?? 0) + 1);
    candidates.push({ link: [ayahId, h.id, Math.round(score * 1000) / 1000, Math.round(coverage * 1000) / 1000], partialKey });
  }
}
// A partial match whose exact span recurs in many hadiths is a shared formula
// (e.g. "له الملك وله الحمد وهو على كل شيء قدير" in dhikr), not a quotation of that ayah.
const links = candidates.filter((c) => !c.partialKey || (spanUse.get(c.partialKey) ?? 0) <= 50).map((c) => c.link);
console.log(`  dropped ${candidates.length - links.length} formula matches`);
if (process.env.DEBUG_SPANS) console.log([...spanUse].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => `${k}=${n}`).join("  "));
// keep the strongest 40 per ayah
links.sort((a, b) => a[0] - b[0] || b[2] - a[2]);
let kept = 0;
db.transaction(() => {
  let current = -1;
  let n = 0;
  for (const l of links) {
    if (l[0] !== current) {
      current = l[0];
      n = 0;
    }
    if (n++ < 40) {
      insLink.run(...l);
      kept++;
    }
  }
})();
const linkedAyahs = (db.prepare(`SELECT COUNT(DISTINCT ayah_id) n FROM ayah_hadith`).get() as { n: number }).n;
console.log(`  ${kept} links across ${linkedAyahs} ayahs`);

// ───────────────────────────── finish ─────────────────────────────
const stamp = new Date().toISOString();
db.prepare(`INSERT INTO meta VALUES ('built_at', ?)`).run(stamp);
db.prepare(`INSERT INTO meta VALUES ('sources', ?)`).run(
  JSON.stringify({
    quran: "api.quran.com v4 (Uthmani, Imlaei; bn: Abu Bakr Zakaria #213, Taisirul Quran #161; en: Saheeh International #20) + fawazahmed0/quran-api (bn: Muhiuddin Khan)",
    hadith: "fawazahmed0/hadith-api@1 (ara/ben/eng + grades); AhmedBaset/hadith-json v1.2.0 (sunnah.com: ar/en)",
  }),
);
db.exec("ANALYZE; VACUUM;");
db.close();
if (existsSync(OUT)) rmSync(OUT);
renameSync(TMP, OUT);
console.log(`Wrote ${OUT}`);
