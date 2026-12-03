/**
 * Questions about the religion's rulings, heard by voice ("রোজা রেখে ইনজেকশন দেওয়া কি জায়েজ", "নামাজে ভুল হলে কী
 * করব", "is music haram"). The app never answers these itself: understand.ts hands them on as kind "religious"
 * with their subject words ("রোজা ইনজেকশন"), and the answer shows the app's verified ayahs and hadith on them and
 * the advice to ask a scholar.
 *
 * Only a question counts, and only one about the religion: "আসর কখন", "রমজান আর কত দিন বাকি", "নিষিদ্ধ সময়
 * কখন" and "রিমাইন্ডার কেন আসছে না" are the app's own questions, not these.
 */
import { foldWord, type Word } from "./normalize";
import { Lexicon, tokensOf, type Found, type Token } from "./slots";

/** Words that ask for a ruling wherever they stand. */
const STRONG = new Lexicon<true>([
  [
    true,
    [
      "জায়েজ|জায়েয|জাইজ|জায়েজ আছে|নাজায়েজ|নাজায়েয|বৈধ|অবৈধ|মাকরুহ|মাকরূহ|ওয়াজিব|ওয়াজেব|বিদআত|বেদাত|বেদআত",
      "মাসআলা|মাসালা|মাসায়েল|মাসয়ালা|মাসলা|ফতোয়া|ফতওয়া|ফতুয়া|হুকুম|শরয়ী বিধান|ইসলামী বিধান|শরীয়তের বিধান|কাফফারা|কাফ্ফারা",
      "কত রাকাত|কয় রাকাত|কত রাকআত|কয় রাকআত|কত রাকাআত|কয় রাকাআত|কত রাকাতের|কয় রাকাতের",
      "কিভাবে পড়তে হয়|কীভাবে পড়তে হয়|কিভাবে পড়ব|কীভাবে পড়ব|কিভাবে আদায় করতে হয়|কীভাবে আদায় করতে হয়|কিভাবে আদায় করব",
      "পড়ার নিয়ম|আদায়ের নিয়ম|রাখার নিয়ম|নিয়ত",
      "গুনাহ হবে|গুনাহ হয়|গুনা হবে|গুনাহ হবে কি|পাপ হবে|পাপ হয়|শিরক হবে|শিরক হয়",
      "ভেঙে যাবে|ভেঙ্গে যাবে|ভেঙে যায়|ভেঙ্গে যায়|ভাঙবে|ভাঙ্গবে|ভেঙে যাবে কি|ভাঙার কারণ|ভাঙ্গার কারণ|ভঙ্গের কারণ|নষ্ট হবে|নষ্ট হয়|নষ্ট হয়ে যাবে",
      "is it allowed|am i allowed|are we allowed|is it permissible|permissible|impermissible|is it permitted|ruling on|the ruling|ruling|fatwa|makruh|wajib|bidah",
      "allowed in islam|permitted in islam|halal in islam|haram in islam|halal or haram|haram or halal",
      "is it a sin|a sin to|sinful|how to pray|how do i pray|how should i pray|how many rakat|how many rakah|how many rakats|how many rakaat|how many rakahs",
      "invalidate|invalidates|nullify|nullifies",
    ].join("|"),
  ],
], { strict: true });

/** Words that ask for a ruling and are its subject too ("কসর নামাজ কখন পড়তে হয়", "সিজদা সাহু কখন দিতে হয়"): kept in it. */
const TOPICAL = new Lexicon<true>([[true, "সাহু সিজদা|সিজদা সাহু|সেজদা সাহু|সাহু সেজদা|সিজদায়ে সাহু|কসর|কছর"]], { strict: true });

