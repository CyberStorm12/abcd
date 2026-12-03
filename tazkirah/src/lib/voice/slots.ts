/**
 * The things a request carries, found in what was heard (voice control): which prayer ("আসরের", "zuhr"), which
 * deed's reminder ("তাহাজ্জুদের রিমাইন্ডার"), which dua ("সফরের দোয়া"), how many days ("তিন দিন", "এক সপ্তাহ",
 * "আজকের জন্য"), which para ("৩০ নম্বর পারা", "আমপারা"). Each is a table of the ways it is said, matched word by
 * word on the folded keys (normalize.ts), a slip of a letter allowed in longer words.
 *
 * Pure: understand.ts reads them all once per version heard.
 */
import { DEEDS, type PrayerName } from "@/content/deeds";
import { INFLECTED, foldPhrase, stems, wordMatch, type Stem, type Word } from "./normalize";
import { readNumberAt } from "./numbers";
import type { ReciterId } from "@/lib/recitation";
import type { DuaOccasion } from "./types";

/** Where a thing was said: the words from `start` to `end` (not included). */
export type Span = { start: number; end: number };
export type Found<T> = Span & { value: T; strength: number };

/** A heard word ready for comparing: its key and the stems under its endings. */
export type Token = { key: string; stems: Stem[] };
export const tokensOf = (words: readonly Word[]): Token[] => words.map((w) => ({ key: w.key, stems: stems(w.key) }));

/** Words that may stand inside a phrase without breaking it ("বন্ধ একটু রাখো"). */
export type Skippable = (i: number) => boolean;

/**
 * Whether the phrase (folded keys) is heard starting at word `i`, the skippable words between its words allowed:
 * the weakest word's strength and where it ends, or null.
 */
export function phraseAt(tokens: readonly Token[], i: number, phrase: readonly string[], skip?: Skippable): { strength: number; end: number } | null {
  let j = i;
  let strength = 1;
  for (let p = 0; p < phrase.length; p++) {
    if (p > 0) {
      let skipped = 0;
      while (j < tokens.length && skip?.(j) && skipped < 2 && !wordMatch(tokens[j].key, tokens[j].stems, phrase[p])) {
        j++;
        skipped++;
      }
    }
    const t = tokens[j];
    if (!t) return null;
    const m = wordMatch(t.key, t.stems, phrase[p]);
    if (!m) return null;
    strength = Math.min(strength, m);
    j++;
  }
  return { strength, end: j };
}

/** A table of the ways things are said: [value, "phrase one|phrase two|…"]. */
export class Lexicon<T> {
  private rows: { value: T; phrase: string[] }[] = [];
  /** Words heard a letter off don't count (short words that a slip turns into others: "নিয়ম" is not "নিয়ত"). */
  private strict: boolean;

  constructor(rows: readonly (readonly [T, string])[], opts: { strict?: boolean } = {}) {
    this.strict = opts.strict ?? false;
    for (const [value, phrases] of rows) {
      for (const p of phrases.split("|")) {
        const phrase = foldPhrase(p.trim());
        if (phrase.length) this.rows.push({ value, phrase });
      }
    }
    // longer phrases first: "সকাল সন্ধ্যার যিকির" before "যিকির"
    this.rows.sort((a, b) => b.phrase.length - a.phrase.length);
  }

  /** Every word of every phrase (folded), for telling the app's own words from a surah's name. */
  words(): string[] {
    return this.rows.flatMap((r) => r.phrase);
  }

  /** Every place one is said, none overlapping, longer and surer first, then left to right. */
  find(tokens: readonly Token[], skip?: Skippable, taken?: (i: number) => boolean): Found<T>[] {
    const all: Found<T>[] = [];
    for (let i = 0; i < tokens.length; i++) {
      if (taken?.(i)) continue;
      for (const r of this.rows) {
        const m = phraseAt(tokens, i, r.phrase, skip);
        if (m && (!this.strict || m.strength >= INFLECTED)) all.push({ value: r.value, start: i, end: m.end, strength: m.strength });
      }
    }
    all.sort((a, b) => b.end - b.start - (a.end - a.start) || b.strength - a.strength || a.start - b.start);
    const used = new Set<number>();
    const out: Found<T>[] = [];
    for (const f of all) {
      let free = true;
      for (let i = f.start; i < f.end; i++) if (used.has(i) || taken?.(i)) free = false;
      if (!free) continue;
      for (let i = f.start; i < f.end; i++) used.add(i);
      out.push(f);
    }
    return out.sort((a, b) => a.start - b.start);
  }
}

/* ───────────────────────────── prayers ───────────────────────────── */

