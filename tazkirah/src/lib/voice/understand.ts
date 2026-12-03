/**
 * What was meant, from what the phone heard (voice control; no AI). The recognizer gives up to five versions of
 * what was said, best first. Each is read for the things it names (a prayer, a surah and ayah, a para, days, a
 * deed, a dua's occasion: slots.ts, surahs.ts, numbers.ts) and matched against every way of saying every request
 * (catalog.ts). How well a version fits a request counts its words heard a letter off and the words left over;
 * the versions further down the list, or heard with less confidence, count for less.
 *
 * Then, in this order: হ্যাঁ/না when a question waits; "বাতিল"; a hadith by its book and number; a question
 * about the religion's rulings (never answered: religious.ts); "[বিষয়] খোঁজো"; the requests. A request that
 * changes something (a tick, a reminder, playing…) is done only when the best version clearly says it; when it
 * doesn't, or two requests are about as close, the person picks (never more than three, best first). A
 * question is never taken for a change ("আসর কি পড়েছি?" ticks nothing). Words that fit nothing are looked up
 * when they are a few and give no command; on the search page anything that isn't clearly a command is.
 *
 * Pure and quick (a few milliseconds): no I/O; only the compiled rules and the surah names already guessed
 * (surahs.ts) are kept between calls.
 */
import { COLLECTIONS } from "@/content/collections";
import { bn } from "@/lib/bn";
import { parseBookQuery } from "@/lib/book-numbers";
import { foldBn, parseJump, variantIndex } from "@/lib/search-shared";
import { QURAN_CUES, REMIND, RULES, bareIntent, type Rule, type SlotName, type Slots } from "./catalog";
import { INFLECTED, foldPhrase, heardWords, wordMatch, type Word } from "./normalize";
import { numbersIn, readNumberAt } from "./numbers";
import { rulingQuestion } from "./religious";
import { ALL, DEED_NAMES, FAST, Lexicon, OCCASIONS, PRAYERS, RECITERS, daysSaid, paraSaid, tokensOf, type Found, type Token } from "./slots";
import { findSurah, isAyahWord, isSurahWord, NAME_STARTS } from "./surahs";
import { INTENT_CLASS, type HeardAlt, type Intent, type UnderstandContext, type Understood } from "./types";

/* ───────────────────────────── how sure ───────────────────────────── */

/** A request that changes nothing (an answer, a page) is taken from this score up. */
const CLEAR = 0.72;
/** A request that changes something (class now or ask) only from this score up, from the best version heard. */
const SURE = 0.8;
/** Below this, a request is not even offered. */
const WEAK = 0.5;
/** Two requests this close are both offered: a change, or a page or an answer (a wrong one costs little). */
const MARGIN = 0.08;
const MARGIN_SAFE = 0.04;
/** How much each version heard counts, by its place in the list. */
const RANK = [1, 0.92, 0.88, 0.85, 0.82];
/** At most this many versions are read. */
const MAX_VERSIONS = 5;

/* ───────────────────────────── word lists ───────────────────────────── */

const lexicon = (words: string, strict = true) => new Lexicon<true>([[true, words]], { strict });
const keySet = (words: string) => new Set(words.split("|").flatMap((w) => foldPhrase(w)));

/** Words that say nothing about the request: skipped inside a phrase and not counted against a match. */
const FILLERS = keySet(
  [
    "একটু|প্লিজ|প্লীজ|দয়া|তো|ভাই|ভাইয়া|আপু|আপা|হ্যালো|হাই|শুনুন|শোনো|শুনো|আচ্ছা|আমাকে|আমায়|আমার|আমি|তুমি|আপনি|তাযকিরাহ|তাজকিরা|তাজকিরাহ",
    "ইনশাআল্লাহ|ইনশাল্লাহ|আলহামদুলিল্লাহ|মাশাআল্লাহ|সুবহানাল্লাহ|বিসমিল্লাহ|আসসালামু|আলাইকুম|উম|হুম|তাহলে|ওহ|ওহো|আহ|উহ|আরে",
    "please|pls|kindly|hey|hi|hello|ok|okay|so|um|uh|hmm|just|me|my|i|the|a|an|to|can|could|would|will|you|want|wanna|like|need|lets|let's|us|tazkirah",
  ].join("|"),
);
/** Words that say little (polite verbs, "now", "what"): they count for less when nothing explains them. */
const LIGHT = keySet(
  "করো|করুন|কর|করেন|করবে|করবেন|করে|দাও|দিন|দেন|দে|দেও|দিবে|দেবে|বলো|বলুন|বলেন|বল|দেখাও|দেখান|জানাও|জানান|চাই|লাগবে|হবে|এখন|আছে|কী|কি|কোন|এটা|এই|show|tell|give|what|is|are|do|does|now|it|this|of|for|in|on|at|and",
);
const LIGHT_WEIGHT = 0.3;
/** Sounds made while thinking, as said: no word at all, so never taken for one ("হুম" is folded like "হোম"). */
const NOISE = new Set(["হুম", "হুমম", "হুঁ", "হু", "উম", "উমম", "আঁ", "hmm", "hmmm", "hm", "um", "umm", "uh", "uhh", "uhm", "er", "erm"]);

/** Asking words: what was heard with one is a question, never a statement of something done. */
const QUESTION = lexicon("কি|কী|কিনা|কি না|নাকি|কখন|কবে|কত|কয়টা|কয়টায়|কটায়|কোন|কোনটা|কোথায়|কেন|কিভাবে|কীভাবে|কেমন|কতক্ষণ");
const POLITE = new Set(["can", "could", "would", "will"]);
/**
 * Words that say "don't" ("রিমাইন্ডার বন্ধ করো না", "don't make the text bigger", "never stop"): a change said
 * with one that is not the rule's own ("দিও না" is how a pause is asked for) is not asked for.
 */
