/**
 * Surahs by name or number, as said (voice control): every name the app shows (SURAH_NAMES_BN, SURAH_NAMES_EN)
 * without its article ("আল-কাহফ" is "কাহফ"), and the ways people say them and the recognizer writes them
 * ("ইয়াসিন", "ইয়াছিন", "য়াসীন", "yaseen"; "রহমান"; "তাবারাকাল্লাযি" for আল-মুলক; "আলহামদু" for আল-ফাতিহা).
 *
 * Names are compared by their folded keys (normalize.ts). A name heard a letter or two off still finds its surah,
 * but when two surahs are about as close to what was heard, both are offered: "কাফ" may be আল-কাহফ (১৮) with its
 * হ dropped, or ক্বাফ (৫০); "নাস" may be আন-নাস (১১৪) or আন-নাসর (১১০). understand.ts then asks which was meant.
 *
 * Some names are also everyday words or prayers (আসর, ফজর, জুমা, কদর, নূর, তাওবা, হজ্জ, তিন…): those count as a
 * surah only after the word "সূরা", next to a Quran word (খোলো, শোনাও, তিলাওয়াত) or before an ayah number.
 */
import { AYAH_COUNTS, SURAH_NAMES_BN, SURAH_NAMES_EN } from "@/content/surah-names";
import { distance, foldWord, heardWords, stems, type Word } from "./normalize";
import { readNumberAt } from "./numbers";

/**
 * Other ways each surah is said, by number. A name with "~" in front is also an everyday word, a prayer or a
 * person's name: it needs "সূরা" (or a Quran word, or an ayah number) to mean the surah.
 */