/** "does brushing teeth break the fast" asks a ruling; "when do I break my fast" asks the iftar time. */
const BREAKS = new Lexicon<true>([[true, "break the fast|break my fast|breaks the fast|break a fast|break wudu|breaks wudu|break my wudu|break the wudu"]], { strict: true });
/** "বমি হলে রোজা ভাঙে কি" asks a ruling (with a subject of the religion, and never "কখন"). */
const BREAKS_BN = new Lexicon<true>([[true, "ভাঙে|ভাঙ্গে|ভাঙে কি|ভাঙ্গে কি|ভেঙে দেয়|ভেঙ্গে দেয়|ভাঙে কিনা|ভাঙ্গে কিনা"]], { strict: true });
const TIME_ASKED_BN = new Lexicon<true>([[true, "কখন|কয়টায়|কটায়|কয়টা|কটা|কয়টা পর্যন্ত|কটা পর্যন্ত|কবে|কতক্ষণ|when|what time"]], { strict: true });
const TIME_ASKED = new Lexicon<true>([[true, "when|what time|time|how long|until|till"]], { strict: true });

/** Words that ask for a ruling only as a question ("গান শোনা কি হারাম", "is music haram", "is smoking allowed"). */
const ASKED = new Lexicon<true>([[true, "হারাম|হালাল|ফরজ|ফরয|সুন্নত|সুন্নাত|নফল|মুস্তাহাব|মুবাহ|haram|halal|fard|farz|sunnah|sunnat|mustahab|allowed|permitted"]], { strict: true });
/**
 * What a deed earns, asked right next to a question word ("নামাজ না পড়লে কী গুনাহ", "সুদ খাওয়ার শাস্তি কী", "what is
 * the punishment for…"); not "গুনাহ মাফের দোয়া" or "is there a dua for sins", which ask for a dua.
 */
const EARNS = new Lexicon<true>([[true, "গুনাহ|গুনা|পাপ|শাস্তি|আযাব|আজাব|সওয়াব|ছওয়াব|sin|sins|punishment|reward"]], { strict: true });
const KINDS = new Set("নফল|সুন্নত|সুন্নাত|ফরজ|ফরয|মুস্তাহাব|sunnah|sunnat|fard|farz|mustahab".split("|").map(foldWord));
const FASTS = new Set("রোজা|রোযা|রোজার|রোজাগুলো|fast|fasts|fasting".split("|").map(foldWord));
/** The question words such a word is asked with, next to it ("কি হারাম", "হারাম কিনা"). */
const YES_NO = new Lexicon<true>([[true, "কি|কী|কিনা|কি না|নাকি|না কি|কয়টি|কয়টা|কতটি|কি কি|কী কী|or|is|are|does"]], { strict: true });

/** Words that ask for a ruling only about the religion's practice ("কেন", "করা যাবে কি", "can i", "should i"). */
const WEAK = new Lexicon<true>([
  [
    true,
    [
      "কেন|কেনো|উচিত|উচিৎ|করা যাবে|করা যায়|করা যাবে কি|যাবে কি|যায় কি|যাবে কিনা|যায় কিনা|চলবে কি|চলবে কিনা|চলে কি|হবে কি|হবে কিনা|হয় কি|হয় কিনা",
      "কী করব|কি করব|কী করবো|কি করবো|কী করতে হবে|কি করতে হবে|কী করতে হয়|কি করতে হয়|কী করা লাগে|কি করা লাগে|কী করা উচিত|কি করা উচিত|করতে হবে কি|করতে হবে কিনা|লাগবে কি|লাগবে কিনা",
      "পারব কি|পারবো কি|পারবে কি|পারি কি|পারি কিনা|পারব কিনা|কিভাবে|কীভাবে|কেমনে|কেমন করে|নিয়ম কী|নিয়ম কি|নিয়মটা কী|করার নিয়ম|নিয়ম|পড়তে পারবে|পড়তে পারবেন|যেতে পারবে|যেতে পারবেন|কী হয়|কি হয়|কী হবে|কি হবে|কি ঠিক|কী ঠিক",
      "পড়া যায়|পড়া যাবে|পড়া যায় কি|পড়া যাবে কি|পড়া যাবে কিনা|পড়া যায় কিনা|রাখা যায়|রাখা যাবে|দেওয়া যায়|দেওয়া যাবে|খাওয়া যায়|খাওয়া যাবে|নেওয়া যাবে|নেয়া যাবে|নেওয়া যায়|নেয়া যায়|যাওয়া যাবে|যাওয়া যায়|দেয়া যাবে|দেয়া যায়",
      "কাকে|কাদের|কাদেরকে|কত দিতে হবে|কত দিতে হয়|কত টাকা দিতে হবে|কত টাকা দিতে হয়|কতটুকু দিতে হবে|কখন দিতে হবে|কার উপর|কার ওপর|কাদের উপর",
      "why|should i|should we|should one|can i|can we|can one|may i|is it okay|is it ok|is it fine|do i have to|do we have to|must i|must we|what should i do|how do i|how to|how should|is it valid|still valid|can women|can a woman|can men|can a man|can children|can a child|can he|can she|can they|is it due|is due|due on",
    ].join("|"),
  ],
], { strict: true });

