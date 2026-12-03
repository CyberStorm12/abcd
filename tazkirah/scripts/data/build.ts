/**
 * Builds data/corpus.db from data/raw/ (see fetch.ts).
 *
 *  - surah / ayah            Quran: Uthmani Arabic + 3 Bengali + 1 English translation
 *  - collection / chapter / hadith   17 hadith books (Arabic, Bengali where available, English, grades)
 *  - quran_fts / hadith_fts  full-text search (Bengali, English, normalised Arabic)
 *  - ayah_hadith             hadiths whose Arabic text literally quotes an ayah
 *  - hadith_alias            numbers the source merged into another record (bukhari 299 → 301)
 *
 * Nothing here is generated: every text is copied from the sources. Footnote markers
 * (commentary) are removed from translations, signs typed in an impossible order are put
 * right (repairBnMarks), and a short reviewed list of source typos is corrected (QURAN_ERRATA
 * here, BN_ERRATA in errata.ts, shared with the reminder library), each checked against the Arabic.
 */
import Database from "better-sqlite3";
import { readFileSync, existsSync, rmSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { normalizeArabic } from "../../src/lib/arabic";
import { citationNumber } from "../../src/lib/refs";
import { COLLECTIONS } from "../../src/content/collections";
import { SURAH_NAMES_BN } from "../../src/content/surah-names";
import { summarizeGrades, type Grade } from "../../src/lib/grades";
import { BN_ERRATA, applyBnErrata, repairBnMarks } from "./errata";
import { writeBookNumbers } from "./book-numbers";
import { writeSearchVocab } from "./search-vocab";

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
  total INTEGER, has_bn INTEGER, graded INTEGER, source TEXT, grp TEXT, has_en INTEGER DEFAULT 0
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
CREATE TABLE hadith_alias (
  collection TEXT NOT NULL, ref TEXT NOT NULL, canonical TEXT NOT NULL, seq REAL NOT NULL,
  PRIMARY KEY (collection, ref)
) WITHOUT ROWID;
CREATE INDEX hadith_alias_canonical ON hadith_alias(collection, canonical);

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
const cleanBnRepaired = (s: string) => repairBnMarks(cleanBn(s));
const cleanEn = (s: string) => stripTags(s).replace(/\s{2,}/g, " ").trim();

/**
 * Reviewed corrections of source typos in the Bengali translations, each checked against the
 * Arabic and the other translations. Key: translator:surah:ayah → [wrong, right] pairs; every
 * wrong text must occur exactly once, so a changed source fails the build instead of passing.
 *  - শান্তি (peace) and শাস্তি (punishment) swapped: the Arabic has سلام or عذاب.
 *  - Muhiuddin Khan: letters lost when the digital text was converted ("সমু˦#2503;দ্র"); the
 *    tanzil.net copy has the same damage. Repaired only where the word is certain, in the
 *    edition's own spelling.
 *  - Zakaria: a keyboard slip ("তোমরf") and "|" typed for the danda.
 */
const QURAN_ERRATA: Record<string, [string, string][]> = {
  "zakaria:9:24": [["তোমরf", "তোমরা"]],
  "zakaria:19:15": [["শাস্তি", "শান্তি"]],
  "zakaria:29:23": [["শান্তি", "শাস্তি"]],
  "zakaria:29:46": [["আত্মসমর্পণকারী |’", "আত্মসমর্পণকারী।’"]],
  "zakaria:39:14": [["রেখে|", "রেখে।"]],
  "zakaria:39:40": [["শান্তি", "শাস্তি"]], // the earlier শাস্তি is correct
  "muhiuddin:2:230": [["কতৃꦣ2453;", "কর্তৃক"]],
  "muhiuddin:3:33": [["(আঃ)͠ও", "(আঃ) ও"]],
  "muhiuddin:3:97": [["সামর্থ?2480;য়েছে", "সামর্থ্য রয়েছে"]],
  "muhiuddin:3:125": [["চিহিߦ#2468;", "চিহ্নিত"]],
  "muhiuddin:5:9": [["তা˦#2503;দরকে", "তাদেরকে"]],
  "muhiuddin:5:64": [["প্রজ্জ?482;িত", "প্রজ্জ্বলিত"]],
  "muhiuddin:6:83": [["সম্প্রަ#2470;ায়ের", "সম্প্রদায়ের"]],
  "muhiuddin:6:151": [["দারিদ্রে?480;", "দারিদ্রের"]],
  "muhiuddin:9:28": [["দারিদ্রে?480;", "দারিদ্রের"]],
  "muhiuddin:9:86": [["সামর্থ?476;ান", "সামর্থ্যবান"]],
  "muhiuddin:10:83": [["কর্তꦣ2499;ত্বের", "কর্তৃত্বের"]],
  "muhiuddin:11:40": [["পূর্বহেߦ#2439;", "পূর্বাহ্নেই"]],
  "muhiuddin:11:79": [["বলল ু তুমি", "বলল তুমি"]],
  "muhiuddin:12:76": [["কিু栦#2438;ল্লাহ", "কিন্তু আল্লাহ"]],
  "muhiuddin:13:4": [["খজ্জꦣ2497;র", "খর্জুর"]],
  "muhiuddin:16:5": [["আহার্যে?2474;রিণত", "আহার্যে পরিণত"]],
  "muhiuddin:16:7": [["পরিশ্রۦ#2478;", "পরিশ্রম"]],
  "muhiuddin:16:32": [["শাস্তি", "শান্তি"]],
  "muhiuddin:16:44": [["নিꦣ2503;দশাবলী", "নির্দেশাবলী"]],
  "muhiuddin:17:59": [["কতৃꦣ2453;", "কর্তৃক"]],
  "muhiuddin:17:111": [["মাহাত্ন?2476;র্ণনা", "মাহাত্ম্য বর্ণনা"]],
  "muhiuddin:18:95": [["সামর্থ?2470;িয়েছেন", "সামর্থ্য দিয়েছেন"]],
  "muhiuddin:20:59": [["পূর্বাহেߠলোকজন", "পূর্বাহ্নে লোকজন"]],
  "muhiuddin:20:96": [["পদচিহেߦ#2480;", "পদচিহ্নের"]],
  "muhiuddin:22:3": [["সম্পꦣ2503;ক", "সম্পর্কে"]],
  "muhiuddin:22:41": [["সামর্থ?2470;ান", "সামর্থ্য দান"]],
  "muhiuddin:23:68": [["সম্পꦣ2503;ক", "সম্পর্কে"]],
  "muhiuddin:23:71": [["মধ্যবর্তꦣ2496;", "মধ্যবর্তী"]],
  "muhiuddin:23:88": [["কতৃর্ꦣ2468;্ব", "কর্তৃত্ব"]],
  "muhiuddin:24:55": [["শাসনকতৃꦣ2468;্ব", "শাসনকর্তৃত্ব"]],
  "muhiuddin:24:60": [["সৌন্দর্য?2474;্রকাশ", "সৌন্দর্য প্রকাশ"]],
  "muhiuddin:26:211": [["সামর্থ?451;", "সামর্থ্যও"]],
  "muhiuddin:27:19": [["সামর্থ?2470;াও", "সামর্থ্য দাও"]],
  "muhiuddin:27:64": [["মর্ত?2469;েকে", "মর্ত্য থেকে"]],
  "muhiuddin:28:40": [["সমু˦#2503;দ্র", "সমুদ্রে"]],
  "muhiuddin:28:46": [["পূꦣ2503;ব", "পূর্বে"]],
  "muhiuddin:28:71": [["কর্ণꦣ2474;াত", "কর্ণপাত"]],
  "muhiuddin:30:18": [["অপরাহেߠও মধ্যাহেߦ#2404;", "অপরাহ্নে ও মধ্যাহ্নে।"]],
  "muhiuddin:37:33": [["শান্তিতে", "শাস্তিতে"]],
  "muhiuddin:37:35": [["উপাস্য েনই", "উপাস্য নেই"]],
  "muhiuddin:40:3": [["সামর্থ?476;ান", "সামর্থ্যবান"]],
  "muhiuddin:46:15": [["সামর্থে?480;", "সামর্থের"]],
  "muhiuddin:47:4": [["তা˦#2503;দরকে", "তাদেরকে"]],
  "muhiuddin:51:34": [["চিহিߦ#2468;", "চিহ্নিত"]],
  "muhiuddin:52:48": [["পালনকর্তꦣ2494;র", "পালনকর্তার"]],
  "muhiuddin:59:23": [["মাহাত্ন?486;ীল", "মাহাত্ম্যশীল"]],
  "muhiuddin:65:6": [["সামর্থ?2437;নুযায়ী", "সামর্থ্য অনুযায়ী"]],
  "muhiuddin:82:19": [["কতৃꦣ2468;্ব", "কর্তৃত্ব"]],
};
let errataApplied = 0;
/** BN_ERRATA entries the build used; every one must be. */
const bnErrataUsed = new Set<string>();
function applyErrata(translator: string, verseKey: string, text: string) {
  for (const [wrong, right] of QURAN_ERRATA[`${translator}:${verseKey}`] ?? []) {
    must(text.split(wrong).length === 2, `erratum ${translator} ${verseKey} no longer matches "${wrong}"`);
    text = text.replace(wrong, right);
    errataApplied++;
  }
  return text;
}

/** Characters a Bengali translation may contain: the Bengali block, danda, joiners and plain punctuation. */
const BN_ALLOWED = /[\u0980-\u09FF\u0964\u0965\u200C\u200D\s!"'(),\-./:;?[\]‘’“”–—…]/g;
/** A vowel sign or other dependent mark that starts a word: letters were lost or reordered. */
const SIGN_AT_WORD_START = /(?:^|[\s(\[‘’“”"'\-–—])[\u0981-\u0983\u09BC\u09BE-\u09CD\u09D7]/;
function bnTextProblems(text: string): string[] {
  const out: string[] = [];
  if (/\d{3,4};/.test(text)) out.push("HTML entity remnant");
  const odd = [...new Set(text.replace(BN_ALLOWED, ""))];
  if (odd.length) out.push(`foreign characters ${odd.map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`).join(" ")}`);
  if (SIGN_AT_WORD_START.test(text)) out.push("vowel sign at the start of a word");
  if (/[\u09F0\u09F1\u09F7]|\u0985\u09BE/.test(text)) out.push("a letter in another script's form (repairBnMarks in errata.ts)");
  return out;
}
/** শান্তি (peace) and শাস্তি (punishment) differ by one letter; the Arabic tells which one is meant. */
function peacePunishmentProblem(plainArabic: string, bnText: string): string | null {
  if (/(?:^| )[وف]?سلام(?: |$)/.test(plainArabic) && !/عذاب/.test(plainArabic) && /শাস্তি/.test(bnText)) {
    return "শাস্তি (punishment) where the Arabic has سلام (peace)";
  }
  if (
    /عذاب/.test(plainArabic) &&
    !/سلام|سلم|امن|سكين|طمين|صلح|اصلاح|نعيم|رضوان/.test(plainArabic) &&
    /(?<![\u0980-\u09FF\u200C\u200D])শান্তি/.test(bnText)
  ) {
    return "শান্তি (peace) where the Arabic has عذاب (punishment)";
  }
  return null;
}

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
    const bnOf = (translator: string, raw: string) => {
      const key = `${translator}:${u.verse_key}`;
      if (BN_ERRATA[key]) bnErrataUsed.add(key);
      return applyBnErrata(key, applyErrata(translator, u.verse_key, cleanBnRepaired(raw)), true);
    };
    insAyah.run(
      u.id, s, a, juzOf.get(u.verse_key) ?? null,
      u.text_uthmani.trim(), plain,
      bnOf("zakaria", zakaria[i].text), bnOf("taisirul", taisirul[i].text), bnOf("muhiuddin", muhiuddin[i].text),
      cleanEn(sahih[i].text),
    );
  }
})();
{
  const listed = Object.values(QURAN_ERRATA).reduce((n, pairs) => n + pairs.length, 0);
  must(errataApplied === listed, `${listed - errataApplied} Quran errata were never applied (bad key?)`);
  const problems: string[] = [];
  const rows = db.prepare(`SELECT surah, ayah, ar_plain, bn_zakaria, bn_taisirul, bn_muhiuddin FROM ayah ORDER BY id`).all() as {
    surah: number; ayah: number; ar_plain: string; bn_zakaria: string; bn_taisirul: string; bn_muhiuddin: string;
  }[];
  for (const r of rows) {
    for (const [translator, text] of [["zakaria", r.bn_zakaria], ["taisirul", r.bn_taisirul], ["muhiuddin", r.bn_muhiuddin]]) {
      const where = `${translator} ${r.surah}:${r.ayah}`;
      for (const p of bnTextProblems(text)) problems.push(`${where}: ${p}`);
      const swap = peacePunishmentProblem(r.ar_plain, text);
      if (swap) problems.push(`${where}: ${swap}`);
    }
  }
  must(!problems.length, `Bengali Quran text needs review (add a checked erratum):\n  ${problems.join("\n  ")}`);
  console.log(`  ${errataApplied} reviewed corrections applied; text checks passed`);
}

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
const insCollection = db.prepare(
  `INSERT INTO collection (slug, ord, name_bn, name_en, name_ar, total, has_bn, graded, source, grp) VALUES (?,?,?,?,?,?,?,?,?,?)`,
);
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
const insAlias = db.prepare(`INSERT INTO hadith_alias (collection, ref, canonical, seq) VALUES (?,?,?,?)`);

/**
 * Neighbouring narrations that carry the same Bengali text, reviewed by hand:
 *  "last" — the text translates only the last one (the others show no Bengali),
 *  "all"  — the same wording through different chains, translated alike.
 */
const SHARED_BN: Record<string, "last" | "all"> = {
  "ibnmajah:894-895": "last", // 894 forbids squatting between the prostrations; "হে আলী! তুমি কুকুরের ন্যায় বসো না" is 895
  "nasai:3621-3622": "all", // both: Muhammad ibn Rafi' … 'Aisha, "he left no dinar, dirham, sheep or camel"
};
const sharedSeen = new Set<string>();

let skipped = 0;
let aliased = 0;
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
      // Book 0 is a real chapter only where the source names it (Ibn Majah's introduction). Elsewhere
      // it marks a number the source merged into a neighbour: such a number gets the section whose
      // range holds it, or the next one (bukhari 521 opens the times of prayer).
      const ranges = Object.entries(eng.metadata.section_details as Record<string, { hadithnumber_first: number; hadithnumber_last: number }>)
        .filter(([num]) => Number(num) !== 0)
        .map(([num, r]) => ({ num: Number(num), first: r.hadithnumber_first, last: r.hadithnumber_last }))
        .sort((x, y) => x.first - y.first);
      const sectionOf = (n: number) => (ranges.find((r) => n >= r.first && n <= r.last) ?? ranges.find((r) => r.first > n) ?? ranges[ranges.length - 1]).num;
      const hs = eng.hadiths as any[];
      must(ara.hadiths.length === hs.length, `${meta.slug}: ara/eng length mismatch`);
      if (ben) must(ben.hadiths.length === hs.length, `${meta.slug}: ben/eng length mismatch`);

      type Entry = {
        ref: string; seq: number; chapter: number; inChapter: number | null; placeholder: boolean;
        ar: string; en: string; bn: string; grades: Grade[]; aliasOf?: Entry;
      };
      const entries: Entry[] = [];
      let lastWithText: Entry | null = null;
      hs.forEach((h, i) => {
        const a = ara.hadiths[i];
        const b = ben?.hadiths[i];
        must(a.hadithnumber === h.hadithnumber, `${meta.slug}: misaligned at ${h.hadithnumber}`);
        if (b) must(b.hadithnumber === h.hadithnumber, `${meta.slug}: bn misaligned at ${h.hadithnumber}`);
        const arText = (a.text ?? "").trim();
        const enText = cleanHadithEn(h.text ?? "");
        const bnText = b ? repairBnMarks(cleanHadithBn(b.text ?? "")) : "";
        const empty = !arText && !enText && !bnText;
        // empty numbers right after a merged record belong to it (bukhari 5710, 5711 → 5709)
        const mergedInto = empty && lastWithText?.placeholder ? lastWithText : undefined;
        if (empty && !mergedInto) return void skipped++;
        // Sahih Muslim is cited by Fuad Abdul-Baqi numbering (sunnah.com style: 82a, 82b…)
        let rawNum: string | number = h.hadithnumber;
        if (meta.slug === "muslim") {
          if (h.arabicnumber == null || h.arabicnumber === "") return void skipped++;
          rawNum = String(h.arabicnumber);
        }
        const seq = Number(h.hadithnumber);
        const placeholder = !h.reference?.book && !sections["0"];
        const e: Entry = {
          ref: uniqueRef(meta.slug, citationNumber(rawNum)), seq, placeholder,
          chapter: placeholder ? sectionOf(seq) : (h.reference?.book ?? 0),
          inChapter: placeholder ? null : (h.reference?.hadith ?? null),
          ar: arText, en: enText, bn: bnText, aliasOf: mergedInto,
          grades: (h.grades ?? []).map((g: Grade) => ({ name: g.name, grade: String(g.grade).trim() })),
        };
        entries.push(e);
        if (!empty) lastWithText = e;
      });

      // The source repeats a merged record under each of its numbers (bukhari 299, 300, 301 hold the
      // same Arabic, English and Bengali). Keep it once, under the number that owns it: the one with
      // a real place in the book (the last, if several: 272/273), or the first for sub-numbers of one
      // hadith (tirmidhi 2815, 2815b). The other numbers become aliases.
      const withText = entries.filter((e) => !e.aliasOf);
      for (let j = 0; j < withText.length; ) {
        let k = j;
        while (k + 1 < withText.length && withText[j].ar && withText[k + 1].ar === withText[j].ar) k++;
        if (k > j) {
          const run = withText.slice(j, k + 1);
          const real = run.filter((e) => !e.placeholder);
          const canon = new Set(run.map((e) => Math.trunc(e.seq))).size === 1 ? run[0] : (real.at(-1) ?? run.at(-1)!);
          for (const e of run) if (e !== canon) e.aliasOf = canon;
          // the source may grade the record under another of its numbers (nasai 4938, not 4939): keep every grading
          const graded = new Map<string, Grade>();
          for (const e of [canon, ...run]) for (const g of e.grades) if (g.grade && g.grade !== "-" && !graded.has(g.name)) graded.set(g.name, g);
          if (graded.size) canon.grades = [...graded.values()];
        }
        j = k + 1;
      }
      const root = (e: Entry): Entry => (e.aliasOf ? root(e.aliasOf) : e);

      // Neighbours that still share one Bengali text must be reviewed (SHARED_BN).
      const kept = entries.filter((e) => !e.aliasOf);
      for (let j = 0; j < kept.length; ) {
        let k = j;
        while (k + 1 < kept.length && kept[j].bn && kept[k + 1].bn === kept[j].bn) k++;
        if (k > j) {
          const key = `${meta.slug}:${kept[j].ref}-${kept[k].ref}`;
          must(SHARED_BN[key], `${key} share one Bengali text: check which number it translates and list it in SHARED_BN`);
          sharedSeen.add(key);
          if (SHARED_BN[key] === "last") for (const e of kept.slice(j, k)) e.bn = "";
        }
        j = k + 1;
      }

      for (const e of entries) {
        const canon = root(e);
        if (canon !== e) {
          insAlias.run(meta.slug, e.ref, canon.ref, e.seq);
          aliased++;
          continue;
        }
        const key = `${meta.slug}:${e.ref}`;
        if (BN_ERRATA[key]) bnErrataUsed.add(key);
        insHadith.run(
          meta.slug, e.ref, e.seq, e.chapter, e.inChapter,
          e.ar, normalizeArabic(e.ar), applyBnErrata(key, e.bn, true) || null, e.en || null,
          e.grades.length ? JSON.stringify(e.grades) : null, summarizeGrades(e.grades, meta.sahihByDefault),
        );
        total++;
      }
    } else {
      const book = load(`extra/${meta.slug}.json`);
      // a chapter the source leaves unnumbered (shamail: "The Standard of Living…", 70–71) gets the next free number
      const chapters = book.chapters as any[];
      const unnumbered = chapters.filter((c) => c.id == null).length;
      must(unnumbered <= 1, `${meta.slug}: ${unnumbered} chapters have no number`);
      const spare = Math.max(0, ...chapters.map((c) => Number(c.id ?? 0))) + 1;
      const chapterOf = (id: unknown) => (id == null ? spare : Number(id));
      for (const c of chapters) {
        insChapter.run(meta.slug, chapterOf(c.id), c.english || null, c.arabic || null, isTafsirChapter(c.english ?? "") ? 1 : 0);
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
        must(h.chapterId != null || unnumbered === 1, `${meta.slug} ${h.idInBook}: no chapter`);
        const chapter = chapterOf(h.chapterId);
        const k = (perChapter.get(chapter) ?? 0) + 1;
        perChapter.set(chapter, k);
        insHadith.run(
          meta.slug, uniqueRef(meta.slug, String(h.idInBook)), h.idInBook, chapter, k,
          arText, normalizeArabic(arText), null, enText || null, null, "unknown",
        );
        total++;
      }
    }
    insCollection.run(meta.slug, ord, meta.bn, meta.en, meta.ar, total, meta.hasBn ? 1 : 0, meta.graded ? 1 : 0, meta.source, meta.group);
    console.log(`  ${meta.slug.padEnd(16)} ${total}`);
  });
})();
console.log(`  (skipped ${skipped} empty placeholder entries; ${aliased} merged numbers point to their record)`);
for (const key of Object.keys(SHARED_BN)) must(sharedSeen.has(key), `SHARED_BN lists ${key}, which no longer shares a Bengali text`);
for (const key of Object.keys(BN_ERRATA)) must(bnErrataUsed.has(key), `BN_ERRATA lists ${key}, which matches no text (scripts/data/errata.ts)`);

db.exec(`
UPDATE chapter SET
  count = (SELECT COUNT(*) FROM hadith h WHERE h.collection = chapter.collection AND h.chapter = chapter.num),
  first_id = (SELECT MIN(id) FROM hadith h WHERE h.collection = chapter.collection AND h.chapter = chapter.num);
DELETE FROM chapter WHERE count = 0;
UPDATE collection SET has_en = EXISTS (SELECT 1 FROM hadith h WHERE h.collection = collection.slug AND h.en IS NOT NULL);
`);
{
  // every narration sits in a listed chapter, and the chapters add up to the book's total
  const totals = db
    .prepare(
      `SELECT c.slug, c.total, (SELECT COUNT(*) FROM hadith h WHERE h.collection = c.slug) AS n,
              (SELECT COALESCE(SUM(count), 0) FROM chapter ch WHERE ch.collection = c.slug) AS s FROM collection c`,
    )
    .all() as { slug: string; total: number; n: number; s: number }[];
  for (const t of totals) must(t.total === t.n && t.n === t.s, `${t.slug}: total ${t.total}, rows ${t.n}, in chapters ${t.s}`);
  const orphans = db
    .prepare(`SELECT collection, ref FROM hadith h WHERE NOT EXISTS (SELECT 1 FROM chapter c WHERE c.collection = h.collection AND c.num = h.chapter) LIMIT 5`)
    .all();
  must(!orphans.length, `hadith outside any chapter: ${JSON.stringify(orphans)}`);
  // Assamese ৰ ৱ ৷ and অ + া are repaired (errata.ts repairBnMarks): search and the Bengali voice would miss them
  const assamese = db
    .prepare(
      `SELECT collection, ref FROM hadith WHERE instr(bn, char(2544)) OR instr(bn, char(2545)) OR instr(bn, char(2551)) OR instr(bn, char(2437, 2494)) LIMIT 5`,
    )
    .all();
  must(!assamese.length, `hadith Bengali with letters in another script's form: ${JSON.stringify(assamese)}`);
  // "নারী" (woman) where the Prophet ﷺ is named: a letter misread (নাৰী → নবী, errata.ts)
  const woman = (db.prepare(`SELECT collection, ref, bn FROM hadith WHERE instr(bn, 'নারী')`).all() as { collection: string; ref: string; bn: string }[])
    .filter((h) => /নারী\s*\(?\s*(?:সাল্লাল্লাহু|সাঃ|সা\.)/u.test(h.bn.normalize("NFC")))
    .map((h) => `${h.collection}:${h.ref}`);
  must(!woman.length, `"নারী" before the Prophet's honorific (a misread নবী): ${woman.join(", ")}`);
  const twins = db
    .prepare(`SELECT a.collection, a.ref, b.ref AS next FROM hadith a JOIN hadith b ON b.id = a.id + 1 AND b.collection = a.collection WHERE a.ar <> '' AND a.ar = b.ar LIMIT 5`)
    .all();
  must(!twins.length, `neighbouring narrations with identical Arabic: ${JSON.stringify(twins)}`);
  const badAliases = db
    .prepare(
      `SELECT a.collection, a.ref FROM hadith_alias a
       WHERE NOT EXISTS (SELECT 1 FROM hadith h WHERE h.collection = a.collection AND h.ref = a.canonical)
          OR EXISTS (SELECT 1 FROM hadith h WHERE h.collection = a.collection AND h.ref = a.ref) LIMIT 5`,
    )
    .all();
  must(!badAliases.length, `aliases without a record, or shadowing one: ${JSON.stringify(badAliases)}`);
}

// ─────────────── printed Bangla books' hadith numbers (book-numbers.ts) ───────────────
console.log("Bangla book numbers…");
{
  const books = writeBookNumbers(db, (line) => console.log(line));
  // the sources' brackets give আধুনিক প্রকাশনী for nearly all of Bukhari, ইসলামিক ফাউন্ডেশন for nearly all of Muslim
  must((books["bukhari/ap"]?.records ?? 0) > 6500 && (books["muslim/if"]?.records ?? 0) > 6500, `book numbers lost: ${JSON.stringify(books)}`);
}

// ─────────────── the search's vocabulary, for near spellings (search-vocab.ts) ───────────────
console.log("Search vocabulary…");
{
  const words = writeSearchVocab(db, (line) => console.log(line));
  must(words.bn > 50000 && words.en > 20000, `search vocabulary too small: ${JSON.stringify(words)}`);
}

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
renameSync(TMP, OUT); // atomic: readers see the old database or the new one, never a half-built file
console.log(`Wrote ${OUT}`);