const ALIASES: Record<number, string> = {
  1: "ফাতেহা ফাতিহাহ ~আলহামদু ~আলহামদুলিল্লাহ উম্মুল_কুরআন fatiha fatihah fateha faatiha ~alhamdu",
  2: "বাকারাহ বাক্বারা বাকারা বাকরা baqarah baqara bakara baqra",
  3: "আল_ইমরান আলি_ইমরান ~ইমরান ali_imran al_imran aal_imran ~imran",
  4: "নিসা নেসা nisa nisaa",
  5: "মায়িদা মায়েদাহ মাইদা মায়েদা maidah maida maedah",
  6: "আনাম আনআম anam anaam",
  7: "আরাফ আ'রাফ araf",
  8: "আনফাল anfal",
  9: "~তাওবা ~তওবা ~তাওবাহ বারাআত ~tawbah ~tauba ~taubah",
  10: "~ইউনুস ~ইউনূস ~ইউনুছ ~yunus ~younus",
  11: "~হুদ ~হূদ ~hud ~hood",
  12: "~ইউসুফ ~ইউসূফ ~yusuf ~yousuf",
  13: "রাদ রা'দ রাআদ rad raad",
  14: "~ইবরাহিম ~ইব্রাহিম ~ibrahim ~ebrahim",
  15: "হিজর hijr",
  16: "নাহল nahl",
  17: "ইসরা বনি_ইসরাইল বনী_ইসরাঈল isra bani_israel bani_israil",
  18: "কাহাফ কাহ্ফ kahf kahaf",
  19: "~মরিয়ম ~মারিয়াম ~মারয়াম ~maryam ~mariam",
  20: "তাহা ত্বাহা ত্বা_হা taha ta_ha",
  21: "~আম্বিয়া আনবিয়া anbiya ambiya",
  22: "~হজ ~হজ্জ ~হাজ্জ ~hajj ~haj",
  23: "~মুমিনুন ~মু'মিনুন ~মুমিন ~মোমিন muminun mominun muminoon ~mumin ~momin",
  24: "~নূর ~নুর ~nur ~noor",
  25: "ফুরকান furqan furkan",
  26: "শুআরা শুয়ারা শোআরা shuara",
  27: "নামল naml",
  28: "কাসাস কাছাছ ক্বাসাস qasas",
  29: "আনকাবুত ankabut ankaboot",
  30: "~রূম ~রুম ~rum ~room",
  31: "~লুকমান ~লোকমান ~luqman ~lukman",
  32: "~সাজদা ~সাজদাহ ~সিজদা আলিফ_লাম_মিম_সাজদা ~sajdah ~sajda",
  33: "আহযাব আহজাব ahzab",
  34: "~সাবা ~saba",
  35: "ফাতির fatir",
  36: "ইয়াসিন ইয়াছিন য়াসীন ইয়া_সিন ইয়াসিন_শরিফ yasin yaseen ya_sin yaa_seen",
  37: "সাফফাত সাফাত saffat",
  38: "~সোয়াদ ~সাদ ~ছোয়াদ ~সোআদ ~sad ~swad",
  39: "~যুমার zumar",
  40: "গাফির ~মুমিন ~মু'মিন ~মোমিন ghafir gafir ~mumin ~momin",
  41: "ফুসসিলাত হা_মিম_সাজদা fussilat fusilat",
  42: "শূরা shura",
  43: "যুখরুফ zukhruf",
  44: "দুখান দোখান dukhan",
  45: "জাসিয়া জাছিয়া jathiyah jathiya jasiya",
  46: "আহকাফ ahqaf",
  47: "~মুহাম্মাদ ~মুহাম্মদ ~মোহাম্মদ ~muhammad ~mohammad",
  48: "~ফাতহ ~ফাতাহ ~fath ~fatah",
  49: "হুজুরাত হুজরাত hujurat",
  50: "~কাফ ~qaf ~kaf",
  51: "যারিয়াত জারিয়াত dhariyat zariyat",
  52: "~তূর ~তুর ~tur",
  53: "~নাজম najm",
  54: "~কামার ~ক্বামার ~qamar",
  55: "~রহমান ~রাহমান ~rahman ~rehman",
  56: "ওয়াকিয়া ওয়াকিআ ওয়াকেয়া ওয়াক্বিয়াহ ওয়াকিয়াহ waqiah waqia waqiya waqeah",
  57: "~হাদিদ ~hadid ~hadeed",
  58: "মুজাদালা মুজাদালাহ mujadila mujadalah",
  59: "~হাশর ~hashr",
  60: "মুমতাহিনা মুমতাহানা mumtahanah mumtahina",
  61: "~সাফ ~ছফ ~saff ~saf",
  62: "~জুমা ~জুমআ ~জুমুআ ~জুম্মা ~জুমুয়া ~jumuah ~jumua ~jumah ~juma ~jummah",
  63: "মুনাফিকুন munafiqun munafikun",
  64: "তাগাবুন taghabun",
  65: "~তালাক ~talaq",
  66: "তাহরীম tahrim",
  67: "মুল্ক তাবারাকাল্লাযি তাবারাকাল্লাজি তাবারাক mulk tabarak tabarakalladhi",
  68: "~কলম ~ক্বালাম ~qalam ~kalam",
  69: "হাক্কা হাক্কাহ haqqah haqqa",
  70: "মাআরিজ মায়ারিজ maarij",
  71: "~নূহ ~নুহ ~nuh ~nooh",
  72: "~জিন ~জ্বিন ~jinn ~jin",
  73: "মুজাম্মিল মুযাম্মিল muzzammil muzammil",
  74: "মুদ্দাসির মুদ্দাছছির muddaththir mudassir muddathir",
  75: "কিয়ামাহ কিয়ামা ক্বিয়ামাহ qiyamah qiyama",
  76: "~ইনসান দাহর ~insan dahr",
  77: "মুরসালাত mursalat",
  78: "নাবা naba",
  79: "নাযিয়াত নাজিয়াত naziat",
  80: "আবাসা abasa",
  81: "তাকভির takwir",
  82: "ইনফিতার infitar",
  83: "মুতাফফিফিন mutaffifin",
  84: "ইনশিকাক inshiqaq",
  85: "বুরূজ বুরুজ buruj",
  86: "~তারিক ~তারেক ~tariq ~tarik",
  87: "আলা আ'লা ala",
  88: "গাশিয়া গাশিয়াহ ghashiyah ghashiya",
  89: "~ফজর ~ফাজর ~fajr",
  90: "বালাদ balad",
  91: "~শামস ~শামছ ~shams",
  92: "~লাইল ~লায়ল ~layl ~lail",
  93: "~দুহা ~দোহা ~duha ~zuha",
  94: "শারহ ইনশিরাহ আলাম_নাশরাহ sharh inshirah",
  95: "~তিন ~tin",
  96: "আলাক আলাক্ব ইকরা alaq iqra",
  97: "~কদর ~ক্বদর ~কাদর ~qadr ~qadar",
  98: "বাইয়িনা বায়্যিনাহ bayyinah bayyina",
  99: "জিলজাল যিলযাল zalzalah zilzal zalzala",
  100: "আদিয়াত adiyat",
  101: "ক্বারিয়া কারিআ qariah qaria",
  102: "তাকাছুর takathur takasur",
  103: "~আসর ~আছর ~asr ~asar",
  104: "হুমাজা হুমাযাহ humazah humaza",
  105: "~ফিল ~fil ~feel",
  106: "~কোরাইশ ~quraysh ~quraish",
  107: "মাঊন maun",
  108: "~কাউসার ~কাওছার ~কাউছার ~kawthar ~kausar ~kawsar",
  109: "কাফিরুন কাফেরুন kafirun kafiroon",
  110: "~নাসর ~নছর ~nasr",
  111: "লাহাব তাব্বাত masad lahab",
  112: "কুল_হুয়াল্লাহ কুলহুয়াল্লাহ কুল_হুওয়াল্লাহ ~ikhlas qul_huwallah",
  113: "ফালাক্ব falaq falak",
  114: "নাছ nas naas",
};