/** The religion's practice: a weak question is about the religion only with one of these. */
const SUBJECT = new Lexicon<true>([
  [
    true,
    [
      "নামাজ|নামায|সালাত|ওয়াক্ত|ফজর|যোহর|জোহর|যুহর|আসর|মাগরিব|মাগরেব|এশা|ইশা|রোজা|রোযা|সিয়াম|ওযু|অজু|ওজু|উযু|অযু|গোসল|তায়াম্মুম|হায়েজ|হায়েয|মাসিক|নেফাস|পবিত্রতা|নাপাক|পাক",
      "যাকাত|জাকাত|হজ|হজ্জ|ওমরা|উমরা|কুরবানি|কোরবানি|কুরবানী|আকিকা|তালাক|বিয়ে|বিবাহ|নিকাহ|মোহর|দেনমোহর|সুদ|হালাল|হারাম",
      "ইমাম|জামাত|জামাআত|কাযা|কাজা|কসর|সিজদা|সেজদা|সাহু|রুকু|কিরাত|কেরাত|আযান|আজান|ইকামত|তারাবি|তারাবীহ|তারাবিহ|বিতর|বেতের|ঈদ|জুমা|জুম্মা",
      "ফিতরা|ফেতরা|সদকা|কবর|জানাজা|জানাযা|দাফন|কাফন|পর্দা|হিজাব|নিকাব|দাড়ি|গান|বাজনা|মিউজিক|ছবি|তাবিজ|মাজার|শিরক|বিদআত|তাওবা|ইস্তিখারা",
      "ইতিকাফ|শবে বরাত|শবে কদর|মিলাদ|ইফতার|সাহরি|সেহরি|কুরআন|কোরআন|তিলাওয়াত|মসজিদ|নফল|সুন্নত|ফরজ|তাহাজ্জুদ|ইশরাক|চাশত|দোয়া|মোনাজাত|মুনাজাত",
      "fajr|dhuhr|zuhr|asr|maghrib|isha|prayer|prayers|pray|praying|salah|salat|namaz|fast|fasting|fasts|roza|wudu|wudhu|ablution|ghusl|tayammum|period|periods|menstruation",
      "zakat|zakah|hajj|umrah|qurbani|sacrifice|aqiqah|divorce|talaq|marriage|nikah|mahr|interest|riba|music|imam|jamaat|congregation|qada|qasr",
      "sajdah|sujood|prostration|ruku|adhan|azan|iqamah|taraweeh|tarawih|witr|eid|fitrah|sadaqah|charity|grave|funeral|janazah|hijab|niqab|beard",
      "quran|mosque|masjid|dua|tahajjud|nafl|sunnah|fard|iftar|suhoor|sehri|shirk|bidah",
    ].join("|"),
  ],
]);

/**
 * When a missed prayer may be made up ("কাযা নামাজ কখন পড়া যায়", "ফজর কাযা হলে কখন পড়ব", "when can I make up
 * qada"): a ruling, though it is asked with "কখন", which otherwise asks the app's own times.
 */
const QADA_WORDS = new Lexicon<true>([[true, "কাযা|কাজা|ক্বাযা|কাযা নামাজ|qada|qaza|kaza|qadha"]], { strict: true });
const MAKE_UP = new Lexicon<true>([
  [
    true,
    "পড়া যায়|পড়া যাবে|পড়ব|পড়বো|পড়তে হবে|পড়তে হয়|পড়ে নিতে হবে|আদায় করব|আদায় করবো|আদায় করতে হবে|আদায় করতে হয়|আদায় করা যায়|আদায় করা যাবে|make up|make it up|pray|perform|offer",
  ],
], { strict: true });