const NEGATION = lexicon("না|নাহ|নি|নাই|নেই|নয়|not|don't|do not|never|no|nope|didn't|doesn't|won't|can't|cannot|shouldn't|wouldn't|couldn't|isn't|aren't|wasn't|weren't|haven't|hasn't");
/** Said first, a no corrects what was heard before ("না, আসর পড়েছি"): not a "don't", and no part of the request. */
const CORRECTION = keySet("না|নাহ|no|nope|nah");
/** Words that say it is not yet decided ("হয়তো", "ভাবছি", "maybe"): a change said with one is asked about, not made. */
const HEDGE = lexicon("হয়তো|হয়ত|মনে হয়|ভাবছি|ভাবছিলাম|চিন্তা করছি|উচিত|উচিৎ|দরকার কি|maybe|perhaps|probably|might|i think|thinking of|thinking about");
/** Words said before a question ("so when is Asr"): "I have prayed" is no question. */
const INTERJECTIONS = new Set(["so", "hey", "hi", "hello", "ok", "okay", "um", "uh", "hmm", "well", "and", "but", "please", "tazkirah"]);
const QUESTION_START = new Set(["did", "do", "does", "have", "has", "is", "are", "was", "were", "can", "could", "should", "will", "would", "what", "when", "where", "which", "why", "how", "who", "am", "whats", "what's", "hows"]);
/** Words that ask for something to be done: with one, words that fit no request are not looked up. */
const COMMAND = lexicon(
  "খোলো|খুলুন|খোল|দেখাও|দেখান|শোনাও|শুনাও|চালাও|চালু|বন্ধ|থামাও|থামো|করো|করুন|কর|দাও|দিন|রাখো|রাখুন|পড়েছি|পড়লাম|পড়ো|পড়ব|যাও|বদলাও|পাল্টাও|লেখো|মুছে|মুছো|বসাও|সেট|শুরু|বাড়াও|কমাও|তুলে|সরাও|আনো|আনুন|ডাকো|ডাকুন|কল|ফোন|মেসেজ|open|show|play|stop|pause|turn|set|change|delete|start|go|read|remove|make|put|add|enable|disable|mute|call|text|send|buy|order|bring|take|get|cook|book|tell|give|explain|close|shut|switch|write|check|lock|unlock|clean|wash|drive|টিক",
);

/** হ্যাঁ to a question waiting: said first ("হ্যাঁ, তিন দিন"), or alone with the question's own verb ("করো"). */
const AFFIRM = "হ্যাঁ|হ্যা|হা|হাঁ|হুম|জি|জী|জ্বি|জ্বী|ঠিক আছে|ঠিক|আচ্ছা|অবশ্যই|নিশ্চয়ই|yes|yeah|yep|yup|ya|ok|okay|sure|of course|alright|all right|right|correct|confirm|definitely";
const AFFIRMS = lexicon(AFFIRM);
const YES = lexicon(`${AFFIRM}|করো|করুন|করেন|কর|রাখো|রাখুন|রাখেন|দাও|দিন|দেন|do it|go ahead|please do|go on`);
/** Verbs with a direction ("বন্ধ রাখো", "চালু করো"): a yes only after a হ্যাঁ, since the question waiting may be the other way. */
const DIRECTED = lexicon("চালাও|চালান|চালু করো|চালু করেন|চালু করুন|শুরু করো|শুরু করেন|শুরু করুন|বন্ধ রাখুন|বন্ধ রাখো|বন্ধ রাখেন|বন্ধ করো|বন্ধ করেন|বন্ধ করুন");
const NO = lexicon("না|নাহ|নো|থাক|থাকুক|বাদ দাও|বাদ দিন|বাদ|দরকার নেই|দরকার নাই|লাগবে না|চাই না|করো না|করবেন না|না থাক|no|nope|nah|don't|dont|do not|not now|never mind|nevermind|stop|cancel");
/** "বাতিল", when no question waits. */
const CANCEL = lexicon("থাক|থাক থাক|না থাক|থাক না|না না থাক|বাতিল|বাতিল করো|বাতিল করুন|এটা বাতিল করো|কিছু না|কিছুই না|বাদ দাও|বাদ দিন|দরকার নেই|cancel|cancel that|cancel it|cancel this|stop that|never mind|nevermind|nothing|forget it|stop listening|no thanks");

/** "[বিষয়] খোঁজো", "search for [it]". */
const SEARCH_VERBS = lexicon(
  "খোঁজো|খুঁজো|খোজো|খুজো|খোঁজ|খুঁজুন|খুজুন|খোঁজেন|খুঁজে দেখাও|খুঁজে দাও|খুঁজে বের করো|খুঁজে দেখো|খুঁজে দিন|সার্চ করো|সার্চ দাও|সার্চ করুন|সার্চ|খোঁজ করো|খোঁজ দাও|search for|search|find|look up|look for|lookup|find me",
);
/** "[বিষয়] নিয়ে হাদিস", "hadith about [it]": words that join a subject to what is wanted about it. */
const CONNECTORS = lexicon("নিয়ে|উপর|ওপর|সম্পর্কে|সম্বন্ধে|বিষয়ে|বিষয়ক|সংক্রান্ত|ব্যাপারে|এর|about|on|regarding|related to|concerning|of");
const HEADS = lexicon("হাদিস|হাদীস|হাদিসগুলো|আয়াত|আয়াতগুলো|ফজিলত|ফযীলত|ফযিলত|hadith|hadiths|ahadith|verses|verse|ayat|ayahs|virtue|virtues|merits");
const VIRTUE = lexicon("ফজিলত|ফযীলত|ফযিলত|virtue|virtues|merits");
/** Words left out of a search's words ("কী হাদিস আছে দেখাও"). */
const SEARCH_STOP = lexicon("কী|কি|আছে|কোন|কিছু|দেখাও|দেখান|দাও|দিন|করো|করুন|বলো|পড়ে|শোনাও|show|me|some|any|give|tell|is|are|there|what|with|for|in");

/** Hadith books as said ("বুখারী", "সহীহ মুসলিম", "Abu Dawud"): content/collections.ts slugs. */
const BOOK_SAYINGS: Record<string, string> = {
  bukhari: "বুখারি|বোখারী|বোখারি|বুখারী শরীফ|bukhari|bokhari|bukhary",
  muslim: "মুসলিম শরীফ|muslim",
  abudawud: "আবু দাউদ|আবুদাউদ|abu dawud|abu daud|abu dawood",
  tirmidhi: "তিরমিযী|তিরমিজি|তিরমিজী|তিরমিযি|tirmidhi|tirmizi",
  nasai: "নাসাঈ|নাসায়ী|নাসাই|nasai|nasaee",
  ibnmajah: "ইবনে মাজাহ|ইবনে মাজা|ইবন মাজাহ|ইবনু মাজাহ|ibn majah|ibne majah",
  malik: "মুয়াত্তা|মুওয়াত্তা|মুয়াত্তা মালিক|muwatta|muatta",
  ahmad: "মুসনাদে আহমাদ|মুসনাদ আহমাদ|মুসনাদে আহমদ|musnad ahmad",
  darimi: "দারিমী|দারেমী|darimi",
  riyadussalihin: "রিয়াদুস সালেহীন|রিয়াযুস সালেহীন|রিয়াদুস সালিহীন|riyadus salihin|riyad as salihin|riyadussalihin",
  adab: "আদাবুল মুফরাদ|adab al mufrad|adabul mufrad",
  bulugh: "বুলুগুল মারাম|bulugh al maram",
  mishkat: "মিশকাত|মেশকাত|mishkat",
  shamail: "শামায়েল|শামায়েলে তিরমিযী|shamail",
  nawawi: "আরবাঈন নববী|নববী|nawawi",
  qudsi: "হাদীসে কুদসী|কুদসী|qudsi",
  dehlawi: "আরবাঈন দেহলভী|দেহলভী",
};
const BOOKS = new Lexicon<string>(
  COLLECTIONS.map((c) => [c.slug, [c.short, c.bn.replace(/\(.*\)/, ""), c.en, BOOK_SAYINGS[c.slug] ?? ""].filter(Boolean).join("|")] as const),
  { strict: true },
);
const EDITIONS = new Lexicon<"ap" | "if">(
  [
    ["ap", "আধুনিক|আধুনিক প্রকাশনী|আধুনিক প্রকাশনীর|adhunik|adhunik prokashoni"],
    ["if", "ইফা|ইফাবা|ইসলামিক ফাউন্ডেশন|ইসলামী ফাউন্ডেশন|islamic foundation|ifa|ifb"],
  ],
  { strict: true },
);
/** Words that may stand around a hadith's book and number ("সহীহ বুখারীর ৫ নম্বর হাদিস খোলো"). */
const HADITH_AROUND = lexicon(`হাদিস|হাদীস|নম্বর|নাম্বার|নং|শরীফ|সহীহ|সহিহ|এর|খোলো|খুলুন|দেখাও|দেখান|পড়ব|hadith|number|no|sahih|of|open|show|read|go`);