export const PRAYERS = new Lexicon<PrayerName>([
  ["fajr", "ফজর|ফজরের নামাজ|ফাজর|ফজর ওয়াক্ত|ভোরের নামাজ|fajr|fazr|fajar|fojor|fozor|dawn prayer|morning prayer"],
  ["dhuhr", "যোহর|জোহর|যুহর|যোহোর|জোহোর|জহর|জহুর|যহুর|যহর|জুহর|দুপুরের নামাজ|dhuhr|zuhr|zohr|duhr|zuhar|zohar|johor|jhor|noon prayer"],
  ["asr", "আসর|আছর|বিকেলের নামাজ|বিকালের নামাজ|asr|asar|asor|afternoon prayer"],
  ["maghrib", "মাগরিব|মাগরেব|মাগরীব|সন্ধ্যার নামাজ|maghrib|magrib|maghreb|mogrib|sunset prayer|evening prayer"],
  ["isha", "এশা|ইশা|এশাহ|ইশার নামাজ|isha|esha|ishaa|night prayer"],
]);

/* ───────────────────────────── deeds (reminders) ───────────────────────────── */

/** Everyday names of the deeds whose reminders can be turned on or off (content/deeds.ts ids). */
const DEED_WORDS: [string, string][] = [
  ["salah", "পাঁচ ওয়াক্ত নামাজ|পাঁচ ওয়াক্ত|ওয়াক্তের নামাজ|five daily prayers|daily prayers"],
  ["jamaah", "জামাত|জামাআত|জামাতে নামাজ|জামাতের নামাজ|মসজিদে জামাত|মসজিদে যাওয়া|jamaat|jamaah|jamat|congregation|congregational prayer"],
  ["jumuah", "জুমা|জুমআ|জুমুআ|জুম্মা|জুমার নামাজ|jumuah|juma|jumma|jummah|friday prayer"],
  ["ramadan", "রমজান|রমযান|রমজানের রোজা|সাহরি|সেহরি|সাহরী|ramadan|ramzan|sehri|suhoor|sahur"],
  ["zakat", "যাকাত|জাকাত|zakat|zakah"],
  ["quran", "কুরআন|কোরআন|কুরআন তিলাওয়াত|কুরআন পড়া|তিলাওয়াত|quran|quran reading|recitation|reading quran"],
  ["adhkar", "সকাল সন্ধ্যার যিকির|সকাল সন্ধ্যার আমল|যিকির|জিকির|আযকার|আজকার|adhkar|azkar|dhikr|zikr|morning and evening adhkar"],
  ["tahajjud", "তাহাজ্জুদ|তাহাজ্জুদের নামাজ|শেষ রাতের নামাজ|tahajjud|qiyam|qiyamul layl"],
  ["istighfar", "ইস্তিগফার|ইস্তেগফার|তাওবা|তওবা|istighfar|astaghfirullah|repentance|tawbah"],
  ["salawat", "দরুদ|দরুদ শরীফ|দুরুদ|সালাওয়াত|salawat|durood|darood|durud|salawat on the prophet"],
  ["fasting-sunnah", "নফল রোজা|সুন্নত রোজা|রোজা|রোযা|সোমবার বৃহস্পতিবারের রোজা|আইয়ামে বীয|voluntary fasts|sunnah fasts|nafl fasts|fasting|fasts"],
  ["sadaqah", "সদকা|সাদাকা|দান|দান সদকা|দান খয়রাত|sadaqah|sadaqa|charity"],
  ["parents", "মা বাবা|বাবা মা|পিতামাতা|মাতাপিতা|parents|mother and father"],
  ["kinship", "আত্মীয়|আত্মীয়তা|আত্মীয়তার সম্পর্ক|আত্মীয় স্বজন|relatives|kinship|family ties"],
  ["neighbours", "প্রতিবেশী|প্রতিবেশীর হক|neighbours|neighbors|neighbour|neighbor"],
  ["anger", "রাগ|রাগ নিয়ন্ত্রণ|anger|controlling anger"],
  ["truth", "সত্য বলা|সত্য কথা|সত্য|ওয়াদা|ওয়াদা রক্ষা|truth|honesty|truthfulness|promises"],
  ["backbiting", "গীবত|চোগলখুরি|পরনিন্দা|backbiting|gossip"],
  ["gaze", "দৃষ্টি|দৃষ্টির হেফাজত|চোখের হেফাজত|লজ্জাস্থানের হেফাজত|gaze|lowering the gaze|guarding the gaze"],
  ["riba", "সুদ|হারাম উপার্জন|riba|interest|usury"],
  ["intoxicants", "মাদক|নেশা|intoxicants|drugs|alcohol"],
  ["arrogance", "অহংকার|অহঙ্কার|arrogance|pride"],
  ["hijab", "পর্দা|লজ্জাশীলতা|hijab|modesty"],
];
export const DEED_NAMES = new Lexicon<string>([
  // each deed's own title as the app shows it ("ইস্তিগফার ও তাওবা"), and its id
  ...DEEDS.map((d) => [d.id, `${d.title}|${d.id.replace(/-/g, " ")}`] as const),
  ...DEED_WORDS,
]);