/** The article in front of a name (আল-, আন-, আত-…; al-, an-, at-…), dropped. */
const ARTICLES = new Set(["আল", "আন", "আত", "আর", "আস", "আয", "আশ", "আদ", "al", "an", "at", "ar", "as", "az", "ash", "ad", "adh", "el", "ul"].map(foldWord));

/** The canonical names, everyday words among them as ALIASES marks them. */
const COMMON_CANONICAL = new Set([3, 9, 10, 11, 12, 14, 19, 21, 22, 23, 24, 30, 31, 32, 34, 38, 39, 47, 48, 50, 53, 54, 55, 57, 59, 61, 62, 65, 68, 71, 72, 76, 86, 89, 91, 92, 93, 95, 97, 103, 105, 106, 108, 110, 112]);

/** One way of saying a surah's name: its key (words joined), and whether it is an everyday word too. */
type Name = { surah: number; key: string; common: boolean };

const nameKey = (text: string) =>
  heardWords(text.replace(/_/g, " "))
    .words.map((w) => w.key)
    .filter((k, i, all) => !(i < all.length - 1 && ARTICLES.has(k)))
    .join("");

const NAMES: Name[] = (() => {
  const out: Name[] = [];
  const seen = new Set<string>();
  const add = (surah: number, text: string, common: boolean) => {
    const key = nameKey(text);
    if (!key || seen.has(`${surah}:${key}`)) return;
    seen.add(`${surah}:${key}`);
    out.push({ surah, key, common });
  };
  for (let s = 1; s <= 114; s++) {
    const common = COMMON_CANONICAL.has(s);
    add(s, SURAH_NAMES_BN[s - 1].replace(/-/g, " "), common);
    add(s, SURAH_NAMES_EN[s - 1].replace(/-/g, " "), common);
    for (const a of (ALIASES[s] ?? "").split(" ").filter(Boolean)) add(s, a.replace(/^~/, ""), a.startsWith("~"));
  }
  return out;
})();

/** Names of more than one word ("কুল হুয়াল্লাহ"): their first word, with the words that follow it. */
export const NAME_STARTS: Map<string, string[][]> = (() => {
  const m = new Map<string, string[][]>();
  for (let s = 1; s <= 114; s++)
    for (const a of (ALIASES[s] ?? "").split(" ").filter((x) => x.includes("_"))) {
      const keys = heardWords(a.replace(/^~/, "").replace(/_/g, " ")).words.map((w) => w.key);
      if (keys.length > 1) m.set(keys[0], [...(m.get(keys[0]) ?? []), keys.slice(1)]);
    }
  return m;
})();