type Vocabulary = {
  /** Every word in the rules and the things a voice names: not taken for a surah's name, nor for another word. */
  all: Set<string>;
  /** The words a rule asks for or allows, and the names: not those that only rule a request out ("গাড়ি", "খবর"). */
  own: Set<string>;
};
let vocabulary: Vocabulary | null = null;
function appWords(): Vocabulary {
  if (vocabulary) return vocabulary;
  const own = new Set<string>([...FILLERS, ...LIGHT]);
  const all = new Set<string>();
  const add = (part: string, into: Set<string>) => {
    for (const alt of part.split(/\s*[+|]\s*/)) if (!alt.startsWith("@")) for (const k of foldPhrase(alt)) into.add(k);
  };
  for (const r of RULES) {
    add(r.need, own);
    add(r.may ?? "", own);
    add(r.not ?? "", all);
  }
  for (const l of [PRAYERS, DEED_NAMES, OCCASIONS]) for (const k of l.words()) own.add(k);
  for (const k of own) all.add(k);
  vocabulary = { all, own };
  return vocabulary;
}
const QURAN_CUE = lexicon(QURAN_CUES, false);
const REMINDER = lexicon(REMIND);
/** Words that may stand between a number and what it counts ("২৫৫ নম্বর আয়াত", "number of"). */
const LINKS = keySet("নম্বর|নাম্বার|নং|এর|number|no|of|the");
/** Words that make a prayer's name one thing with it ("আসরের নামাজ", "Asr prayer"). */
/** "তিন বার", "three times": left as heard for surahs.ts, which takes a count for no surah and no ayah. */
const COUNTS = keySet("বার|বারে|বারবার|দফা|times|time|twice|thrice");
const PRAYER_WORD = keySet("নামাজ|নামায|সালাত|ওয়াক্ত|prayer|salah|salat|namaz");

/* ───────────────────────────── rules, compiled ───────────────────────────── */

type Alt = { slot: SlotName } | { words: string[] };
type Group = Alt[];
type Compiled = { rule: Rule; index: number; need: Group[]; may: Group[]; not: Group[] };
const SLOT_NAMES: readonly SlotName[] = ["prayer", "surah", "ayah", "para", "days", "deed", "occasion", "num", "reciter", "qada", "all", "owner"];

function groups(text: string | undefined): Group[] {
  if (!text) return [];
  return text.split(" + ").map((g) =>
    g
      .split("|")
      .map((a) => a.trim())
      .filter(Boolean)
      .map((a): Alt => {
        if (!a.startsWith("@")) return { words: foldPhrase(a) };
        const slot = SLOT_NAMES.find((n) => n === a.slice(1));
        if (!slot) throw new Error(`voice catalog: no slot ${a}`);
        return { slot };
      })
      .filter((a) => "slot" in a || a.words.length > 0),
  );
}

let compiled: Compiled[] | null = null;
const rules = (): Compiled[] => (compiled ??= RULES.map((rule, index) => ({ rule, index, need: groups(rule.need), may: groups(rule.may), not: groups(rule.not) })));

/* ───────────────────────────── one version heard ───────────────────────────── */

type Hit = { start: number; end: number; strength: number };

/** One version of what was heard, read. */
type Reading = {
  rank: number;
  text: string;
  /** How much it counts: its place in the list and the recognizer's confidence. */
  trust: number;
  words: Word[];
  tokens: Token[];
  /** Heard as a question: a question mark, or an asking word ("কখন", "কি", "when", "did"). */
  question: boolean;
  /** Heard with a question mark. */
  asked: boolean;
  /** Said as not yet decided ("হয়তো", "maybe"). */
  hedged: boolean;
  /** Where a "don't" was said. */
  negations: Hit[];
  /** How many words a no said first takes, with the fillers around it ("না না, …"): 0 when none was. */
  lead: number;
  filler: boolean[];
  /** Sounds made while thinking ("হুম", "um"): fillers that match no word. */
  noise: boolean[];
  /** Words the app knows as they are (a rule's word, a prayer's, a deed's): never taken for another word. */
  known: boolean[];
  /** Each word's weight in a match's coverage (fillers 0, light words less). */
  weight: number[];
  slots: Slots;
  spans: Map<SlotName, Hit[]>;
  /** A known word's match strength at each heard word, worked out once. */
  memo: Map<string, Float64Array>;
};

