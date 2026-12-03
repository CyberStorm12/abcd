import { bn, fromBnDigits } from "./bn";
import { normalizeArabic } from "./arabic";
import { BN_LETTERS, bnHadithNumber, parseHadithNumber } from "./citation";
import { COLLECTIONS } from "@/content/collections";
import { AYAH_COUNTS, SURAH_NAMES_BN } from "@/content/surah-names";
import { quranHref, hadithHref } from "./hrefs";

/**
 * Bengali spelling variants and everyday synonyms. Translations say "সালাত",
 * people type "নামাজ" — this only widens the search, it adds no content.
 * A group of one marks a known stem, so "কবরের" can also find "কবর", "কবরে"….
 */
const BN_VARIANTS: string[][] = [
  ["নামাজ", "নামায", "সালাত", "সলাত", "ছালাত"],
  ["রোজা", "রোযা", "সিয়াম", "সাওম", "সওম"],
  ["যাকাত", "জাকাত"],
  ["কুরআন", "কোরআন", "কুরান", "কোরান"],
  ["জান্নাত", "বেহেশত", "বেহেশ্ত"],
  ["জাহান্নাম", "দোযখ", "দোজখ"],
  ["হজ", "হজ্জ", "হাজ্জ"],
  ["গীবত", "গিবত", "পরনিন্দা", "পরচর্চা"],
  ["সুদ", "সূদ", "রিবা"],
  ["মদ", "মাদক", "শরাব", "নেশা"],
  ["দান", "সদকা", "সদকাহ", "সাদাকা", "সাদাকাহ", "সদাকা", "সদাকাহ"],
  ["তাওবা", "তওবা", "তাওবাহ", "তওবাহ"],
  ["জুমা", "জুমআ", "জুমুআ", "জুমু'আ", "জুম'আ"],
  ["ওযু", "অজু", "উযু", "অযু"],
  ["পর্দা", "হিজাব"],
  ["অহংকার", "অহঙ্কার"],
  ["হিংসা", "হাসাদ"],
  ["রাগ", "ক্রোধ"],
  ["প্রতিবেশী", "প্রতিবেশি"],
  ["ইয়াতীম", "ইয়াতিম", "এতিম"],
  ["শিরক", "শির্ক"],
  ["কিয়ামত", "কিয়ামাত", "কেয়ামত"],
  ["আযান", "আজান"],
  ["মসজিদ", "মাসজিদ"],
  ["সবর", "ধৈর্য"],
  ["দোয়া", "দুআ", "দু'আ"],
  ["পিতামাতা", "মাতাপিতা", "পিতা-মাতা", "মাতা-পিতা", "বাবা-মা", "মা-বাবা"],
  ["রাসূল", "রাসুল", "রসূল"],
  ["তাহাজ্জুদ"],
  ["ইস্তিগফার", "ইস্তেগফার"],
  ["দরুদ", "দরূদ"],
  ["ফজিলত", "ফযীলত", "ফযিলত", "ফজীলত"],
  ["দেওয়া", "দেয়া"],
  ["নেওয়া", "নেয়া"],
  ["আযাব", "আজাব"],
  ["যিকির", "জিকির", "যিকর", "জিকর"],
  ["ঈমান", "ইমান"],
  ["মুমিন", "মু'মিন", "মোমিন"],
  ["কাফির", "কাফের"],
  ["মুনাফিক", "মুনাফেক"],
  ["জিহাদ", "জেহাদ"],
  ["শহীদ", "শহিদ"],
  ["হাদিস", "হাদীস"],
  ["সুন্নাত", "সুন্নত", "সুন্নাহ"],
  ["ফরজ", "ফরয"],
  ["সাহরী", "সাহরি", "সাহারী", "সেহরি", "সেহরী"],
  ["তারাবীহ", "তারাবিহ", "তারাবি", "তারাবী"],
  ["ইতিকাফ", "ই'তিকাফ", "ইতেকাফ"],
  ["কদর", "ক্বদর"],
  ["কুরবানী", "কুরবানি", "কোরবানি", "কোরবানী"],
  ["উমরা", "উমরাহ", "ওমরা"],
  ["কাবা", "কা'বা"],
  ["মক্কা", "মাক্কা"],
  ["মদিনা", "মদীনা"],
  ["জামাআত", "জামাত", "জামা'আত", "জামায়াত"],
  ["রুকু", "রুকূ"],
  ["সিজদা", "সাজদা", "সেজদা"],
  ["তাকবীর", "তাকবির"],
  ["তাসবীহ", "তাসবিহ"],
  ["তিলাওয়াত", "তেলাওয়াত"],
  ["ফাতিহা", "ফাতেহা"],
  ["আখিরাত", "আখেরাত"],
  ["ফেরেশতা", "ফিরিশতা", "ফেরেশ্তা", "ফিরিশ্তা"],
  ["শয়তান", "শাইতান"],
  ["গুনাহ", "গোনাহ"],
  ["মিসকীন", "মিসকিন"],
  ["কবর"],
  ["আল্লাহ"],
];
const EN_VARIANTS: string[][] = [
  ["prayer", "salat", "salah", "pray"],
  ["fasting", "fast", "sawm", "siyam"],
  ["zakat", "zakah", "alms"],
  ["charity", "charities", "sadaqa", "sadaqah"],
  ["paradise", "jannah"],
  ["hell", "hellfire", "fire", "jahannam"],
  ["backbiting", "ghibah", "backbite"],
  ["usury", "riba", "interest"],
];
/** One way only: "parents" also finds mother and father, but "mother" finds only mothers. */
const EN_ONE_WAY: Record<string, string[]> = {
  parents: ["parents", "parent", "mother", "father"],
  parent: ["parent", "mother", "father"],
};

