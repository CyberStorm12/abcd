/**
 * Checks on data/corpus.db as built by scripts/data/build.ts (run `npm run data:build` first).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  CHAPTER_PAGE_SIZE,
  chapterHadiths,
  chapterPosition,
  corpus,
  getAyahPlain,
  getHadith,
  listChapters,
  listCollections,
  resolveRef,
} from "@/server/corpus";
import { normalizeArabic, quoteExcerpt } from "@/lib/arabic";
import { gradeBn, graderBn, type Grade } from "@/lib/grades";

const db = corpus();

test("every narration sits in a listed chapter, and the chapters add up to the book's total", () => {
  for (const c of listCollections()) {
    const rows = (db.prepare(`SELECT COUNT(*) n FROM hadith WHERE collection = ?`).get(c.slug) as { n: number }).n;
    const inChapters = listChapters(c.slug).reduce((n, ch) => n + ch.count, 0);
    assert.equal(c.total, rows, c.slug);
    assert.equal(inChapters, rows, c.slug);
  }
  const orphans = db.prepare(`SELECT collection, ref FROM hadith h WHERE NOT EXISTS (SELECT 1 FROM chapter c WHERE c.collection = h.collection AND c.num = h.chapter)`).all();
  assert.deepEqual(orphans, []);
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM hadith WHERE collection = 'bukhari' AND chapter = 0`).get() as { n: number }).n, 0);
});

test("every chapter has a Bengali name for the app's chapter list", () => {
  const names = JSON.parse(readFileSync(path.resolve("src/content/chapter-names-bn.json"), "utf8")) as Record<string, Record<string, string>>;
  for (const c of listCollections()) {
    const nums = listChapters(c.slug).map((ch) => String(ch.num));
    assert.deepEqual(Object.keys(names[c.slug] ?? {}).sort(), [...nums].sort(), c.slug);
  }
});

test("a record the source repeats under several numbers is stored once", () => {
  const twins = db
    .prepare(`SELECT a.collection, a.ref, b.ref AS next FROM hadith a JOIN hadith b ON b.id = a.id + 1 AND b.collection = a.collection WHERE a.ar <> '' AND a.ar = b.ar`)
    .all();
  assert.deepEqual(twins, []);
  // bukhari 299 and 300 are part of 301's record
  const h301 = getHadith("bukhari", "301")!;
  assert.deepEqual(h301.merged, ["299", "300", "301"]);
  assert.equal(h301.alias, undefined);
  const h299 = getHadith("bukhari", "299")!;
  assert.equal(h299.ref, "301");
  assert.equal(h299.alias, "299");
  // 2172 → 2173, and empty numbers after a merged record (5710, 5711 → 5709)
  assert.equal(getHadith("bukhari", "2172")?.ref, "2173");
  const h5710 = getHadith("bukhari", "5710")!;
  assert.equal(h5710.ref, "5709");
  assert.deepEqual(h5710.merged, ["5709", "5710", "5711"]);
  assert.equal(h5710.chapter, 76);
  assert.equal(h5710.in_chapter, null);
  // sub-numbers of one hadith keep the first: tirmidhi 2815b → 2815
  assert.equal(getHadith("tirmidhi", "2815b")?.ref, "2815");
  assert.equal(getHadith("bukhari", "999999"), undefined);
});

test("references cited by reminders still resolve, merged numbers included", () => {
  const r = resolveRef("bukhari:2356");
  assert.ok(r?.kind === "hadith");
  assert.equal(r.hadith.ref, "2357");
  assert.equal(r.hadith.alias, "2356");
  assert.ok(r.hadith.bn?.includes("যে ব্যক্তি কোন মুসলিমদের অর্থ সম্পদ (যা তার জিম্মায় আছে) আত্মসাৎ করার উদ্দেশে মিথ্যা কসম খায়"));
  const dir = path.resolve("src/content/passages");
  const missing: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    for (const p of JSON.parse(readFileSync(path.join(dir, f), "utf8")) as { ref: string }[]) {
      if (!resolveRef(p.ref)) missing.push(`${f}: ${p.ref}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("a Bengali text is shown only under the number it translates", () => {
  assert.equal(getHadith("ibnmajah", "894")?.bn, null);
  assert.ok(getHadith("ibnmajah", "895")?.bn?.includes("হে আলী! তুমি কুকুরের ন্যায় বসো না"));
  // the same wording through two chains, translated alike
  assert.equal(getHadith("nasai", "3621")?.bn, getHadith("nasai", "3622")?.bn);
});

test("shamail 70–71 have a chapter", () => {
  assert.equal(getHadith("shamail", "70")?.chapter, 57);
  assert.equal(getHadith("shamail", "71")?.chapter, 57);
});

test("grades follow the graders: majority, severe gradings, '-' and mursal", () => {
  assert.equal(getHadith("nasai", "105")?.grade_class, "sahih");
  assert.equal(getHadith("abudawud", "3314")?.grade_class, "daif");
  assert.equal(getHadith("malik", "146")?.grade_class, "daif");
  assert.equal(getHadith("ibnmajah", "2635")?.grade_class, "daif"); // "Batil"
});

test("every grading in the corpus reads in Bengali", () => {
  const latin: string[] = [];
  for (const r of db.prepare(`SELECT DISTINCT grades FROM hadith WHERE grades IS NOT NULL`).all() as { grades: string }[]) {
    for (const g of JSON.parse(r.grades) as Grade[]) {
      if (/[A-Za-z0-9]/.test(gradeBn(g.grade))) latin.push(g.grade);
      if (/[A-Za-z]/.test(graderBn(g.name))) latin.push(g.name);
    }
  }
  assert.deepEqual([...new Set(latin)], []);
});

test("the web back link's page holds the narration", () => {
  for (const [c, ref] of [["muslim", "82a"], ["bukhari", "399"], ["bukhari", "7"], ["shamail", "71"]]) {
    const h = getHadith(c, ref)!;
    const page = Math.ceil(chapterPosition(h) / CHAPTER_PAGE_SIZE);
    const list = chapterHadiths(c, h.chapter!, (page - 1) * CHAPTER_PAGE_SIZE, CHAPTER_PAGE_SIZE);
    assert.ok(list.some((x) => x.ref === h.ref), `${c}:${ref} on page ${page}`);
  }
  assert.ok(Math.ceil(chapterPosition(getHadith("muslim", "82a")!) / CHAPTER_PAGE_SIZE) > 1);
});

test("Sunan ad-Darimi is Arabic only, and its ayah quotations get an Arabic excerpt", () => {
  const darimi = listCollections().find((c) => c.slug === "darimi")!;
  assert.equal(darimi.has_bn, 0);
  assert.equal(darimi.has_en, 0);
  assert.equal(listCollections().find((c) => c.slug === "ahmad")!.has_en, 1);
  const ayahId = (db.prepare(`SELECT id FROM ayah WHERE surah = 11 AND ayah = 114`).get() as { id: number }).id;
  const h = getHadith("darimi", "66")!;
  const ex = quoteExcerpt(h.ar!, getAyahPlain(ayahId)!);
  assert.ok(normalizeArabic(ex).includes("واقم الصلاه طرفي النهار"), ex);
  assert.ok(normalizeArabic(h.ar!).startsWith("اخبرنا") && !normalizeArabic(ex).startsWith("اخبرنا"), ex);
  assert.ok(ex.length <= 310, ex);
});

test("the Bengali Quran translations carry the reviewed corrections and no damaged text", () => {
  const ayah = (s: number, a: number) =>
    db.prepare(`SELECT bn_zakaria z, bn_taisirul t, bn_muhiuddin m, ar_plain p FROM ayah WHERE surah = ? AND ayah = ?`).get(s, a) as {
      z: string; t: string; m: string; p: string;
    };
  assert.match(ayah(19, 15).z, /তার প্রতি শান্তি/);
  assert.match(ayah(29, 23).z, /যন্ত্রণাদায়ক শাস্তি/);
  assert.doesNotMatch(ayah(39, 40).z, /শান্তি/);
  assert.match(ayah(16, 32).m, /তোমাদের প্রতি শান্তি বর্ষিত হোক/);
  assert.match(ayah(37, 33).m, /শাস্তিতে শরীক হবে/);
  assert.match(ayah(28, 40).m, /তাদেরকে সমুদ্রে নিক্ষেপ করলাম/);
  assert.match(ayah(22, 41).m, /শক্তি-সামর্থ্য দান করলে/);
  assert.match(ayah(37, 35).m, /কোন উপাস্য নেই/);
  // the build's checks (scripts/data/build.ts), repeated over the finished database
  const allowed = /[\u0980-\u09FF\u0964\u0965\u200C\u200D\s!"'(),\-./:;?[\]‘’“”–—…]/g;
  const signAtWordStart = /(?:^|[\s(\[‘’“”"'\-–—])[\u0981-\u0983\u09BC\u09BE-\u09CD\u09D7]/;
  const bad: string[] = [];
  for (const r of db.prepare(`SELECT surah, ayah, ar_plain p, bn_zakaria z, bn_taisirul t, bn_muhiuddin m FROM ayah`).all() as {
    surah: number; ayah: number; p: string; z: string; t: string; m: string;
  }[]) {
    for (const [tr, text] of [["z", r.z], ["t", r.t], ["m", r.m]]) {
      const where = `${tr} ${r.surah}:${r.ayah}`;
      if (text.replace(allowed, "") || /\d{3,4};/.test(text) || signAtWordStart.test(text)) bad.push(where);
      if (/(?:^| )[وف]?سلام(?: |$)/.test(r.p) && !/عذاب/.test(r.p) && /শাস্তি/.test(text)) bad.push(`${where} peace`);
      if (/عذاب/.test(r.p) && !/سلام|سلم|امن|سكين|طمين|صلح|اصلاح|نعيم|رضوان/.test(r.p) && /(?<![\u0980-\u09FF\u200C\u200D])শান্তি/.test(text)) bad.push(`${where} punishment`);
    }
  }
  assert.deepEqual(bad, []);
});