function read(alt: HeardAlt, rank: number): Reading {
  const heard = heardWords(alt.text);
  const words = heard.words;
  const tokens = tokensOf(words);
  const noise = words.map((w) => NOISE.has(w.norm));
  // "না, সূরা ইয়াসিন শোনাও", "no no, play Yasin": a no said first corrects what was heard before, and the rest is
  // the request (the no still answers a question waiting, "না থাক" is still a cancel, "no reminders today" a pause)
  let lead = 0;
  while (lead < tokens.length && (noise[lead] || CORRECTION.has(tokens[lead].key) || FILLERS.has(tokens[lead].key))) lead++;
  if (lead === tokens.length || !tokens.slice(0, lead).some((t) => CORRECTION.has(t.key))) lead = 0;
  const filler = tokens.map((t, i) => noise[i] || FILLERS.has(t.key) || (i < lead && CORRECTION.has(t.key)));
  const weight = tokens.map((t, i) => (filler[i] ? 0 : LIGHT.has(t.key) ? LIGHT_WEIGHT : 1));
  const [w0 = "", w1 = ""] = words.slice(0, 2).map((w) => w.norm);
  // "can you play Yasin" asks for it; "can I…", "did I…", "when is…" ask
  const polite = POLITE.has(w0) && (w1 === "you" || w1 === "u");
  const opens = QUESTION_START.has(w0) || (INTERJECTIONS.has(w0) && QUESTION_START.has(w1) && !(POLITE.has(w1) && words[2]?.norm === "you"));
  const question = (heard.asked && !polite) || QUESTION.find(tokens).length > 0 || (!polite && opens);
  const confidence = alt.confidence === null || !Number.isFinite(alt.confidence) ? 1 : 0.8 + 0.2 * Math.min(1, Math.max(0, alt.confidence));
  const { slots, spans } = readSlots(words, tokens);
  const negations = NEGATION.find(tokens)
    .filter((f) => f.start >= lead && !noise.slice(f.start, f.end).some(Boolean))
    .map((f) => ({ start: f.start, end: f.end, strength: f.strength }));
  const hedged = HEDGE.find(tokens).length > 0;
  const vocab = appWords().all;
  const known = tokens.map((t) => vocab.has(t.key) || t.stems.some((x) => x.stem.length >= 3 && vocab.has(x.stem)));
  return { rank, text: alt.text.trim(), trust: (RANK[rank] ?? 0.8) * confidence, words, tokens, question, asked: heard.asked, hedged, negations, lead, filler, noise, known, weight, slots, spans, memo: new Map() };
}

/** The things named in what was heard, and where. */
function readSlots(words: readonly Word[], tokens: readonly Token[]): { slots: Slots; spans: Map<SlotName, Hit[]> } {
  const keys = tokens.map((t) => t.key);
  const spans = new Map<SlotName, Hit[]>();
  const put = (name: SlotName, h: Hit) => spans.set(name, [...(spans.get(name) ?? []), h]);

  // A surah: the app's own words are not taken for names ("দোয়া খোলো" is not সূরা আদ-দুহা), except after "সূরা".
  const { all: vocab, own: ruleWords } = appWords();
  const afterSurah = (i: number) => (i > 0 && isSurahWord(keys[i - 1])) || (i > 1 && isSurahWord(keys[i - 2]) && keys[i - 1].length <= 3);
  const cues = QURAN_CUE.find(tokens);
  const cue = (i: number) => cues.some((f) => i >= f.start && i < f.end && f.strength >= INFLECTED);
  const masked = words.map((w, i) => {
    const k = w.key;
    const ours = vocab.has(k) || tokens[i].stems.some((s) => s.stem.length >= 3 && vocab.has(s.stem));
    const startsName = (NAME_STARTS.get(k) ?? []).some((rest) => rest.every((r, x) => keys[i + 1 + x] === r));
    if (!ours || startsName || (afterSurah(i) && !cue(i)) || isSurahWord(k) || isAyahWord(k) || LINKS.has(k) || COUNTS.has(k) || /^\d/.test(k) || k === ":" || readNumberAt(keys, i)) return w;
    return { ...w, key: "\u2063" };
  });
  const surah = findSurah(masked, cues.length > 0);
  if (surah) put("surah", { start: surah.start, end: surah.end, strength: 1 });
  const inSurah = (i: number) => surah !== null && i >= surah.start && i < surah.end;

  // Prayers named, not as a surah's name; "আসরের নামাজ" is one thing.
  const prayerFinds = PRAYERS.find(tokens, undefined, inSurah).map((f) => {
    const next = tokens[f.end];
    const more = next && (PRAYER_WORD.has(next.key) || next.stems.some((s) => PRAYER_WORD.has(s.stem)));
    return more ? { ...f, end: f.end + 1 } : f;
  });
  const prayers = [...new Set(prayerFinds.map((f) => f.value))];
  for (const f of prayerFinds) put("prayer", f);

  const para = paraSaid(words);
  if (para) put("para", para);
  const days = daysSaid(words);
  if (days) put("days", days);
  const deed = DEED_NAMES.find(tokens, undefined, inSurah)[0] ?? null;
  if (deed) put("deed", deed);
  const occasion = OCCASIONS.find(tokens)[0] ?? null;
  if (occasion) put("occasion", occasion);
  const reciter = RECITERS.find(tokens)[0] ?? null;
  if (reciter) put("reciter", reciter);
  const all = ALL.find(tokens);
  for (const f of all) put("all", f);

  // An ayah number said without a surah ("আয়াত ২৫৫", "২৫৫ নম্বর আয়াত"): the reader's surah's.
  let ayah: number | null = null;
  if (!surah) {
    for (let i = 0; i < keys.length && ayah === null; i++) {
      if (!isAyahWord(keys[i])) continue;
      let j = i + 1;
      while (j < keys.length && LINKS.has(keys[j])) j++;
      const after = readNumberAt(keys, j);
      if (after) {
        ayah = after.value;
        put("ayah", { start: i, end: after.end, strength: 1 });
        break;
      }
      for (let s = Math.max(0, i - 3); s < i; s++) {
        const before = readNumberAt(keys, s);
        if (before && (before.end === i || (before.end < i && keys.slice(before.end, i).every((k) => LINKS.has(k))))) {
          ayah = before.value;
          put("ayah", { start: s, end: i + 1, strength: 1 });
          break;
        }
      }
    }
  }

  // A qada: a prayer, or a fast.
  const fast = FAST.find(tokens)[0] ?? null;
  const qada = prayers[0] ?? (fast ? "fast" : null);
  if (prayerFinds[0]) put("qada", prayerFinds[0]);
  else if (fast) put("qada", fast);

  // Whose reminder, when no rule has the word ("অফিসের রিমাইন্ডার", "গাড়ির অ্যালার্ম", "the duha reminder"): not its own.
  for (const f of REMINDER.find(tokens)) {
    const j = f.start - 1;
    const t = tokens[j];
    if (!t || /^\d/.test(t.key) || ruleWords.has(t.key) || t.stems.some((x) => x.stem.length >= 3 && ruleWords.has(x.stem))) continue;
    if (![...spans.values()].flat().some((h) => j >= h.start && j < h.end)) put("owner", { start: j, end: j + 1, strength: 1 });
  }

  // A number no other thing took ("কাযা ১০০ লেখো", "দুইটা কাযা").
  const taken = [...spans.values()].flat();
  const num = numbersIn(keys).find((n) => !taken.some((t) => n.start < t.end && t.start < n.end)) ?? null;
  if (num) put("num", { start: num.start, end: num.end, strength: 1 });

  const slots: Slots = {
    prayer: prayers[0] ?? null,
    prayers,
    surah,
    ayah,
    para: para?.value ?? null,
    days: days?.value ?? null,
    today: days?.today ?? false,
    deed: deed?.value ?? null,
    occasion: occasion?.value ?? null,
    num: num?.value ?? null,
    reciter: reciter?.value ?? null,
    qada,
    all: all.length > 0,
  };
  return { slots, spans };
}