/* ───────────────────────────── duas ───────────────────────────── */

export const OCCASIONS = new Lexicon<DuaOccasion>([
  ["salah", "নামাজের পরের|নামাজের পর|সালাতের পর|নামাজের পরে|সালাতের পরে|সালাতের পরের|ফরজ নামাজের পরে|নামাজ শেষে|after prayer|after salah|after the prayer"],
  ["sleep", "ঘুম|ঘুমের|ঘুমানোর|ঘুমাতে যাওয়ার|ঘুমানোর আগে|শোয়ার|শোয়ার সময়|ঘুম থেকে ওঠার|ঘুম থেকে উঠে|জেগে ওঠার|sleep|sleeping|bedtime|before sleeping|waking up|wake up"],
  ["home", "ঘর থেকে বের হওয়ার|বাড়ি থেকে বের হওয়ার|বাসা থেকে বের হওয়ার|বের হওয়ার|ঘরে ঢোকার|ঘরে প্রবেশের|বাড়িতে ঢোকার|ঘর|বাড়ি|leaving home|leaving the house|going out|entering home|home"],
  ["masjid", "মসজিদ|মসজিদে ঢোকার|মসজিদে প্রবেশের|মসজিদ থেকে বের হওয়ার|mosque|masjid|entering the mosque"],
  ["eating", "খাওয়া|খাওয়ার|খাবার|খাওয়ার আগে|খাওয়ার পরে|খাওয়া শেষে|খাওয়ার শুরুতে|eating|food|meal|before eating|after eating"],
  ["iftar", "ইফতার|ইফতারি|iftar|breaking the fast"],
  ["toilet", "টয়লেট|বাথরুম|শৌচাগার|পায়খানা|toilet|bathroom|washroom|restroom"],
  ["travel", "সফর|ভ্রমণ|যাত্রা|গাড়িতে ওঠার|বাহনে ওঠার|travel|travelling|traveling|journey|trip"],
  ["distress", "বিপদ|বিপদে|দুশ্চিন্তা|চিন্তা|দুঃখ|দুঃখের|কষ্ট|কষ্টের|পেরেশানি|মুসিবত|বিপদ আপদ|মন খারাপ|মন খারাপের|ভয়|ভয়ের|ভয় পেলে|distress|anxiety|worry|trouble|grief|hardship|difficulty"],
  ["wudu", "ওযু|অজু|ওজু|উযু|অযু|ওযুর পরে|ওযুর পরের|wudu|wudhu|ablution"],
  ["adhan", "আযান|আজান|আযানের পরে|আযানের পরের|আযানের জবাব|adhan|azan|athan|after the adhan"],
  ["anger", "রাগ|রাগ হলে|রাগের সময়|গোস্বা|anger|angry"],
  ["rain", "বৃষ্টি|বৃষ্টির সময়|বৃষ্টি হলে|rain|raining"],
  ["istighfar", "সাইয়েদুল ইস্তিগফার|সাইয়িদুল ইস্তিগফার|সায়্যিদুল ইস্তিগফার|ইস্তিগফার|তওবা|তাওবা|ক্ষমা চাওয়ার|sayyidul istighfar|sayyid al istighfar|istighfar"],
]);

/* ───────────────────────────── days ───────────────────────────── */

const DAY_WORDS = new Set(foldPhrase("দিন দিনের দিনে দিনই দিনটা day days"));
const WEEK_WORDS = new Set(foldPhrase("সপ্তাহ সপ্তাহের সপ্তাহে হপ্তা week weeks"));
const MONTH_WORDS = new Set(foldPhrase("মাস মাসের মাসে month months"));
const A_WORDS = new Set(foldPhrase("a one an"));
const TODAY_ONLY = new Lexicon<number>([
  [1, "আজকের জন্য|শুধু আজ|শুধু আজকে|শুধু আজকের জন্য|আজকে|আজ|আজকের দিন|for today|today|just today|for the day"],
  [2, "কাল পর্যন্ত|আগামীকাল পর্যন্ত|until tomorrow|till tomorrow"],
  [3, "পরশু পর্যন্ত"],
]);
const JOINED_DAY = foldPhrase("দিন")[0];

/** Days said: `today` when said as "আজকের জন্য", "শুধু আজ" (1) or "কাল পর্যন্ত" (2) rather than as a count. */
export type DaysFound = Found<number> & { today: boolean };

