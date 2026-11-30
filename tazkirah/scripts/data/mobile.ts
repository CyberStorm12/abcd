/**
 * Exports the corpus as static JSON for the offline Android app (out/data/…).
 * Run after `next build` with BUILD_TARGET=android:  npm run android:data
 *
 *   quran/{surah}.json            alternative translations for the reader
 *   ayah/{ayahId}.json            hadiths quoting an ayah
 *   hadith/{c}/{chapter}.json     full narrations of a chapter (ar, bn, en, grades, quoted ayahs)
 *   hadith/{c}/refs.json          ref → chapter, for opening a single hadith
 *   search/quran.json             ayah texts for on-device search
 *   search/hadith/{c}.json        one searchable text per narration (Bengali, else English)
 *   library.json                  the verified reminder library
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { corpus } from "@/server/corpus";
import { citeBn } from "@/lib/citation";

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
const links = db
  .prepare(
    `SELECT l.ayah_id, h.collection, h.ref, h.grade_class, l.coverage, h.bn, h.en
     FROM ayah_hadith l JOIN hadith h ON h.id = l.hadith_id ORDER BY l.ayah_id, l.score DESC`,
  )
  .all() as { ayah_id: number; collection: string; ref: string; grade_class: string; coverage: number; bn: string | null; en: string | null }[];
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
const collections = db.prepare(`SELECT slug FROM collection ORDER BY ord`).all() as { slug: string }[];
for (const { slug } of collections) {
  const rows = db
    .prepare(`SELECT id, ref, chapter, in_chapter, ar, bn, en, grades, grade_class FROM hadith WHERE collection = ? ORDER BY seq`)
    .all(slug) as { id: number; ref: string; chapter: number; in_chapter: number; ar: string | null; bn: string | null; en: string | null; grades: string | null; grade_class: string }[];
  const chapters = new Map<number, unknown[]>();
  const refs: Record<string, number> = {};
  const search: unknown[] = [];
  for (const h of rows) {
    const list = chapters.get(h.chapter) ?? [];
    list.push({
      ref: h.ref,
      n: h.in_chapter,
      ar: h.ar,
      bn: h.bn,
      en: h.en,
      g: h.grade_class,
      gr: h.grades ? JSON.parse(h.grades) : [],
      q: quoted.get(h.id) ?? [],
    });
    chapters.set(h.chapter, list);
    refs[h.ref] = h.chapter;
    search.push([h.ref, h.chapter, h.bn ?? h.en ?? "", h.grade_class, h.bn ? 1 : 0]);
  }
  for (const [num, items] of chapters) write(`hadith/${slug}/${num}.json`, { items });
  write(`hadith/${slug}/refs.json`, refs);
  write(`search/hadith/${slug}.json`, search);
}

// ── reminder library ──
write("library.json", readFileSync(path.resolve("src/content/generated/library.json"), "utf8"));

console.log(`Wrote ${files} files: ${(bytes / 1e6).toFixed(1)} MB of JSON, ${(packed / 1e6).toFixed(1)} MB gzipped → ${path.relative(process.cwd(), OUT)}`);