/** A known word's match strength at each heard word. */
function strengths(r: Reading, known: string): Float64Array {
  let m = r.memo.get(known);
  if (!m) {
    m = new Float64Array(r.tokens.length);
    for (let i = 0; i < r.tokens.length; i++) {
      const t = r.tokens[i];
      if (r.noise[i] || Math.abs(t.key.length - known.length) > 8) continue;
      const strength = wordMatch(t.key, t.stems, known);
      // a word of the app's own heard as said is that word, not another a letter off ("নাইট" is not "লাইট")
      m[i] = strength < INFLECTED && r.known[i] ? 0 : strength;
    }
    r.memo.set(known, m);
  }
  return m;
}

/** Where a phrase is heard: its words in a row, up to two fillers between them. */
function phraseHits(r: Reading, phrase: readonly string[]): Hit[] {
  const out: Hit[] = [];
  const first = strengths(r, phrase[0]);
  const n = r.tokens.length;
  for (let i = 0; i < n; i++) {
    if (!first[i]) continue;
    let strength = first[i];
    let j = i + 1;
    let ok = true;
    for (let p = 1; p < phrase.length && ok; p++) {
      const s = strengths(r, phrase[p]);
      let skipped = 0;
      while (j < n && r.filler[j] && !s[j] && skipped < 2) {
        j++;
        skipped++;
      }
      if (j >= n || !s[j]) ok = false;
      else {
        strength = Math.min(strength, s[j]);
        j++;
      }
    }
    if (ok) out.push({ start: i, end: j, strength });
  }
  return out;
}

function groupHits(r: Reading, g: Group): Hit[] {
  const out: Hit[] = [];
  for (const alt of g) {
    if ("slot" in alt) out.push(...(r.spans.get(alt.slot) ?? []));
    else out.push(...phraseHits(r, alt.words));
  }
  return out.sort((a, b) => b.strength - a.strength || b.end - b.start - (a.end - a.start) || a.start - b.start);
}

/** How surely each word heard was taken by a rule (0: not taken). */
type Claims = Float64Array;
const free = (claimed: Claims, h: Hit) => {
  for (let i = h.start; i < h.end; i++) if (claimed[i]) return false;
  return true;
};
const claim = (claimed: Claims, h: Hit) => claimed.fill(h.strength, h.start, h.end);
/** Words the rule surely took as its own (heard as said, not a letter off). */
const own = (claimed: Claims, h: Hit) => {
  for (let i = h.start; i < h.end; i++) if (claimed[i] < INFLECTED) return false;
  return true;
};

/** How well a version heard fits a rule, and whether a "don't" was said that is not one of the rule's own words. */
type Fit = { score: number; negated: boolean };

/**
 * How well a version heard fits a rule, 0…1: the rule's weight × how well its words were heard (a letter off
 * counts less) × how much of what was heard the rule explains (words left over count against it). Null when
 * it doesn't fit.
 */
function fit(r: Reading, c: Compiled, ctx: UnderstandContext, asked: boolean): Fit | null {
  const rule = c.rule;
  if (rule.page && rule.page !== ctx.page) return null;
  if (rule.past && asked) return null;
  const claimed: Claims = new Float64Array(r.tokens.length);
  const found: Hit[][] = [];
  let sum = 0;
  for (const g of c.need) {
    const hits = groupHits(r, g);
    const best = hits.find((h) => free(claimed, h));
    if (!best) return null;
    claim(claimed, best);
    sum += best.strength;
    found.push(hits);
  }
  // the same thing said twice ("সময় কখন") counts for it too
  for (const hits of found) for (const h of hits) if (free(claimed, h)) claim(claimed, h);
  let mayHeard = false;
  for (const g of c.may) {
    for (const h of groupHits(r, g)) {
      if (!free(claimed, h)) continue;
      claim(claimed, h);
      mayHeard = true;
    }
  }
  if (rule.bare && ctx.page === "search" && !mayHeard) return null;
  // a word that rules it out, unless it is one of the rule's own ("জুমা কখন": জুমা names a deed too)
  for (const g of c.not) if (groupHits(r, g).some((h) => h.strength >= INFLECTED && h.end > r.lead && !own(claimed, h))) return null;
  // how much of what was heard the rule explains, a word heard a letter off counting for less
  let total = 0;
  let explained = 0;
  for (let i = 0; i < r.tokens.length; i++) {
    total += r.weight[i];
    explained += r.weight[i] * claimed[i];
  }
  const coverage = total > 0 ? explained / total : 1;
  const negated = r.negations.some((h) => !own(claimed, h));
  return { score: (rule.weight ?? 1) * (sum / c.need.length) * (0.5 + 0.5 * coverage), negated };
}

function made(c: Compiled, s: Slots, ctx: UnderstandContext): Intent[] {
  const to = c.rule.to;
  const out = typeof to === "string" ? bareIntent(to) : typeof to === "function" ? to(s, ctx) : to;
  return out === null ? [] : Array.isArray(out) ? out : [out];
}

/* ───────────────────────────── weighing the requests ───────────────────────────── */

type Candidate = {
  intent: Intent;
  key: string;
  /** The best fit, weighted by the version's trust. */
  score: number;
  /** The version it came from, and whether the best version said it too. */
  rank: number;
  fromBest: number;
  /** Set when the rule offered it with others as close ("কাফ": আল-কাহফ or ক্বাফ), with its place among them. */
  tie: string | null;
  order: number;
  /** How many versions said it. */
  support: Set<number>;
  /** One of the first versions said "don't" with it ("রিমাইন্ডার বন্ধ করো না"): then it is only asked about. */
  doubted: boolean;
};

/** A Bengali verb said with its "not" joined on ("পড়িনি", "করিনি", "খাইনি", "হয়নি", "পড়িনাই"). */
const FUSED_NOT = /(?:\u09BF\u09A8\u09BF|\u0987\u09A8\u09BF|\u09AF\u09BC\u09A8\u09BF|\u09BF\u09A8\u09BE\u0987|\u0987\u09A8\u09BE\u0987)$/;