/** How many days were said ("৩ দিন", "তিন দিন", "দুদিন", "এক সপ্তাহ" 7, "এক মাস" 30, "আজকের জন্য" 1), or null. */
export function daysSaid(words: readonly Word[]): DaysFound | null {
  const keys = words.map((w) => w.key);
  for (let i = 0; i < keys.length; i++) {
    // "দুদিন", "তিনদিন": the count joined to দিন
    if (keys[i].length > JOINED_DAY.length && keys[i].endsWith(JOINED_DAY)) {
      const n = readNumberAt([keys[i].slice(0, -JOINED_DAY.length)], 0);
      if (n && n.end === 1) return { value: n.value, start: i, end: i + 1, strength: 1, today: false };
    }
    const n = readNumberAt(keys, i) ?? (A_WORDS.has(keys[i]) ? { value: 1, start: i, end: i + 1, ordinal: false } : null);
    if (!n || n.ordinal) continue;
    const unit = keys[n.end];
    const by = DAY_WORDS.has(unit) || stems(unit ?? "").some((s) => DAY_WORDS.has(s.stem)) ? 1 : WEEK_WORDS.has(unit) ? 7 : MONTH_WORDS.has(unit) ? 30 : 0;
    if (by) return { value: n.value * by, start: n.start, end: n.end + 1, strength: 1, today: false };
  }
  // "সপ্তাহখানেক", "এক সপ্তাহের জন্য" heard without its number
  for (let i = 0; i < keys.length; i++) {
    if (WEEK_WORDS.has(keys[i]) || stems(keys[i]).some((s) => WEEK_WORDS.has(s.stem))) return { value: 7, start: i, end: i + 1, strength: 0.9, today: false };
  }
  // "আজকের জন্য"; not "আজ থেকে" (from today on)
  const today = TODAY_ONLY.find(tokensOf(words)).find((f) => !FROM.has(keys[f.end]));
  return today ? { ...today, today: true } : null;
}
const FROM = new Set(foldPhrase("থেকে হতে from"));

/* ───────────────────────────── para ───────────────────────────── */

const PARA_WORDS = new Set(foldPhrase("পারা পারার পারাটা সিপারা জুজ juz juzz para sipara parah"));
const LAST_PARA = new Lexicon<number>([
  [30, "আমপারা|আম পারা|আম্মা পারা|আমপারার|শেষ পারা|শেষের পারা|juz amma|amma para|ampara|last juz|last para"],
]);
const LINKS = new Set(foldPhrase("নম্বর নাম্বার নং number no"));

/** Which para was said ("৩০ নম্বর পারা", "পারা ৩০", "ত্রিশতম পারা", "আমপারা", "juz 30", "30th juz"), or null. */
export function paraSaid(words: readonly Word[]): Found<number> | null {
  const tokens = tokensOf(words);
  const last = LAST_PARA.find(tokens);
  if (last.length) return last[0];
  const keys = words.map((w) => w.key);
  const isPara = (i: number) => i >= 0 && i < keys.length && (PARA_WORDS.has(keys[i]) || tokens[i].stems.some((s) => PARA_WORDS.has(s.stem)));
  for (let i = 0; i < keys.length; i++) {
    const n = readNumberAt(keys, i);
    if (!n || n.value < 1 || n.value > 30) continue;
    if (isPara(n.end)) return { value: n.value, start: n.start, end: n.end + 1, strength: 1 };
    let b = n.start - 1;
    while (b >= 0 && LINKS.has(keys[b])) b--;
    if (isPara(b)) return { value: n.value, start: b, end: n.end, strength: 1 };
  }
  return null;
}

/* ───────────────────────────── smaller things ───────────────────────────── */

/** The reciters a voice can name ("হুসারির কণ্ঠে", "Mishary"): lib/recitation.ts ids. */
export const RECITERS = new Lexicon<ReciterId>([
  ["alafasy", "আফাসি|আফাসী|আলাফাসি|আল আফাসি|মিশারি|মিশারী|মিশারি রাশিদ|alafasy|afasy|alafasi|mishary|mishari|mishary rashid"],
  ["husary_muallim", "হুসারি|হুসারী|হোসারি|হুসরী|খলিল হুসারি|মাহমুদ খলিল|husary|husari|hussary|al husary|mahmoud khalil"],
  ["minshawi_teacher", "মিনশাভি|মিনশাবি|মিনশাওয়ি|মিনশাভী|মিনশাবী|minshawi|minshawy|al minshawi"],
]);

/** "সব", "all": a pause of every reminder, not only the prayers'. */
export const ALL = new Lexicon<true>([[true, "সব|সবগুলো|সবগুলা|সকল|সমস্ত|সব রকম|সব ধরনের|all|every|everything|all of them"]], { strict: true });

/** A missed fast, for "একটা রোজার কাযা রেখেছি". */
export const FAST = new Lexicon<true>([[true, "রোজা|রোযা|রোজার|সিয়াম|fast|fasts|fasting|roza"]]);