/** Things of the app: a "why" or "how" about these is about the app ("রিমাইন্ডার কেন আসছে না"). */
const APP_WORDS = new Lexicon<true>([
  [
    true,
    "রিমাইন্ডার|নোটিফিকেশন|অ্যাপ|এপ|সেটিংস|সেটিং|এলার্ম|অ্যালার্ম|টিক|বুকমার্ক|উইজেট|ফোন|লেখা|ফন্ট|রং|থিম|ভয়েস|মাইক|সাউন্ড|আওয়াজ|ব্যাকআপ|পাতা|ক্বারী|কারী|কাউন্টার|reminder|reminders|notification|notifications|app|settings|alarm|tick|bookmark|bookmarks|widget|phone|text|font|theme|voice|mic|sound|volume|backup|page|reciter|counter",
  ],
], { strict: true });

/** The app's own questions that use a ruling's words: the forbidden and makruh times (prayer.forbidden). */
const TIMES_OF = new Lexicon<true>([[true, "নিষিদ্ধ সময়|মাকরুহ সময়|মাকরূহ সময়|নিষিদ্ধ ওয়াক্ত|মাকরুহ ওয়াক্ত|forbidden time|forbidden times|makruh time|makruh times|prohibited time|prohibited times"]], { strict: true });

/**
 * Words left out of a question's subject: the asking words, and the verbs and little words around the subject
 * ("রোজা রেখে ইনজেকশন দেওয়া কি জায়েজ" → "রোজা ইনজেকশন").
 */
const NOT_SUBJECT = new Lexicon<true>([
  [
    true,
    [
      "রেখে|রাখা|রাখলে|দেওয়া|দেয়া|দিয়ে|দিলে|দিতে|নেওয়া|নেয়া|নিয়ে|নিলে|করা|করে|করলে|করি|করব|করবো|করতে|হলে|হয়|হবে|হয়ে|যাবে|যায়|গেলে|যাওয়া",
      "পড়া|পড়ে|পড়লে|পড়তে|খাওয়া|খেলে|খেয়ে|থাকলে|থাকা|থাকে|আছে|নেই|শোনা|শুনলে|দেখা|দেখলে|পরা|পরে|পরলে|ধরা|ধরলে|বলা|বললে|আসা|লাগবে|পারব|পারি|পারবে|চলবে|চলে",
      "কি|কী|কিনা|না|নাকি|তো|যদি|আমি|আমার|আমাকে|আমরা|আমাদের|তাহলে|তখন|এটা|এটি|এই|সেই|কোনো|কোন|কেউ|শুধু|কেন|কেনো|কিভাবে|কীভাবে|কেমনে|কেমন|উচিত|উচিৎ|অবস্থায়|সময়|জন্য|সাথে|ছাড়া|দিয়ে|কখন|কবে",
      "is|it|are|am|was|were|be|a|an|the|to|of|in|on|at|for|with|without|while|during|after|before|my|me|i|we|our|you|your|do|does|did|can|could|should|would|will|may|must|have|has|had|what|how|why|when|if|or|and|not|that|this|there|one|still|okay|ok|fine|allowed|permitted|valid|islam|islamic|ইসলাম",
      "eat|eating|drink|drinking|take|taking|use|using|get|getting|make|making|go|going|listen|listening|watch|watching|wear|wearing|touch|touching|keep|keeping|say|saying",
    ].join("|"),
  ],
], { strict: true });

const takeAll = (finds: readonly Found<unknown>[], into: Set<number>) => {
  for (const f of finds) for (let i = f.start; i < f.end; i++) into.add(i);
};

/** The "asked" words heard as a question: next to a question word ("কি হারাম", "হারাম কিনা"), or the whole asked. */
function askedRuling(tokens: readonly Token[], asked: boolean, firstEn: string | null): Found<true>[] {
  const words = ASKED.find(tokens);
  if (!words.length) return [];
  if (firstEn && ["is", "are", "does", "do", "can", "was", "will"].includes(firstEn)) return words;
  const q = YES_NO.find(tokens);
  const nextToQuestion = (w: Found<true>) => q.some((x) => x.end >= w.start - 1 && x.start <= w.end);
  // "পরের নফল রোজা কবে?", "next sunnah fast?": a kind of fast named; a "?" alone asks no ruling of it
  const namesFast = (w: Found<true>) => KINDS.has(tokens[w.start].key) && FASTS.has(tokens[w.end]?.key ?? "");
  if (asked) return words.filter((w) => !namesFast(w) || q.some((x) => x.end >= w.start - 1 && x.start <= w.end + 1));
  return words.filter(nextToQuestion);
}