function weigh(readings: readonly Reading[], ctx: UnderstandContext): Candidate[] {
  const byKey = new Map<string, Candidate>();
  const asked = readings[0].question;
  // the best version a change was said in with a "don't"
  const negatedIn = new Map<string, number>();
  for (const r of readings) {
    for (const c of rules()) {
      const f = fit(r, c, ctx, asked || r.question);
      if (f === null || f.score < WEAK * 0.8) continue;
      const s = f.score;
      // "রিমাইন্ডার বন্ধ করো না", "don't make the text bigger": not asked for, so not offered either
      const all = made(c, r.slots, ctx);
      const dont = (i: Intent) => f.negated && (isChange(i) || i.id === "never");
      for (const i of all.filter(dont)) {
        const key = JSON.stringify(i);
        negatedIn.set(key, Math.min(negatedIn.get(key) ?? r.rank, r.rank));
      }
      const intents = all.filter((i) => !dont(i));
      const score = s * r.trust;
      intents.forEach((intent, order) => {
        const key = JSON.stringify(intent);
        const tie = intents.length > 1 ? `${c.index}:${r.rank}` : null;
        const had = byKey.get(key);
        if (!had) {
          byKey.set(key, { intent, key, score, rank: r.rank, fromBest: r.rank === 0 ? s : 0, tie, order, support: new Set([r.rank]), doubted: false });
          return;
        }
        had.support.add(r.rank);
        if (r.rank === 0) had.fromBest = Math.max(had.fromBest, s);
        if (score > had.score) Object.assign(had, { intent, score, rank: r.rank, tie, order });
      });
    }
  }
  // said by more than one version: a little surer; with a "don't" in the best version, not at all, and in the next
  // two, only asked about (a short "না" is easily lost or added)
  // the next two versions saying the same with a "not" ("আসর পড়েছি" | "আসর পড়িনি", "I prayed Asr" | "I didn't pray
  // Asr"): the rules' own "not" words drop that version before it is weighed, so it is caught here
  const best = readings[0];
  const saysNot = (r: Reading) => r.negations.length > 0 || r.words.some((w, i) => i >= r.lead && FUSED_NOT.test(w.norm));
  const sameTalk = (r: Reading) => r.tokens.some((t, i) => !r.filler[i] && !LIGHT.has(t.key) && best.tokens.some((b, j) => !best.filler[j] && b.key === t.key));
  const deniedBelow = !saysNot(best) && readings.slice(1, 3).some((r) => saysNot(r) && sameTalk(r));
  const out: Candidate[] = [];
  for (const c of byKey.values()) {
    const dont = negatedIn.get(c.key);
    if (dont === 0) continue;
    out.push({ ...c, score: c.score + Math.min(0.04, 0.02 * (c.support.size - 1)), doubted: (dont !== undefined && dont <= 2) || (deniedBelow && isChange(c.intent)) });
  }
  return out.sort((a, b) => b.score - a.score || a.rank - b.rank);
}

const isChange = (intent: Intent) => {
  const cls = INTENT_CLASS[intent.id];
  return cls === "now" || cls === "ask";
};

/** What was meant from the requests weighed: one, a choice, or nothing. */
function decide(cands: readonly Candidate[], readings: readonly Reading[]): Understood | null {
  const usable = cands.filter((c) => c.score >= WEAK);
  const top = usable[0];
  if (!top) return null;
  const heard = readings[top.rank]?.text ?? readings[0].text;
  const change = isChange(top.intent);
  const margin = change || usable.some((c) => c !== top && isChange(c.intent) && c.score >= top.score - MARGIN) ? MARGIN : MARGIN_SAFE;
  const rivals = usable.filter((c) => c !== top && c.score >= top.score - margin && (top.tie === null || c.tie !== top.tie));
  // a change is made only when the best version clearly asks for it, never from a question ("রিমাইন্ডার কি বন্ধ?")
  const sure = !change || (top.fromBest >= SURE && !readings[0].question && !readings[0].hedged);
  const clear = top.tie === null && rivals.length === 0 && top.score >= (change ? SURE : CLEAR) && sure && !top.doubted;
  if (clear) return { kind: "intent", intent: top.intent, heard };
  // what the app never does by voice is answered when clearly asked, not offered as a guess
  const offered = usable.filter((c) => c.intent.id !== "never");
  const first = offered[0];
  if (!first) return null;
  return { kind: "choose", options: choices(offered, first), heard: readings[first.rank]?.text ?? heard };
}

/** Up to three requests to pick from, best first; close surahs in their own order. */
function choices(usable: readonly Candidate[], top: Candidate): Intent[] {
  const out: Candidate[] = top.tie ? usable.filter((c) => c.tie === top.tie).sort((a, b) => a.order - b.order) : [top];
  for (const c of usable) {
    if (out.length >= 3) break;
    if (!out.includes(c) && c.score >= Math.max(WEAK, top.score - 0.25)) out.push(c);
  }
  return out.slice(0, 3).map((c) => c.intent);
}

/* ───────────────────────────── the special cases ───────────────────────────── */

/**
 * হ্যাঁ or না to the question waiting, from the best version that says either. A না anywhere among the first
 * three versions wins over a হ্যাঁ: a change is made only on a clear yes.
 */
function yesNo(readings: readonly Reading[]): "yes" | "no" | null {
  const said = readings.slice(0, 3).map((r) => answerOf(r));
  // only the best version says yes; the next two can only make it a no
  const first = said[0] ?? (said.includes("no") ? "no" : null);
  return first === "yes" && said.includes("no") ? "no" : first;
}

/** "হ্যাঁ", "হ্যাঁ বন্ধ রাখুন", "জি করুন", "না থাক", "দরকার নেই", "no thanks": a short answer, or null. */
function answerOf(r: Reading): "yes" | "no" | null {
  const content = r.tokens.map((_, i) => i).filter((i) => !r.filler[i] || YES.find([r.tokens[i]]).length || NO.find([r.tokens[i]]).length || DIRECTED.find([r.tokens[i]]).length);
  if (!content.length || content.length > 5) return null;
  const no = NO.find(r.tokens);
  if (no.length && (no.some((f) => f.start === content[0]) || content.length <= 3)) return "no";
  if (no.length) return null;
  const covered = new Set<number>();
  for (const f of YES.find(r.tokens)) for (let i = f.start; i < f.end; i++) covered.add(i);
  if (AFFIRMS.find(r.tokens).some((f) => f.start === content[0])) for (const f of DIRECTED.find(r.tokens)) for (let i = f.start; i < f.end; i++) covered.add(i);
  // "আচ্ছা আসর কখন", "ok wait", "হ্যাঁ পাঁচ দিন": more than a yes was said, so it is no yes
  return covered.size && content.every((i) => covered.has(i)) ? "yes" : null;
}

/** "বাতিল", "থাক", "cancel": said alone. */
function isCancel(r: Reading): boolean {
  const found = CANCEL.find(r.tokens);
  if (!found.length) return false;
  const covered = new Set<number>();
  for (const f of found) for (let i = f.start; i < f.end; i++) covered.add(i);
  return r.tokens.every((_, i) => covered.has(i) || r.filler[i]);
}