/** "আল্লাহ" is no surah's name, though it is near আলাক. */
const NOT_NAMES = new Set(["আল্লাহ", "আল্লাহর", "আল্লাহু", "আল্লাহকে", "allah", "allahs", "allahu"]); // as said: folded, "allah" is "ala" (আল-আ'লা)

/** Surahs people ask for most: when two are about as close to what was heard, these come first. */
const KNOWN = new Set([1, 2, 18, 36, 55, 56, 67, 78, 87, 96, 112, 113, 114, 32, 62, 3, 12, 19, 24, 103, 108, 109, 110, 97]);

/** Words that mean "surah". */
const SURAH_WORDS = new Set(["সূরা", "সুরা", "ছুরা", "সূরাহ", "surah", "sura", "surat", "suratul", "surah", "chapter"].map(foldWord));
/** আশ-শূরা's name, folded: the same as সূরা's. */
const SHURA = foldWord("শূরা");
/** "আয়াত", "verse". */
const AYAH_WORDS = new Set(["আয়াত", "আয়াতের", "আইয়াত", "ayah", "ayat", "aya", "verse", "verses"].map(foldWord));
/** Words that make a number a count ("তিন বার শোনাও", "play it three times"): no surah's name, no ayah. */
const COUNT_WORDS = new Set(["বার", "বারে", "বারবার", "দফা", "times", "time", "twice", "thrice"].map(foldWord));
/** Words that may stand between a name and its ayah number ("বাকারার ২৫৫ নম্বর আয়াত", "surah 2 verse 255"). */
const LINK_WORDS = new Set(["এর", "নম্বর", "নাম্বার", "নং", "number", "no", "of", "the", ":"].map(foldWord));

/** How a heard key matched a name: the same, the same with an ending, a letter or two off, or with letters left out. */
type How = "same" | "ending" | "near" | "dropped";

/**
 * How many letters a heard name may be off its key: one from four letters, two from eight. Looser than for the
 * app's other words: a surah's name is seldom an everyday word, and people say the names many ways.
 */
function slack(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  return n >= 8 ? 2 : n >= 4 ? 1 : 0;
}

/** How close a heard key is to a name's key: 1 the same, 0.97 with an ending, 0.9 or 0.8 a letter or two off. */
function nameScore(heard: string, name: string): [number, How] | null {
  if (heard === name) return [1, "same"];
  for (const s of stems(heard)) if (s.stem === name && name.length >= 3) return [0.97, "ending"];
  const max = slack(heard, name);
  if (max) {
    const d = distance(heard, name, max);
    if (d <= max) return [d === 1 ? 0.9 : 0.8, "near"];
    for (const s of stems(heard)) {
      const m = slack(s.stem, name);
      if (m && distance(s.stem, name, m) <= m) return [0.85, "near"];
    }
  }
  return null;
}

/**
 * Whether `name` is `heard` with a letter (two, for a heard word of four letters or more) left out after its
 * first: the recognizer drops a sound more often than it adds one ("কাহফ" heard as "কাফ", "নাসর" as "নাস").
 */
function droppedFrom(heard: string, name: string): number {
  const missing = name.length - heard.length;
  if (heard.length < 3 || missing < 1 || missing > (heard.length >= 4 ? 2 : 1) || name[0] !== heard[0]) return 0;
  let i = 0;
  for (let j = 0; j < name.length && i < heard.length; j++) if (name[j] === heard[i]) i++;
  return i === heard.length ? 0.9 : 0;
}

/** One surah a heard name may be. */
export type SurahGuess = { surah: number; score: number; how: How; common: boolean };

/** Guesses already made: the versions heard share most of their words, and people say the same names. */
const guessed = new Map<string, SurahGuess[]>();
const GUESSES_KEPT = 4000;