/**
 * The subject of a question about the religion's rulings, or null when what was heard is no such question.
 * The subject may be empty ("এটা কি জায়েজ").
 */
export function rulingQuestion(words: readonly Word[], asked: boolean): string | null {
  if (!words.length) return null;
  const tokens = tokensOf(words);
  const times = new Set<number>();
  takeAll(TIMES_OF.find(tokens), times);
  const free = (f: Found<true>) => {
    for (let i = f.start; i < f.end; i++) if (times.has(i)) return false;
    return true;
  };
  const firstEn = /^[a-z]/.test(words[0].norm) ? words[0].norm : null;
  // "does X break the fast", "what breaks wudu"; not "when do I break my fast" or "dua for breaking the fast"
  const yesNoStart = firstEn !== null && ["does", "do", "did", "will", "would", "can", "could", "is", "are", "may", "might", "should", "what", "which"].includes(firstEn);
  const breaks = TIME_ASKED.find(tokens).length || !(yesNoStart || asked) ? [] : BREAKS.find(tokens);
  // "রোজা কখন ভাঙে" asks the iftar's time, not a ruling
  const breaksBn = TIME_ASKED_BN.find(tokens).length || !SUBJECT.find(tokens).length ? [] : BREAKS_BN.find(tokens);
  const q = YES_NO.find(tokens);
  const earns = EARNS.find(tokens).filter((w) => q.some((x) => x.end >= w.start - 1 && x.start <= w.end));
  let markers = [...STRONG.find(tokens).filter(free), ...breaks, ...breaksBn, ...earns, ...askedRuling(tokens, asked, firstEn).filter(free)];
  const topical = TOPICAL.find(tokens).filter(free);
  // a question of one of these is a ruling's, whatever it asks with; the asking words still leave the subject
  if (!markers.length && topical.length) markers = WEAK.find(tokens);
  else if (!markers.length) {
    const weak = WEAK.find(tokens);
    const app = APP_WORDS.find(tokens).length > 0;
    const when = TIME_ASKED_BN.find(tokens).length > 0;
    const makeUp = when && !app && QADA_WORDS.find(tokens).length ? MAKE_UP.find(tokens) : [];
    if (makeUp.length) markers = makeUp;
    else {
      // "কখন নামাজ পড়া যাবে না" asks the forbidden times (the app's own); a weak marker never asks "when"
      if (!weak.length || !SUBJECT.find(tokens).length || app || when) return null;
      markers = weak;
    }
  }
  const taken = new Set<number>();
  takeAll(markers, taken);
  takeAll(NOT_SUBJECT.find(tokens), taken);
  return subjectWords(words, tokens, taken);
}

/** The words not taken, each as said, a subject word's ending dropped ("নামাজে" → "নামাজ", "রোজার" → "রোজা"). */
function subjectWords(words: readonly Word[], tokens: readonly Token[], taken: ReadonlySet<number>): string {
  const out: string[] = [];
  words.forEach((w, i) => {
    if (taken.has(i) || /^\d+$/.test(w.norm) || w.key === ":") return;
    const s = tokens[i].stems.find((x) => isSubject(x.stem));
    const word = s && !isSubject(w.key) ? dropEnding(w.raw, s.stem) : w.raw;
    // "রোজা রেখে টুথপেস্ট দিলে কি রোজা ভাঙে": the subject once
    if (!out.includes(word)) out.push(word);
  });
  return out.join(" ").trim();
}

const isSubject = (key: string) => SUBJECT.find([{ key, stems: [] }]).some((f) => f.strength === 1);

/** The word as said, less the ending its folded stem leaves out. */
export function dropEnding(raw: string, stem: string): string {
  for (let n = 1; n < raw.length; n++) if (foldWord(raw.slice(0, -n).toLowerCase()) === stem) return raw.slice(0, -n);
  return raw;
}