/** A hadith by its book and number ("বুখারী ১", "মুসলিম ইফা ১২২৫", "Bukhari Adhunik 695"): its query, checked. */
function hadithNumber(r: Reading): string | null {
  const books = BOOKS.find(r.tokens);
  if (books.length !== 1) return null;
  const book = books[0];
  const edition = EDITIONS.find(r.tokens, undefined, (i) => i >= book.start && i < book.end)[0] ?? null;
  const used = (i: number) => (i >= book.start && i < book.end) || (edition !== null && i >= edition.start && i < edition.end);
  const keys = r.tokens.map((t) => t.key);
  const num = numbersIn(keys).find((n) => n.value >= 1 && n.value <= 99999 && ![...Array(n.end - n.start).keys()].some((k) => used(n.start + k)));
  if (!num) return null;
  // nothing else said but the words that go with a hadith's number
  const around = new Set<number>();
  for (const f of HADITH_AROUND.find(r.tokens)) for (let i = f.start; i < f.end; i++) around.add(i);
  for (let i = 0; i < keys.length; i++) if (!used(i) && !(i >= num.start && i < num.end) && !around.has(i) && !r.filler[i]) return null;
  const raw = (f: Found<unknown>) => r.words.slice(f.start, f.end).map((w) => w.raw).join(" ");
  // the book as said, less "শরীফ", "সহীহ" and the genitive ("সহীহ মুসলিমের" → "মুসলিম")
  const bookWords = r.words.slice(book.start, book.end).filter((_, k) => !around.has(book.start + k)).map((w) => plainBookWord(w.raw));
  const bookSaid = bookWords.join(" ") || raw(book);
  const bengali = /[\u0980-\u09FF]/.test(bookSaid);
  const digits = bengali ? bn(num.value) : String(num.value);
  const valid = (q: string) => (edition ? parseBookQuery(q) !== null : parseJump(q) !== null);
  const said = [bookSaid, edition ? raw(edition) : "", digits].filter(Boolean).join(" ");
  if (valid(said)) return said;
  const c = COLLECTIONS.find((x) => x.slug === book.value);
  const name = bengali ? c?.short : c?.slug;
  const ed = edition ? (bengali ? { ap: "আধুনিক", if: "ইফা" } : { ap: "adhunik", if: "ifa" })[edition.value] : "";
  const plain = [name ?? "", ed, digits].filter(Boolean).join(" ");
  return name && valid(plain) ? plain : null;
}