/** The surahs a heard key may be, best first (by score, then the ones asked for most). */
export function guessSurah(heard: string): SurahGuess[] {
  let out = guessed.get(heard);
  if (!out) {
    if (guessed.size >= GUESSES_KEPT) guessed.clear();
    out = guessFresh(heard);
    guessed.set(heard, out);
  }
  return [...out];
}

function guessFresh(heard: string): SurahGuess[] {
  const best = new Map<number, SurahGuess>();
  for (const n of NAMES) {
    if (Math.abs(n.key.length - heard.length) > 3) continue;
    let m = nameScore(heard, n.key);
    const dropped = droppedFrom(heard, n.key);
    if (dropped && (!m || dropped > m[0])) m = [dropped, "dropped"];
    if (!m) continue;
    const had = best.get(n.surah);
    // the better way of saying it; between equals, the one that is not an everyday word
    if (!had || m[0] > had.score || (m[0] === had.score && had.common && !n.common)) best.set(n.surah, { surah: n.surah, score: m[0], how: m[1], common: n.common });
  }
  return [...best.values()].sort((a, b) => b.score - a.score || Number(KNOWN.has(b.surah)) - Number(KNOWN.has(a.surah)) || a.surah - b.surah);
}

/**
 * The surahs to offer together for what was heard, best first. A name heard exactly (or with an ending) is
 * offered alone, unless another reads exactly as well ("জুমার": আল-জুমুআর, or আয-যুমার) or a surah asked for
 * often is the same name with a letter left out ("কাফ": আল-কাহফ or ক্বাফ). A name heard a letter off is offered
 * with every surah about as close.
 */
export function closeSurahs(guesses: readonly SurahGuess[]): SurahGuess[] {
  const top = guesses[0];
  if (!top) return [];
  const close = guesses.filter((g) => g.score >= top.score - CLOSE);
  if (top.score < 0.97) return close;
  return close.filter((g) => g === top || g.score >= 0.97 || (g.how === "dropped" && KNOWN.has(g.surah)));
}

/** How far below the best a surah may be and still be offered with it. */
export const CLOSE = 0.1;

/** A surah named in what was heard: where, which, and the ones about as close (best first, the first is `surah`). */
export type SurahHit = {
  surah: number;
  /** The ayah said with it, if one (already checked against the surah's ayahs). */
  ayah: number | null;
  /** The number said after it as heard, unchecked (the ayah for the other options: `ayahIn`). */
  heardAyah: number | null;
  /** The surahs offered together (2 or 3) when what was heard is close to more than one; else just this one. */
  options: number[];
  /** The words it took. */
  start: number;
  end: number;
  /** "সূরা" was said (or the surah was given by its number). */
  said: boolean;
};

/** An ayah number said after a surah's name or number, from word `i` on ("২৫৫", "আয়াত ২৫৫", "এর ২৫৫ নম্বর আয়াত"). */
type AyahSaid = { n: number; end: number; ayahWord: boolean };
function ayahAfter(keys: readonly string[], i: number): AyahSaid | null {
  let j = i;
  let ayahWord = false;
  for (let skip = 0; skip < 3 && j < keys.length; skip++) {
    if (isAyahWord(keys[j])) ayahWord = true;
    else if (!LINK_WORDS.has(keys[j]) && !isSurahWord(keys[j])) break;
    j++;
  }
  const n = readNumberAt(keys, j);
  if (!n || COUNT_WORDS.has(keys[n.end] ?? "")) return null;
  let end = n.end;
  // "২৫৫ নম্বর আয়াত": the word আয়াত after the number belongs to it
  if (end < keys.length && isAyahWord(keys[end])) {
    end++;
    ayahWord = true;
  }
  return { n: n.value, end, ayahWord };
}

/** Whether word i says "surah" (সূরা, সূরার, সূরাটা, surah). */
export const isSurahWord = (key: string) => SURAH_WORDS.has(key) || stems(key).some((s) => SURAH_WORDS.has(s.stem));
/** Whether word i says "ayah". */
export const isAyahWord = (key: string) => AYAH_WORDS.has(key) || stems(key).some((s) => AYAH_WORDS.has(s.stem));