const APOSTROPHES = /[‘’ʼ`]/g;

/**
 * Spelling noise that changes nothing for a reader: "আল্লাহ্‌র" (virama + zero-width
 * non-joiner) is typed "আল্লাহর". Applied to queries and, for matching only, to texts.
 */
export const foldBn = (s: string) => s.replace(/\u09CD\u200C/g, "").replace(/[\u200C\u200D]/g, "");

const normForm = (w: string) => foldBn(w.normalize("NFC")).toLowerCase();

/** A form with an apostrophe also in the other apostrophes the sources use ("মু’মিন"). */
const withApostrophes = (w: string) => (w.includes("'") ? [w, w.replace(/'/g, "’"), w.replace(/'/g, "‘")] : [w]);

export const variantIndex = new Map<string, string[]>();
for (const group of [...BN_VARIANTS, ...EN_VARIANTS]) {
  const forms = group.flatMap((w) => withApostrophes(normForm(w)));
  for (const w of group) variantIndex.set(normForm(w), forms);
}
for (const [w, forms] of Object.entries(EN_ONE_WAY)) variantIndex.set(w, forms);

/** One-tap topics on the search page. */
export const TOPICS = [
  "নামাজ", "রোজা", "যাকাত", "হজ", "পিতামাতা", "ধৈর্য", "তাওবা", "দান", "গীবত", "মিথ্যা",
  "সুদ", "প্রতিবেশী", "জান্নাত", "জাহান্নাম", "কবর", "কিয়ামত", "দোয়া", "অহংকার", "ইয়াতীম", "শোকর",
];

export type Script = "bn" | "en" | "ar";
export function detectScript(q: string): Script {
  if (/[ঀ-৿]/.test(q)) return "bn";
  if (/[؀-ۿ]/.test(q)) return "ar";
  return "en";
}

export { AYAH_COUNTS };

// ───────────────────────────── direct jumps ─────────────────────────────

export type Jump = { href: string; label: string };

const SURAH_WORD = "(?:সূরা|সুরা|surah|surat|sura)";
const AYAH_WORD = "(?:আয়াত|ayah|ayat|aya|verse)".normalize("NFC");
/** "2:255", "সূরা আল-বাকারা ২:২৫৫", "2:255-257", "সূরা ২, আয়াত ২৫৫" */
const AYAH_REF = new RegExp(
  `^(?:${SURAH_WORD}\\D*?)?(\\d{1,3})(?:\\s*[:：/.]\\s*|[\\s,]*${AYAH_WORD}\\s*)(\\d{1,3})(?:\\s*[-–]\\s*(\\d{1,3}))?$`,
  "u",
);
/** "সূরা ৩৬", "সূরা ইয়াসীন ৩৬", "সূরা বাকারা, আয়াত ৪৫", "surah 36" */
const SURAH_REF = new RegExp(`^${SURAH_WORD}(\\D*?)(\\d{1,3})$`, "u");
const AYAH_WORDS = new RegExp(AYAH_WORD, "gu");
/** A book name, then a number with an optional letter: "মুসলিম ৮২ক", "sahih bukhari: 527", "muslim 82 a", "40 hadith nawawi 5". */
const HADITH_REF = new RegExp(`^((?:40\\s+)?\\D+?)[\\s:,#।.\\-–]*(\\d{1,5}\\s*(?:[a-z]|${BN_LETTERS.join("|")})?)$`, "u");

/** Words around a book's name that don't tell books apart ("সহীহ বুখারী শরীফ, হাদিস নং ৫২৭"). */
const FILLER = new Set(
  [
    "সহীহ", "সহিহ", "ছহীহ", "শরীফ", "শরিফ", "হাদিস", "হাদীস", "হাদিছ", "নং", "নম্বর", "নাম্বার", "সুনান", "জামে",
    "ইমাম", "আল", "আত", "আন", "আদ", "আস", "আর", "আয", "আশ",
    "sahih", "saheeh", "sahi", "hadith", "hadees", "hadis", "no", "number", "num", "sunan", "jami", "imam",
    "al", "at", "an", "ad", "as", "ar", "az", "ash", "of",
  ].map((w) => w.normalize("NFC")),
);
/** Spellings people use that the book's own names don't cover. */
const BOOK_ALIASES: Record<string, string[]> = {
  bukhari: ["বোখারী", "bokhari", "bukhary"],
  abudawud: ["abu dawood", "abu daud", "abu dawud"],
  tirmidhi: ["tirmizi", "tirmidi", "termizi", "tirmithi"],
  nasai: ["নাসায়ী", "nasaee", "nasaai"],
  ibnmajah: ["ইবনু মাজাহ", "ইবন মাজাহ", "ibne majah", "ibnu majah"],
  malik: ["মুওয়াত্তা", "মুয়াত্তা মালেক", "muatta"],
  ahmad: ["আহমদ", "ahmed"],
  darimi: ["দারেমী"],
  riyadussalihin: ["রিয়াদুস সালিহীন", "রিয়াযুস সালেহীন", "riyadussaliheen", "riyazussalihin", "riyadhussalihin"],
  mishkat: ["মেশকাত"],
};

/** Book names compared loosely: no filler words, no punctuation, ী/ি ূ/ু ঈ/ই ঊ/উ য/জ alike. */
function bookKey(name: string): string {
  return name
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter((w) => w && !FILLER.has(w))
    .join("")
    .replace(/ী/g, "ি")
    .replace(/ূ/g, "ু")
    .replace(/ঈ/g, "ই")
    .replace(/ঊ/g, "উ")
    .replace(/য(?!\u09BC)/g, "জ")
    .replace(/[ঃঁ]/g, "");
}
/** Each surah's name as bookKey compares it ("আল-বাকারা" → "বাকারা"). */
const SURAH_KEYS = SURAH_NAMES_BN.map(bookKey);
const BOOKS = COLLECTIONS.map((c) => ({
  c,
  keys: [...new Set([c.slug, c.short, c.bn, c.en, ...(BOOK_ALIASES[c.slug] ?? [])].map(bookKey))].filter((k) => k.length >= 2),
}));

/** The collection a typed name means, or null when none or more than one fits. */
function findBook(name: string) {
  const k = bookKey(name);
  if (k.length < 2) return null;
  const exact = BOOKS.filter((b) => b.keys.includes(k));
  if (exact.length) return exact.length === 1 ? exact[0].c : null;
  if (k.length < 3) return null;
  const loose = BOOKS.filter((b) => b.keys.some((x) => x.includes(k) || (x.length >= 4 && k.includes(x))));
  return loose.length === 1 ? loose[0].c : null;
}

const surahLabel = (s: number) => `সূরা ${SURAH_NAMES_BN[s - 1]} (${bn(s)})`;

/**
 * Direct jumps: "2:255", "২:২৫৫", "সূরা ৩৬", "বাকারা ২৫৫", "bukhari 527", "বুখারী ৫২৭", "সহীহ মুসলিম ৮২ক".
 * An ayah the surah doesn't have opens the surah.
 */
export function parseJump(q: string): Jump | null {
  const t = fromBnDigits(q.normalize("NFC")).trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return null;
  const ayah = AYAH_REF.exec(t);
  if (ayah) {
    const s = Number(ayah[1]);
    const a = Number(ayah[2]);
    const b = ayah[3] ? Number(ayah[3]) : a;
    if (s < 1 || s > 114) return null;
    const count = AYAH_COUNTS[s - 1];
    if (a < 1 || a > count) return { href: quranHref(s), label: surahLabel(s) };
    const range = b > a && b <= count ? `${bn(a)}–${bn(b)}` : bn(a);
    return { href: quranHref(s, a), label: `সূরা ${SURAH_NAMES_BN[s - 1]} ${bn(s)}:${range}` };
  }
  const surah = SURAH_REF.exec(t);
  if (surah) {
    const n = Number(surah[2]);
    // a typed name must be a surah's own: bookKey drops filler and punctuation ("সূরা নং ৩৬", "সূরা: ৩৬")
    const named = bookKey(surah[1].replace(AYAH_WORDS, " "));
    if (!named) return n >= 1 && n <= 114 ? { href: quranHref(n), label: surahLabel(n) } : null;
    const s = SURAH_KEYS.indexOf(named) + 1;
    return s ? namedSurah(s, n) : null; // a name not known: no jump rather than a wrong one
  }
  const hm = HADITH_REF.exec(t.replace(/\(\s*\d+\s*\)/g, " ").replace(/\s+/g, " ").trim()); // "হাদীসে কুদসী (৪০) ৩"
  if (hm) {
    const ref = parseHadithNumber(hm[2]);
    const c = ref && !ref.startsWith("0") ? findBook(hm[1]) : null;
    if (c && ref) return { href: hadithHref(c.slug, ref), label: `${c.bn} ${bnHadithNumber(ref)}` };
    // "বাকারা ২৫৫", "কাহফ আয়াত ১০": a surah's own name without the word সূরা, when it names no book
    const s = !c && /^\d{1,3}$/.test(hm[2].trim()) ? SURAH_KEYS.indexOf(bookKey(hm[1].replace(AYAH_WORDS, " "))) + 1 : 0;
    if (s) return namedSurah(s, Number(hm[2].trim()));
  }
  return null;
}

/** A surah named in words, then a number: its own number opens it, any other is one of its ayahs. */
function namedSurah(s: number, n: number): Jump | null {
  if (n === s) return { href: quranHref(s), label: surahLabel(s) }; // "সূরা ইয়াসীন ৩৬"
  // "সূরা বাকারা, আয়াত ৪৫": with the surah named, the number is one of its ayahs
  return n >= 1 && n <= AYAH_COUNTS[s - 1] ? { href: quranHref(s, n), label: `সূরা ${SURAH_NAMES_BN[s - 1]} ${bn(s)}:${bn(n)}` } : null;
}

// ───────────────────────────── query → terms ─────────────────────────────

/**
 * Separators between words: anything but letters, marks, digits, hyphens, apostrophes and the joiners
 * (ZWNJ in "আল্লাহ্‌র"), so "নামাজ…", "*" or "prayer & fasting" split as they should. Hyphens and
 * apostrophes are handled per word ("দু'আ", "পিতা-মাতা").
 */
const SEP = /[^\p{L}\p{M}\p{Nd}\-'‘’ʼ`\u200C\u200D]+/u;
const JOINERS = /[-'‘’ʼ`]+/;

/**
 * The query's words (at most `max`, 8 for a search), lowercased: `raw` as typed, `word` folded for matching.
 * A word with a hyphen or apostrophe stays whole only when it is a known spelling.
 */
export function splitQuery(q: string, script: Script, max = 8): { raw: string; word: string }[] {
  let text = q.normalize("NFC");
  if (script === "ar") text = normalizeArabic(text);
  const raws: string[] = [];
  for (const tok of text.toLowerCase().split(SEP)) {
    if (!tok) continue;
    if (JOINERS.test(tok) && !variantIndex.has(foldBn(tok).replace(APOSTROPHES, "'"))) {
      // "prophet's" → "prophet": a lone Latin letter left by an apostrophe is not a word
      for (const piece of tok.split(JOINERS)) if (piece && !/^[a-z]$/.test(piece)) raws.push(piece);
    } else raws.push(tok);
  }
  return raws
    .slice(0, max)
    .map((raw) => ({ raw, word: script === "ar" ? raw : foldBn(raw).replace(APOSTROPHES, "'") }))
    .filter((w) => w.word);
}

const ENDINGS = [
  ...["গুলোকে", "গুলোর", "গুলো", "গুলি", "দেরকে", "দের", "েরা", "য়ের", "য়ে", "ের", "এর", "কে", "তে", "টি", "টা", "রা", "য়", "র", "ে"],
  ...["ings", "ing", "es", "ed", "s"],
].map((e) => e.normalize("NFC"));

/**
 * A word's accepted spellings. An inflected word whose stem is in the table also takes the
 * stem's spellings: "নামাজের" → নামাজের, নামাজ, সালাত…, "রোজার" → রোজার, রোজা, সিয়াম….
 * Only known stems are cut, so "কবরী" never becomes "কব".
 */
export function variantsFor(word: string): string[] {
  const direct = variantIndex.get(word);
  if (direct) return direct;
  const bases = [word];
  for (const p of ["ই", "ও"]) if (word.endsWith(p) && word.length - p.length >= 2) bases.push(word.slice(0, -p.length));
  // the particle alone on a known word: "নামাজও", "রোজাই"
  for (const base of bases.slice(1)) {
    const group = variantIndex.get(base);
    if (group) return [...new Set([word, ...group])];
  }
  for (const base of bases) {
    for (const e of ENDINGS) {
      if (base.length - e.length < 2 || !base.endsWith(e)) continue;
      const group = variantIndex.get(base.slice(0, -e.length));
      // the word itself stays: a two-letter stem (হজ, মদ) is matched as a whole word only
      if (group) return [...new Set([word, ...group])];
    }
  }
  return [word];
}

/** Each query word with its accepted spellings, folded and lowercased, for the app's matcher. */
export function queryTerms(q: string, script: Script): string[][] {
  return splitQuery(q, script).map(({ word }) => (script === "ar" ? [word] : variantsFor(word)));
}

// ───────────────────────────── matching ─────────────────────────────

/** Forms up to this many letters must be followed by a known ending ("সুদ" not "সুদূর"). */
export const SHORT_FORM = 4;
/** Length in UTF-16 units, but য়/ড়/ঢ় count once: NFC writes them as a letter and a nukta. */
export const formLength = (f: string) => f.length - (f.match(/\u09BC/g)?.length ?? 0);

const tail = (...parts: string[][]) =>
  new RegExp(`^${parts.map((p) => `(?:${p.map((s) => s.normalize("NFC")).join("|")})?`).join("")}$`, "u");
/** Derivation or compound: সুদখোর, দানশীল, কবরস্থান, রোযাদার, রাসূলুল্লাহ, নেশাগ্রস্ত. */
const BN_DERIV = [
  "ী", "ুল", "ুল্লাহ", "তুল", "ান্বিত", "খোর", "দাতা", "দাত্রী", "গ্রহীতা", "শীল", "শীলা", "শীলতা", "কারী", "কারিণী",
  "কারিনী", "কারীণী", "স্থান", "স্থ", "বাসী", "বাসি", "দার", "রত", "গুজার", "গুযার", "হীন", "বিহীন", "কাল", "কালীন", "কৃত",
  "রূপ", "স্বরূপ", "যুক্ত", "মুক্ত", "বিশিষ্ট", "ওয়ালা", "যোগ্য", "ময়", "পূর্ণ", "গ্রস্ত", "গ্রস্থ", "দায়ক", "জনক", "জাত",
  "জাতীয়", "দ্রব্য", "পান", "পায়ী", "পালন", "পালনকারী", "ভঙ্গ", "ভঙ্গকারী", "প্রাপ্ত", "ব্রত", "যাত্রী", "ধ্বনি", "পাত্র",
  "লু", "বান", "বাদী", "তা", "কর",
];
const BN_PLURAL = ["গুলো", "গুলি", "সমূহ", "গণ", "রা", "েরা", "টি", "টা", "খানা", "খানি", "টুকু", "দ্বয়", "বৃন্দ"];
const BN_CASE = ["ের", "এর", "র", "ে", "য়", "য়ের", "য়ে", "কে", "তে", "দের", "দেরকে"];
const BN_PARTICLE = ["ই", "ও"];
const BN_TAIL = tail(BN_DERIV, BN_PLURAL, BN_CASE, BN_PARTICLE);
/** After a two-letter word ("হজ", "মদ", "মা"): fewer endings, so not "হজরত" or "মারা". */
const BN_TAIL_2 = tail(["খোর", "পান", "পায়ী", "যাত্রী", "ব্রত"], ["ের", "এর", "ে", "য়ের", "য়ে", "কে", "দের"], BN_PARTICLE);
const EN_TAIL = /^(?:s|es|ed|d|ing|ings|ness|ful|fully|less|ly|liness|dom|ship|h|ah)$/; // not "er": fast → faster
const EN_DOUBLED = /^(?:ed|ing|er|ers|y)$/; // sin → sinned, sinner

/** Part of a word for matching: letters, signs and digits, as the web index splits words. */
const inWord = (ch: string | undefined) => !!ch && /[\p{L}\p{M}\p{N}]/u.test(ch);
const isMark = (ch: string | undefined) => !!ch && /\p{M}/u.test(ch);
const VIRAMA = "\u09CD";
const ZW = /[\u200C\u200D]/; // zero-width non-joiner / joiner

/** Whether a word that starts with the short form `f` and goes on with `rest` is the same word. */
export function restOk(f: string, rest: string): boolean {
  if (!rest) return true;
  if (/[a-z]/.test(f)) {
    if (f.length <= 2) return false;
    return EN_TAIL.test(rest) || (rest[0] === f[f.length - 1] && EN_DOUBLED.test(rest.slice(1)));
  }
  const r = rest.replace(/[ঃ্]+$/u, "");
  if (!r) return true;
  return (formLength(f) <= 2 ? BN_TAIL_2 : BN_TAIL).test(r);
}

/**
 * Whether the form found at `i` counts. Bengali and English forms must start a word; a short
 * form must be the whole word or take a known ending. Arabic keeps substring matching
 * (و، ف، ب، ل attach to the word), with one- and two-letter forms standing alone.
 */
function accept(s: string, i: number, f: string, script: Script): boolean {
  if (script === "ar") return f.length > 2 || (!inWord(s[i - 1]) && !inWord(s[i + f.length]));
  if (inWord(s[i - 1])) return false;
  if (formLength(f) > SHORT_FORM) return true;
  let w = i + f.length;
  while (w < s.length && inWord(s[w])) w++;
  return restOk(f, s.slice(i + f.length, w));
}

/** Lowercased text folded like the query, with each position's place in the original. */
function foldText(text: string): { s: string; at: number[] | null } {
  const lower = text.toLowerCase();
  if (lower.length === text.length && lower.indexOf("\u200C") < 0 && lower.indexOf("\u200D") < 0) return { s: lower, at: null };
  let s = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\u200C" || c === "\u200D") continue;
    if (c === VIRAMA && text[i + 1] === "\u200C") {
      i++;
      continue;
    }
    const l = c.toLowerCase();
    for (let k = 0; k < l.length; k++) {
      s += l[k];
      at.push(i);
    }
  }
  at.push(text.length);
  return { s, at };
}

export type Range = [number, number];
export type TextMatch = { hits: Range[]; focus: Range; score: number };

/** Highlights kept per query word; enough for the snippet and the score. */
const HITS_PER_TERM = 24;

/**
 * Finds every query word in `text` (each word by any of its spellings). Null if a word is
 * missing. Ranges are in `text` itself, ready for snippet(); `focus` is the closest span
 * that holds all the words.
 */
export function matchText(text: string, terms: string[][], script: Script): TextMatch | null {
  if (!terms.length) return null;
  const { s, at } = foldText(text);
  const found: [number, number, number][] = [];
  for (let t = 0; t < terms.length; t++) {
    let n = 0;
    let any = false;
    for (const f of terms[t]) {
      if (!f) continue;
      for (let i = s.indexOf(f); i >= 0 && n < HITS_PER_TERM; i = s.indexOf(f, i + 1)) {
        if (!accept(s, i, f, script)) continue;
        any = true;
        // never cut a letter cluster: keep trailing vowel signs/virama with the highlight ("সালাত|ে")
        let end = i + f.length;
        while (end < s.length && isMark(s[end])) end++;
        found.push([i, end, t]);
        n++;
      }
      if (n >= HITS_PER_TERM) break;
    }
    if (!any) return null;
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);

  // tightest window holding every word
  let focus: Range = [found[0][0], found[0][1]];
  if (terms.length > 1) {
    const seen = new Array<number>(terms.length).fill(0);
    let have = 0;
    let best = Infinity;
    for (let lo = 0, hi = 0; hi < found.length; hi++) {
      if (seen[found[hi][2]]++ === 0) have++;
      while (have === terms.length) {
        const span = found[hi][1] - found[lo][0];
        if (span < best) {
          best = span;
          focus = [found[lo][0], found[hi][1]];
        }
        if (--seen[found[lo][2]] === 0) have--;
        lo++;
      }
    }
  }

  // overlapping highlights (two spellings at one place) become one
  const merged: Range[] = [];
  for (const [a, b] of found) {
    const last = merged[merged.length - 1];
    if (last && a < last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  const span = focus[1] - focus[0];
  const near = terms.length > 1 ? (span < 40 ? 8 : span < 80 ? 6 : span < 160 ? 2 : 0) : 0;
  const back = (p: number) => (at ? at[p] : p);
  return {
    hits: merged.map(([a, b]) => [back(a), back(b)]),
    focus: [back(focus[0]), back(focus[1])],
    score: Math.min(merged.length, 8) + near,
  };
}

/** How much of a pasted text a record holds in one place (search-fuzzy.ts pasteWords). */
export type Cover = { found: boolean[]; hits: Range[]; focus: Range; inOrder: number };

/**
 * Finds each of `words` in `text` by any of its forms, as matchText does, but needs none of them: for
 * checking a pasted text against a record. Only one stretch of the record counts, at most `span` letters
 * long: the one that holds the most of the text (by the words' weights), so a long record does not gather
 * a pasted text's common words from all over. `found`: the words in that stretch; `inOrder`: the share of
 * the text's neighbouring word pairs that stand close together there in the same order. Null when no word
 * is found.
 */
export function coverText(text: string, words: { forms: string[]; weight?: number }[], script: Script, span: number): Cover | null {
  const { s, at } = foldText(text);
  const raw: [number, number, number][] = [];
  for (let t = 0; t < words.length; t++) {
    for (const f of words[t].forms) {
      if (!f) continue;
      let n = 0;
      for (let i = s.indexOf(f); i >= 0 && n < HITS_PER_TERM; i = s.indexOf(f, i + 1)) {
        if (!accept(s, i, f, script)) continue;
        let end = i + f.length;
        while (end < s.length && isMark(s[end])) end++;
        raw.push([i, end, t]);
        n++;
      }
    }
  }
  if (!raw.length) return null;
  raw.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  // the stretch of at most `span` letters with the most of the text
  const weight = (t: number) => words[t].weight ?? 1;
  const count = new Array<number>(words.length).fill(0);
  let sum = 0;
  let best = -1;
  let win: [number, number] = [0, 0];
  for (let lo = 0, hi = 0; hi < raw.length; hi++) {
    if (count[raw[hi][2]]++ === 0) sum += weight(raw[hi][2]);
    while (raw[hi][1] - raw[lo][0] > span) {
      if (--count[raw[lo][2]] === 0) sum -= weight(raw[lo][2]);
      lo++;
    }
    if (sum > best + 1e-9) {
      best = sum;
      win = [lo, hi];
    }
  }
  const inside = raw.slice(win[0], win[1] + 1);
  const found = new Array<boolean>(words.length).fill(false);
  const places: number[][] = words.map(() => []);
  for (const [a, , t] of inside) {
    found[t] = true;
    places[t].push(a);
  }
  let pairs = 0;
  let close = 0;
  for (let t = 0; t + 1 < words.length; t++) {
    pairs++;
    if (places[t].some((a) => places[t + 1].some((b) => b > a && b - a < 60))) close++;
  }
  const merged: Range[] = [];
  for (const [a, b] of inside) {
    const last = merged[merged.length - 1];
    if (last && a < last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  const back = (p: number) => (at ? at[p] : p);
  return {
    found,
    hits: merged.map(([a, b]) => [back(a), back(b)]),
    focus: [back(inside[0][0]), back(Math.max(...inside.map((r) => r[1])))],
    inOrder: pairs ? close / pairs : 0,
  };
}

export type Seg = { text: string; hit: boolean };

/** Moves `p` back so it doesn't fall inside a letter cluster (a vowel sign, or after a virama). */
function clusterStart(text: string, p: number): number {
  while (p > 0 && (isMark(text[p]) || ZW.test(text[p]) || text[p - 1] === VIRAMA)) p--;
  return p;
}
function clusterEnd(text: string, p: number): number {
  while (p < text.length && (isMark(text[p]) || ZW.test(text[p]) || text[p - 1] === VIRAMA)) p++;
  return p;
}

/** Where an excerpt around `focus` starts and ends: at a nearby space, else between letter clusters. */
export function excerptRange(text: string, focus: Range, radius = 80): Range {
  let start = Math.max(0, focus[0] - radius);
  let end = Math.min(text.length, Math.max(start + radius * 3, Math.min(focus[1] + radius / 2, start + radius * 5)));
  if (start > 0) {
    const sp = text.lastIndexOf(" ", start);
    start = sp >= 0 && start - sp <= 30 ? sp + 1 : clusterStart(text, start);
  }
  if (end < text.length) {
    const sp = text.indexOf(" ", end);
    end = sp > 0 && sp - end <= 30 ? sp : clusterEnd(text, end);
  }
  return [start, end];
}

/** A short excerpt around the match, with the matched words marked. */
export function snippet(text: string, m: Pick<TextMatch, "hits" | "focus">, radius = 80): Seg[] {
  const [start, end] = excerptRange(text, m.focus, radius);
  const segs: Seg[] = [];
  if (start > 0) segs.push({ text: "…", hit: false });
  let pos = start;
  for (const [a, b] of m.hits) {
    if (a < pos || b > end) continue;
    if (a > pos) segs.push({ text: text.slice(pos, a), hit: false });
    segs.push({ text: text.slice(a, b), hit: true });
    pos = b;
  }
  segs.push({ text: text.slice(pos, end).trimEnd() + (end < text.length ? "…" : ""), hit: false });
  return segs;
}