const BOOK_KEYS = new Set(BOOKS.words());
/** "বুখারীর" → "বুখারী", "মুসলিমের" → "মুসলিম", "Bukhari's" → "Bukhari" (a book's name only). */
function plainBookWord(raw: string): string {
  const w = raw.replace(/['\u2019]s$/i, "");
  for (const cut of [2, 1]) {
    if (w.length <= cut + 2 || !w.endsWith("\u09B0")) continue;
    const stem = w.slice(0, -cut);
    if (foldPhrase(stem).every((k) => BOOK_KEYS.has(k))) return stem;
  }
  return w;
}

/** The words to look up: as said, the asking and command words left out, "কদরের হাদিস" as "কদর". */
function searchWords(r: Reading, drop: ReadonlySet<number>, headAt: ReadonlySet<number>): string {
  const out: string[] = [];
  r.words.forEach((w, i) => {
    if (drop.has(i) || r.filler[i]) return;
    const before = headAt.has(i + 1);
    out.push(before ? withoutGenitive(w) : w.raw);
  });
  return out.join(" ").trim();
}

/** "তাহাজ্জুদের" → "তাহাজ্জুদ", "রোজার" → "রোজা" (a known word only: "কাউসার" keeps its র). */
function withoutGenitive(w: Word): string {
  const raw = w.raw;
  if (/(?:ে|এ)র$/.test(raw) && raw.length > 3) return raw.slice(0, -2);
  if (/র$/.test(raw) && raw.length > 2) {
    const stem = raw.slice(0, -1);
    if (variantIndex.has(foldBn(stem.normalize("NFC")).toLowerCase())) return stem;
  }
  return raw;
}

/**
 * "[বিষয়] খোঁজো", "search for [it]", "[বিষয়] নিয়ে হাদিস", "[বিষয়]-এর ফজিলত", "hadith about [it]": the words to
 * look up, and whether a search word asked for it (then the words may name a page or a surah instead).
 */
function searchAsked(r: Reading): { query: string; verb: boolean } | null {
  const verbs = SEARCH_VERBS.find(r.tokens);
  const about = verbs.length ? null : aboutSomething(r);
  if (!verbs.length && !about) return null;
  const heads = HEADS.find(r.tokens).filter((h) => !VIRTUE.find(r.tokens.slice(h.start, h.end)).length);
  const connectors = CONNECTORS.find(r.tokens);
  const drop = new Set<number>();
  const headAt = new Set<number>();
  for (const f of [...verbs, ...connectors, ...SEARCH_STOP.find(r.tokens)]) for (let i = f.start; i < f.end; i++) drop.add(i);
  for (const f of [...heads, ...connectors]) headAt.add(f.start);
  const withHeads = searchWords(r, drop, new Set());
  for (const f of heads) for (let i = f.start; i < f.end; i++) drop.add(i);
  const query = searchWords(r, drop, headAt) || withHeads;
  return query ? { query, verb: verbs.length > 0 } : null;
}

/** Words that point at what is open or at a day, not at a subject ("এই আয়াতের অর্থ", "আজকের হাদিস"). */
const NOT_TOPIC = keySet("নম্বর|নাম্বার|নং|এই|এটা|এটার|এটি|ওই|সেই|আজকের|আজ|কালকের|প্রতিদিনের|দৈনিক|আমার|পরের|আগের|শেষ|প্রথম|this|that|current|today|today's|todays|daily|my|next|previous|last|first|the|a");

/**
 * A subject and what is wanted about it: "ধৈর্য নিয়ে হাদিস", "ধৈর্যের হাদিস", "কদরের ফজিলত" (subject first, in
 * Bengali), "hadith about patience", "virtues of Friday" (subject last, in English). Not "সূরা বাকারার আয়াত ২৫৫"
 * or "এই আয়াতের অর্থ".
 */
function aboutSomething(r: Reading): boolean {
  const n = r.tokens.length;
  const connectors = CONNECTORS.find(r.tokens);
  const topic = (i: number) => i >= 0 && i < n && !r.filler[i] && !NOT_TOPIC.has(r.tokens[i].key);
  const surahAt = (i: number) => r.slots.surah !== null && i >= r.slots.surah.start && i < r.slots.surah.end;
  for (const h of HEADS.find(r.tokens)) {
    const virtue = VIRTUE.find(r.tokens.slice(h.start, h.end)).length > 0;
    // "আয়াত ২৫৫", "২০ নম্বর আয়াত", "বাকারার আয়াত": a place in the Quran, not a subject
    const ayahAt = (r.spans.get("ayah") ?? []).some((a) => a.start <= h.start && h.start < a.end);
    if (!virtue && (ayahAt || readNumberAt(r.tokens.map((t) => t.key), h.end) || surahAt(h.start - 1))) continue;
    const before = connectors.find((c) => c.end === h.start);
    if (before && topic(before.start - 1)) return true;
    const prev = r.words[h.start - 1];
    if (prev && topic(h.start - 1) && /[\u0980-\u09FF]/.test(prev.raw) && /র$/.test(prev.raw)) return true;
    const after = connectors.find((c) => c.start === h.end);
    let k = after ? after.end : -1;
    while (k >= 0 && k < n && (r.filler[k] || r.tokens[k].key === "the")) k++;
    if (after && topic(k)) return true;
  }
  return false;
}

/**
 * Words said in passing ("সব ঠিক আছে", "ভালো আছি", "thanks", "good morning") or that only point at something
 * ("পরেরটা", "this one", "next"): no subject to look up.
 */
const SMALL_TALK = keySet(
  "ঠিক|আছে|সব|সবকিছু|কিছু|ভালো|ভাল|আছি|ধন্যবাদ|শুকরিয়া|জাযাকাল্লাহ|জাজাকাল্লাহ|খায়ের|খাইর|হ্যাঁ|হ্যা|না|জি|জ্বি|আচ্ছা|বুঝেছি|বুঝলাম|thanks|thank|lot|fine|good|great|nice|cool|oh|ah|wow|yes|no|right|alright|sure|okay|ok|morning|evening|night|afternoon|bye|goodbye|lol" +
    "|পরেরটা|আগেরটা|এটা|ওটা|সেটা|next|previous|one|this|that|it",
);
/**
 * How a Bengali sentence ends when it tells what one did, does or will do ("যাচ্ছি", "খেয়েছি", "গেলাম",
 * "যাবো", "পারি না"): the verb comes last, so a subject to look up does not end so ("ইসলাম" is no verb).
 */
const TOLD = /(?:\u099B\u09BF|\u099B\u09BF\u09B2\u09BE\u09AE|\u09A4\u09BE\u09AE|\u099B\u09C7|\u099B\u09BF\u09B2|\u099B\u09BF\u09B2\u09CB|\u099B\u09C7\u09A8|\u09B2\u09C7\u09A8|\u09AC\u09C7\u09A8|\u09AC\u09CB|[^\u09BE]\u09B2\u09BE\u09AE)$/;
const NOT_WORDS = keySet("না|নি|নাই|নেই");
/** Who a sentence is about, said first ("আমি বাজারে যাব", "I had lunch", "it's hot today"): a sentence, not a subject. */
const SUBJECTS = new Set(["আমি", "আমরা", "তুমি", "আপনি", "সে", "তিনি", "তারা", "ওরা", "i", "im", "ill", "ive", "id", "we", "it", "its", "he", "she", "they", "theyre", "you", "youre", "my", "our", "let", "lets"]);
function tells(r: Reading): boolean {
  const first = r.words.find((_, i) => !r.noise[i]);
  if (first && SUBJECTS.has(first.norm)) return true;
  const last = r.words.filter((_, i) => !r.filler[i]).at(-1);
  if (!last || !/[\u0980-\u09FF]/.test(last.raw)) return false;
  return NOT_WORDS.has(last.key) || (TOLD.test(last.raw) && last.norm !== "ইসলাম");
}

const PLACES = keySet("আয়াত|আয়াতটা|আয়াতটি|পৃষ্ঠা|পৃষ্ঠাটা|পাতা|পাতাটা|পেজ|লাইন|আবার|verse|verses|ayah|ayat|page|line|again|repeat");
/** Words that fit no request: looked up when they are a few and give no command or question. */
function lookUp(r: Reading, ctx: UnderstandContext): string | null {
  const drop = new Set<number>();
  for (const f of SEARCH_STOP.find(r.tokens)) for (let i = f.start; i < f.end; i++) drop.add(i);
  const query = searchWords(r, drop, new Set());
  if (!query || answerOf(r) !== null) return null;
  if (ctx.page === "search") return query;
  const content = r.tokens.filter((t, i) => !r.filler[i] && !LIGHT.has(t.key)).length;
  // "চা বানাও": a request of something else, not words to look up ("-ও" is how a request ends)
  const asks = COMMAND.find(r.tokens).length > 0 || r.words.some((w) => /(?:\u09BE\u0993|\u09BF\u0993|\u09BF\u09AF\u09BC\u09CB)$/.test(w.raw));
  if (content < 1 || content > 4 || r.question || asks) return null;
  // "পরের আয়াত", "আগের পৃষ্ঠা", "next verse", "আবার বলো": a place or a pointer, no subject to look up
  if (r.tokens.every((t, i) => r.filler[i] || LIGHT.has(t.key) || drop.has(i) || NOT_TOPIC.has(t.key) || PLACES.has(t.key))) return null;
  // "সব ঠিক আছে", "বাজারে যাচ্ছি": said in passing, or telling what one does
  if (r.tokens.every((t, i) => r.filler[i] || SMALL_TALK.has(t.key)) || tells(r)) return null;
  return query;
}

/* ───────────────────────────── understand ───────────────────────────── */

/** What was meant by what was heard (up to five versions, best first). */
export function understand(heard: HeardAlt[], ctx: UnderstandContext): Understood {
  const seen = new Set<string>();
  const alts = heard.filter((h) => {
    const k = heardWords(h?.text ?? "").words.map((w) => w.key).join(" ");
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const readings = alts.slice(0, MAX_VERSIONS).map((a, i) => read(a, i));
  const best = readings[0];
  if (!best) return { kind: "none", heard: heard[0]?.text?.trim() ?? "" };
  const intent = (i: Intent): Understood => ({ kind: "intent", intent: i, heard: best.text });

  if (ctx.pending) {
    const answer = yesNo(readings);
    if (answer) return intent({ id: answer });
  }
  if (isCancel(best)) return intent({ id: "cancel" });

  const book = hadithNumber(best);
  if (book) return intent({ id: "hadith.number", query: book });

  const topic = rulingQuestion(best.words, best.asked);
  if (topic !== null) return { kind: "religious", topic, heard: best.text };

  const search = searchAsked(best);
  if (search) {
    // "সূরা কাহফ খুঁজে দাও", "find the qibla": what to look up names a page or surah; open that instead
    if (search.verb) {
      const asked = [read({ text: search.query, confidence: null }, 0)];
      const inner = decide(weigh(asked, { ...ctx, page: "home" }), asked);
      if (inner?.kind === "intent" && !isChange(inner.intent) && inner.intent.id !== "never") return intent(inner.intent);
    }
    return intent({ id: "search", query: search.query });
  }

  const decided = decide(weigh(readings, ctx), readings);
  if (decided?.kind === "intent") return decided;
  if (ctx.page === "search" || !decided) {
    const query = lookUp(best, ctx);
    if (query) return { kind: "search", query, heard: best.text };
  }
  return decided ?? { kind: "none", heard: best.text };
}