/** The ayah a number after a surah names: its own number repeated is the surah ("সূরা ইয়াসীন ৩৬"); past its last ayah, the surah. */
function ayahOf(surah: number, n: number, saidAyah: boolean, byName: boolean): number | null {
  if (!saidAyah && byName && n === surah) return null;
  return n >= 1 && n <= AYAH_COUNTS[surah - 1] ? n : null;
}

/**
 * The surah named in what was heard, if any. `quranWord`: a Quran word was heard (খোলো, শোনাও, তিলাওয়াত…),
 * so a name that is also an everyday word counts. Names are tried over one to three words joined ("ইয়া সিন",
 * "আলে ইমরান"), the article dropped; numbers count after "সূরা" ("সূরা ৩৬", "৩৬ নম্বর সূরা", "2:255").
 */
export function findSurah(words: readonly Word[], quranWord: boolean): SurahHit | null {
  const keys = words.map((w) => w.key);
  const hits: (SurahHit & { score: number })[] = [];

  // "২:২৫৫"
  for (let i = 0; i + 2 < keys.length; i++) {
    if (keys[i + 1] !== ":" || !/^\d+$/.test(keys[i]) || !/^\d+$/.test(keys[i + 2])) continue;
    const s = Number(keys[i]);
    if (s < 1 || s > 114) continue;
    const a = Number(keys[i + 2]);
    hits.push({ surah: s, ayah: a >= 1 && a <= AYAH_COUNTS[s - 1] ? a : null, heardAyah: a, options: [s], start: i, end: i + 3, said: true, score: 1.2 });
  }

  for (let i = 0; i < keys.length; i++) {
    const surahBefore = (i > 0 && isSurahWord(keys[i - 1])) || (i > 1 && isSurahWord(keys[i - 2]) && ARTICLES.has(keys[i - 1]));
    // by number: "সূরা ৩৬", "সূরা নম্বর ৩৬", "৩৬ নম্বর সূরা", "ছত্রিশতম সূরা"
    if (i > 0 && isSurahWord(keys[i - 1])) {
      let j = i;
      while (j < keys.length && LINK_WORDS.has(keys[j]) && keys[j] !== ":") j++;
      const n = readNumberAt(keys, j);
      if (n && n.value >= 1 && n.value <= 114 && !(keys[n.end] === ":")) {
        const after = ayahAfter(keys, n.end);
        const ayah = after ? ayahOf(n.value, after.n, after.ayahWord, false) : null;
        hits.push({ surah: n.value, ayah, heardAyah: after?.n ?? null, options: [n.value], start: i - 1, end: after && ayah ? after.end : n.end, said: true, score: 1.1 });
      }
    }
    const n = readNumberAt(keys, i);
    if (n && n.value >= 1 && n.value <= 114 && n.end < keys.length && isSurahWord(keys[n.end]) && (n.ordinal || keys[n.end - 1] !== ":")) {
      const after = ayahAfter(keys, n.end + 1);
      const ayah = after ? ayahOf(n.value, after.n, after.ayahWord, false) : null;
      hits.push({ surah: n.value, ayah, heardAyah: after?.n ?? null, options: [n.value], start: i, end: after && ayah ? after.end : n.end + 1, said: true, score: 1.1 });
    }

    // আশ-শূরা: its name is folded like the word সূরা itself, so it counts only after সূরা or its article
    if (keys[i] === SHURA && i > 0 && (isSurahWord(keys[i - 1]) || ARTICLES.has(keys[i - 1]))) {
      const said = isSurahWord(keys[i - 1]) || (i > 1 && isSurahWord(keys[i - 2]));
      const after = ayahAfter(keys, i + 1);
      const ayah = after ? ayahOf(42, after.n, after.ayahWord, true) : null;
      hits.push({ surah: 42, ayah, heardAyah: after?.n ?? null, options: [42], start: i - 1, end: after && ayah ? after.end : i + 1, said, score: 1.05 });
      continue;
    }

    // by name, over one to three words
    if (ARTICLES.has(keys[i]) && i + 1 < keys.length) continue; // the name starts after its article
    if (NOT_NAMES.has(words[i].norm)) continue;
    let best: { len: number; guesses: SurahGuess[] } | null = null;
    for (let len = Math.min(3, keys.length - i); len >= 1; len--) {
      const parts = keys.slice(i, i + len);
      if (parts.some((k) => /^\d/.test(k) || k === ":" || isSurahWord(k) || isAyahWord(k))) continue;
      const joined = parts.filter((k, x) => !(x > 0 && ARTICLES.has(k))).join("");
      if (joined.length < 2) continue;
      const guesses = guessSurah(joined);
      if (!guesses.length) continue;
      if (!best || guesses[0].score > best.guesses[0].score + 0.02) best = { len, guesses };
    }
    if (!best) continue;
    const end = i + best.len;
    const top = best.guesses[0];
    // "তিন বার", "three times": a count; a number word is a name only as that very name ("তীন")
    if (COUNT_WORDS.has(keys[end] ?? "")) continue;
    if (!surahBefore && readNumberAt(keys, i)?.end === end && top.how !== "same") continue;
    const after = ayahAfter(keys, end);
    const ayahSaid = Boolean(after);
    // without "সূরা": a sure match, and an everyday word only beside a Quran word or an ayah number
    if (!surahBefore) {
      if (top.score < 0.9) continue;
      if (top.common && !quranWord && !ayahSaid) continue;
      if (top.score < 0.97 && !quranWord && !ayahSaid && joinedLength(keys, i, end) < 5) continue;
    } else if (top.score < 0.8) continue;
    const close = closeSurahs(best.guesses).filter((g) => surahBefore || quranWord || ayahSaid || !g.common);
    const ordered = orderClose(close.length ? close : [top]);
    const first = ordered[0];
    const ayah = after ? ayahOf(first, after.n, after.ayahWord, true) : null;
    hits.push({
      surah: first,
      ayah,
      heardAyah: after && !(after.n === first && !after.ayahWord) ? after.n : null,
      options: ordered.slice(0, 3),
      start: surahBefore ? (isSurahWord(keys[i - 1]) ? i - 1 : i - 2) : i,
      end: after && (ayah || after.ayahWord) ? after.end : end,
      said: surahBefore,
      score: top.score + (surahBefore ? 0.1 : 0),
    });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.score - a.score || Number(b.said) - Number(a.said) || a.start - b.start);
  const { score, ...hit } = hits[0];
  void score;
  // a number and a name both after "সূরা" ("সূরা তিন": আলে ইমরান (৩) or আত-তীন (৯৫)): both offered
  const twin = hits.find((h) => h !== hits[0] && h.start <= hit.end && h.end >= hit.start && h.surah !== hit.surah && h.said && hit.said && Math.abs(h.score - hits[0].score) <= 0.15);
  if (twin && !hit.options.includes(twin.surah)) hit.options = [...hit.options, twin.surah].slice(0, 3);
  return hit;
}

const joinedLength = (keys: readonly string[], from: number, to: number) => keys.slice(from, to).join("").length;

/** The ayah a number heard names in a surah: null when the surah has no such ayah (it then opens at its start). */
export const ayahIn = (surah: number, n: number | null): number | null => (n !== null && n >= 1 && n <= AYAH_COUNTS[surah - 1] ? n : null);

/** Close surahs in the order offered: the one heard exactly first, unless another is asked for far more often. */
function orderClose(guesses: SurahGuess[]): number[] {
  const sorted = [...guesses].sort((a, b) => {
    const ka = KNOWN.has(a.surah);
    const kb = KNOWN.has(b.surah);
    if (ka !== kb) return ka ? -1 : 1;
    return b.score - a.score || a.surah - b.surah;
  });
  return sorted.map((g) => g.surah);
}

/** The keys of every name (for the tests' check of which names come close to one another). */
export function surahNameKeys(): { surah: number; key: string; common: boolean }[] {
  return NAMES.map((n) => ({ ...n }));
}
