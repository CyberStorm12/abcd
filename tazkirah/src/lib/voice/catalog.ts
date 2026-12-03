/**
 * What can be said to voice control: the ways of saying each request, in Bengali and English (understand.ts
 * matches what was heard against them), and the examples the help page shows ("কী কী বলা যায়").
 *
 * A rule names a request and the words that say it. `need` is groups joined by " + ", every one of which must
 * be heard, in any order; a group is ways of saying one thing joined by "|", each a few words ("পড়া হয়েছে") or
 * a thing found in what was heard ("@prayer" আসর, "@surah" সূরা কাহফ, "@days" তিন দিন). `may` is words that
 * often go with it ("কখন", "আজ"): heard, they count for it; `not` is words that say it is something else
 * ("রিমাইন্ডার" for "বন্ধ করো"). Words are compared by their folded keys (normalize.ts), so one spelling is
 * enough: endings come off ("আসরের" is আসর) and a word of five letters or more may be a letter off.
 *
 * Both languages' rules are tried on everything heard, so "সূরা Yasin শোনাও" and "reminder বন্ধ করো" work.
 */
import type { PrayerName } from "@/content/deeds";
import { KHATM_MAX_DAYS } from "@/lib/khatm";
import { PAUSE_MAX_DAYS } from "@/lib/pause";
import type { ReciterId } from "@/lib/recitation";
import type { QadaKind } from "@/lib/store";
import { ayahIn, type SurahHit } from "./surahs";
import type { DuaOccasion, Intent, UnderstandContext, VoiceLang, VoicePage } from "./types";

/** A group of examples on the help page: its title, and each example as it is said with what it does. */
export type HelpGroup = { title: string; items: { say: string; intent: Intent }[] };

/* ───────────────────────────── rules ───────────────────────────── */

/** What understand.ts found in what was heard, for a rule to make its request from. */
export type Slots = {
  /** The prayer named (not as a surah's name), and every one named, in order. */
  prayer: PrayerName | null;
  prayers: PrayerName[];
  surah: SurahHit | null;
  /** An ayah number said without a surah ("আয়াত ২৫৫"), for the surah open in the reader. */
  ayah: number | null;
  para: number | null;
  /** Days as said (not yet bounded); `today` when said as "আজকের জন্য" rather than counted. */
  days: number | null;
  today: boolean;
  /** A deed whose reminder can be turned on or off (content/deeds.ts id). */
  deed: string | null;
  occasion: DuaOccasion | null;
  /** A number no other slot took ("কাযা ১০০ লেখো", "দুইটা কাযা"). */
  num: number | null;
  reciter: ReciterId | null;
  /** A prayer or a fast, for a qada made up. */
  qada: QadaKind | null;
  /** "সব", "all". */
  all: boolean;
};
/** `owner`: a word the app does not know just before "রিমাইন্ডার" ("অফিসের রিমাইন্ডার", "the duha reminder"). */
export type SlotName = "prayer" | "surah" | "ayah" | "para" | "days" | "deed" | "occasion" | "num" | "reciter" | "qada" | "all" | "owner";

/** Requests that carry nothing: a rule can name these by their id alone. */
type BareOf<T> = T extends { id: infer K } ? (Exclude<keyof T, "id"> extends never ? K : never) : never;
export type BareId = BareOf<Intent>;

/** The request a rule makes: several when what was heard fits more than one about as well (asked which). */
export type Make = (s: Slots, ctx: UnderstandContext) => Intent | Intent[] | null;

export type Rule = {
  to: BareId | Intent | Make;
  need: string;
  may?: string;
  not?: string;
  /** Below 1 for a way of saying it that may mean something else: it is then offered, not done. */
  weight?: number;
  /** A statement of something done ("আসর পড়েছি"): never when it was asked ("আসর কি পড়েছি?"). */
  past?: boolean;
  /** Only a name ("সূরা কাহফ", "কিবলা"): on the search page a name alone is looked up, so it needs a `may` word there. */
  bare?: boolean;
  /** Only on this page (the reader's "এই সূরা শোনাও"). */
  page?: VoicePage;
};

/* Words that go in many rules. */
const OPEN = "খোলো|খুলুন|খোল|খুলো|খুলে দাও|খুলে দিন|খুলে দেখাও|দেখাও|দেখান|দেখাবে|দেখাও তো|যাও|চলো|নিয়ে যাও|নিয়ে চলো|ওপেন|ওপেন করো";
const LISTEN =
  "শোনাও|শুনাও|শোনান|শুনান|শোনাবে|শোনাবেন|শুনব|শুনবো|শুনতে চাই|শুনি|তিলাওয়াত|তেলাওয়াত|তিলাওয়াত করো|পড়ে শোনাও|পড়ে শুনাও|পাঠ করো|চালাও|চালান|চালু করো|চালু করেন|চালু করুন|প্লে|প্লে করো|বাজাও";
const WHEN = "কখন|কয়টায়|কটায়|কয়টা|কটা|সময়|সময়টা|টাইম|টাইমটা|কতক্ষণ|কবে";
/** When a prayer's time runs out ("আসর কখন শেষ", "মাগরিবের ওয়াক্ত কতক্ষণ থাকে", "যোহর কয়টা পর্যন্ত"), not when it begins. */
const END = "শেষ|শেষ হবে|শেষ হয়|শেষ হচ্ছে|শেষ সময়|থাকে|থাকবে|কখন পর্যন্ত|কয়টা পর্যন্ত|কটা পর্যন্ত|কতক্ষণ পর্যন্ত";
const PRAYER = "নামাজ|নামায|সালাত|ওয়াক্ত";
export const REMIND = "রিমাইন্ডার|নোটিফিকেশন|নোটিফিকেশান|অ্যালার্ম|এলার্ম|এলার্ট|reminder|reminders|notification|notifications|alarm|alarms|alert|alerts";
/** Things to play that the app does not have ("খবর শোনাও", "গান বন্ধ করো"): not its recitation. */
const OTHER_SOUND =
  "গান|খবর|রেডিও|টিভি|টেলিভিশন|ইউটিউব|ভিডিও|গল্প|কবিতা|ওয়াজ|বয়ান|নাশিদ|গজল|সিনেমা|নাটক|পডকাস্ট|song|songs|music|news|radio|tv|television|video|videos|youtube|podcast|podcasts|story|stories|audiobook|movie|film|nasheed|nasheeds";
/** Things around the house that are turned on and off ("আলো বন্ধ করো", "ফ্যান আবার চালাও", "stop the car"): not its recitation either. */
const OTHER_THING =
  "আলো|বাতি|লাইট|ফ্যান|পাখা|এসি|দরজা|জানালা|পানি|চুলা|গ্যাস|ওয়াইফাই|ইন্টারনেট|নেট|ডাটা|ব্লুটুথ|ফোন|মোবাইল|কম্পিউটার|ল্যাপটপ|দোকান|গাড়ি|মেশিন|মোটর|ইঞ্জিন|হিটার|ফ্রিজ|light|lights|lamp|fan|door|window|water|stove|gas|wifi|internet|data|bluetooth|phone|computer|laptop|car|engine|machine|heater|fridge|ac";
/** What a "চালাও", "থামাও" or "বন্ধ করো" said with one of these is about: not the app's recitation. */
const NOT_RECITATION = `${OTHER_SOUND}|${OTHER_THING}`;
const OFF_SAID =
  "বন্ধ রাখো|বন্ধ রাখুন|বন্ধ রাখ|বন্ধ করো|বন্ধ করুন|বন্ধ কর|বন্ধ করে দাও|বন্ধ করে দিন|বন্ধ করে রাখো|বন্ধ|অফ করো|অফ করে দাও|অফ|থামাও|থামিয়ে রাখো|থামিয়ে দাও|বিরতি দাও|বিরতি|পজ করো|পজ|মিউট করো|মিউট";
/** "রিমাইন্ডার দিও না" asks for a pause; "বন্ধ করে দিও না" asks that it not be turned off. */
const DONT_SEND = "দিও না|দিয়ো না|দিবে না|দেবে না|পাঠিও না|বাজিও না";
const NOT_DONT = "বন্ধ|অফ|থামিয়ে|থামাও|বিরতি|পজ|মিউট";
const OFF = `${OFF_SAID}|${DONT_SEND}`;
const ON = "আবার চালু করো|চালু করো|চালু করুন|চালু কর|চালু করে দাও|চালু করে দিন|চালু রাখো|চালু|অন করো|অন করে দাও|অন|শুরু করো|দিও|দিয়ো|দিবে|দেবে|পাঠাও";
const DONE =
  "পড়েছি|পড়লাম|পড়া হয়েছে|পড়া হলো|পড়া হল|পড়া শেষ|পড়া শেষ হয়েছে|পড়ে ফেলেছি|পড়ে নিয়েছি|পড়ে নিলাম|পড়ে ফেললাম|আদায় করেছি|আদায় করলাম|আদায় হয়েছে|আদায় হলো|শেষ করেছি|শেষ করলাম";
/** Someone else prayed ("বাবা এশা পড়েছে"): not the person's own tick. */
const OTHERS_DID = "পড়েছে|পড়েছেন|পড়ল|পড়লো|পড়লেন|পড়েছিল|পড়েছিলেন|আদায় করেছে|আদায় করেছেন|আদায় করল|পড়েছিলাম|আদায় করেছিলাম";
const NEG = "না|নাই|নেই|নি|নিই|নাহ|হয়নি|হয়নাই|পড়িনি|পড়ি নাই|পড়িনাই";
const YESTERDAY = "গতকাল|কাল|গতকালকে|গত কাল|আগের দিন|yesterday|last night";
/** Prayers that are not the five ("ফজরের সুন্নত", "এশার বিতর", "the sunnah of Fajr"): praying one ticks none of them. */
const NOT_FARD = "সুন্নত|সুন্নাত|সুন্নতের|সুন্নতটা|নফল|বিতর|বিতির|বেতের|ওয়াজিব|তাহাজ্জুদ|ইশরাক|চাশত|তারাবি|তারাবীহ|তারাবিহ";
const NOT_FARD_EN = "sunnah|sunnat|sunna|sunnahs|nafl|nafil|nawafil|witr|witir|tahajjud|taraweeh|tarawih";
const QADA = "কাযা|কাজা|ক্বাযা|কাযা নামাজ";
const QADA_SET = "লেখো|লিখো|লিখে দাও|লিখে রাখো|লিখুন|বসাও|বসিয়ে দাও|বসান|সেট করো|সেট|বানাও|বানিয়ে দাও|যোগ করো|যোগ করে দাও|যোগ|বাড়াও|বাড়িয়ে দাও|পরিবর্তন করো|বদলাও|ঠিক করো|এন্ট্রি দাও";

const OPEN_EN = "open|show|show me|go to|take me to|display|bring up|pull up|view";
const LISTEN_EN = "play|listen|listen to|recite|recitation|read out|read aloud|start playing|start reciting|put on";
const WHEN_EN = "when|what time|time|timing|how long|start|starts|begin|begins";
const END_EN = "end|ends|ending|over|finish|finishes|last|lasts|till when|until when|until what time|till what time";
const PRAYER_EN = "prayer|prayers|salah|salat|namaz|namaaz";
const OFF_EN = "pause|stop|mute|silence|turn off|switch off|disable|off|snooze|don't send|dont send";
/** Words that make a number said on the reader about something else ("পরেরটা", "next one", "দুই মিনিট", "one more time"). */
const NOT_A_PLACE =
  "পরের|আগের|পরেরটা|আগেরটা|আরেক|আরেকটা|আরো|আরও|অন্য|এটা|ওটা|সেটা|মিনিট|সেকেন্ড|ঘণ্টা|ঘন্টা|টাকা|next|previous|prior|this|that|other|another|more|again|time|times|minute|minutes|second|seconds|hour|hours";
/** What "পরেরটা", "next one" on the reader is not about: a prayer, a fast, an ayah, a reminder, a time asked. */
const NOT_A_SURAH = `@prayer|@deed|${PRAYER}|${PRAYER_EN}|${REMIND}|${WHEN}|আয়াত|পারা|রোজা|পাতা|azan|adhan|fast|fasting|ayah|verse|page|juz|para|when|what|whats|which`;
const ON_EN = "turn on|switch on|enable|on|resume|unpause|back on|restart|start";
const DONE_EN = "prayed|i prayed|have prayed|i've prayed|ive prayed|offered|performed|completed|finished|done|did";
const NEG_EN = "not|didn't|didnt|haven't|havent|hasn't|never|no|missed|can't|cant|cannot|couldn't|won't|wont";
/** Someone else prayed ("my mother prayed Asr"): not the person's own tick. */
const OTHERS_EN = "he|she|they|mother|father|mom|dad|mum|wife|husband|son|daughter|brother|sister|grandma|grandpa|grandmother|grandfather|kids|children|family|everyone|everybody|friend|friends|imam";
const QADA_EN = "qada|qaza|kaza|qadha";
const QADA_SET_EN = "set|write|enter|add|increase|change|edit|put|make it";

/** Words around a surah's name that say it is the Quran that is meant ("কাফ খোলো", "রহমান শোনাও", "play Yasin"). */
export const QURAN_CUES = `${OPEN}|${LISTEN}|${OPEN_EN}|${LISTEN_EN}|কুরআন|কোরআন|তিলাওয়াত|পড়ব|পড়ো|পড়ি|পড়তে|quran|read|recite|reading`;

/** A request that carries nothing. */
export const bareIntent = (id: BareId): Intent => ({ id }) as Intent;

/** quran.open or quran.listen for the surah heard; one per surah when it was close to more than one. */
function surahs(s: Slots, id: "quran.open" | "quran.listen"): Intent | Intent[] | null {
  const hit = s.surah;
  if (!hit) return null;
  const all = hit.options.map((n): Intent => ({ id, surah: n, ayah: n === hit.surah ? hit.ayah : ayahIn(n, hit.heardAyah) }));
  return all.length > 1 ? all : all[0];
}

/** A prayer request for the prayer named; one per prayer when more than one was named ("যোহর আর আসর"). */
function prayers(s: Slots, make: (p: PrayerName) => Intent): Intent | Intent[] | null {
  if (!s.prayers.length) return null;
  const all = s.prayers.map(make);
  return all.length > 1 ? all : all[0];
}

const when: Make = (s) => prayers(s, (prayer) => ({ id: "prayer.when", prayer }));
const whenEnds: Make = (s) => prayers(s, (prayer) => ({ id: "prayer.when", prayer, end: true }));
const tick: Make = (s) => prayers(s, (prayer) => ({ id: "prayer.tick", prayer }));
const untick: Make = (s) => prayers(s, (prayer) => ({ id: "prayer.untick", prayer }));
const open = (s: Slots) => surahs(s, "quran.open");
const listen = (s: Slots) => surahs(s, "quran.listen");
const para: Make = (s) => (s.para ? { id: "quran.para", para: s.para } : null);
/** "শোনাও" alone: the reader's surah on its page, else the recitation paused. */
const playHere: Make = (_s, ctx) => (ctx.page === "quran" && ctx.surah ? { id: "quran.listen", surah: ctx.surah, ayah: null } : { id: "quran.resume" });
const thisSurah: Make = (_s, ctx) => (ctx.surah ? { id: "quran.listen", surah: ctx.surah, ayah: null } : null);
/** "আয়াত ২৫৫" on the reader: that ayah of its surah (an ayah it doesn't have opens it at the start). */
const ayahHere: Make = (s, ctx) => (ctx.surah && s.ayah ? { id: "quran.open", surah: ctx.surah, ayah: ayahIn(ctx.surah, s.ayah) } : null);
/** A number said alone on the reader ("২৫৫", "১৮"): an ayah of its surah, or the surah of that number, asked which when both are. */
const numberHere: Make = (s, ctx) => {
  if (!ctx.surah || s.num === null) return null;
  const ayah = ayahIn(ctx.surah, s.num);
  const out: Intent[] = [];
  if (ayah !== null) out.push({ id: "quran.open", surah: ctx.surah, ayah });
  if (s.num >= 1 && s.num <= 114 && s.num !== ctx.surah) out.push({ id: "quran.open", surah: s.num, ayah: null });
  return out.length ? out : null;
};
const occasion: Make = (s) => (s.occasion ? { id: "dua.occasion", occasion: s.occasion } : null);
/** A pause of the prayer reminders, or of all with "সব"; days past the most a pause takes are asked for. */
const pause: Make = (s) => ({
  id: "reminders.pause",
  days: s.days !== null && s.days >= 1 && s.days <= PAUSE_MAX_DAYS ? s.days : null,
  scope: s.all ? "all" : "salah",
});
/** A khatm in so many days ("৩০ দিনে"); "আজ থেকে" is when, not how long. */
const khatm: Make = (s) => ({ id: "khatm.start", days: !s.today && s.days !== null && s.days >= 1 && s.days <= KHATM_MAX_DAYS ? s.days : null });
/** One qada made up; more than one at once ("দুইটা") is done on the qada page by hand. */
const madeUp: Make = (s) => (s.qada && (s.num === null || s.num <= 1) ? { id: "qada.madeUp", kind: s.qada } : { id: "open", page: "qada" });
const deedOff: Make = (s) => (s.deed ? { id: "reminder.set", deed: s.deed, on: false } : null);
const deedOn: Make = (s) => (s.deed ? { id: "reminder.set", deed: s.deed, on: true } : null);
const page = (p: Extract<Intent, { id: "open" }>["page"]): Intent => ({ id: "open", page: p });
/** The reciter named ("হুসারির কণ্ঠে"), else the next one. */
const reciter: Make = (s) => (s.reciter ? { id: "quran.reciter", reciter: s.reciter } : { id: "quran.reciter" });

export const RULES: Rule[] = [
  /* ── নামাজ ── */
  { to: "prayer.next", need: `পরের|পরবর্তী|সামনের|আগামী|এরপরের + ${PRAYER}|আযান|আজান`, may: `${WHEN}|কী|কি|কোনটা|কোন|কত|বাকি|আর|দেখাও|বলো|বলুন|জানাও|আছে|কয়টায়`, not: `${REMIND}|জুমা|রোজা|রোযা|ইফতার|সাহরি` },
  { to: "prayer.next", need: "এখন + কোন|কী|কি + নামাজ|ওয়াক্ত", may: "চলছে|এর|সময়|পড়ব|পড়তে হবে" },
  { to: "prayer.next", need: `${PRAYER}|আযান|আজান + আর কত|কতক্ষণ বাকি|কত সময় বাকি|কত বাকি|কতক্ষণ`, may: "সময়|আর|বাকি|দেরি|আছে", not: "@prayer|রমজান", weight: 0.95 },
  { to: "prayer.next", need: "আযান|আজান + কখন|কয়টায়|কটায়|সময়", may: "আজ|পরের|দেবে|হবে", not: `@prayer|${REMIND}`, weight: 0.9 },
  { to: "prayer.today", need: `আজ|আজকে|আজকের + ${PRAYER} + সময়|সময়গুলো|সময়সূচি|সময়সূচী|টাইম|কখন|কয়টায়`, may: "সব|বলো|দেখাও|কী|কি|জানাও|পাঁচ|কী কী|গুলো", not: "পরের|পড়েছি|টিক|@prayer|নিষিদ্ধ|মাকরুহ" },
  { to: "prayer.today", need: `${PRAYER} + সময়সূচি|সময়সূচী|সময়গুলো|সময়তালিকা|সময়ের তালিকা|টাইমটেবিল|সূচি|তালিকা`, may: "আজ|আজকের|সব|দেখাও|বলো|পাঁচ", not: "@prayer" },
  { to: "prayer.today", need: `${PRAYER} + সময়|টাইম|টাইমগুলো`, may: "আজ|আজকের|সব|দেখাও|বলো|কী|কখন|গুলো", not: "পরের|@prayer|জুমা|শুক্রবার|নিষিদ্ধ|মাকরুহ|পড়েছি|রিমাইন্ডার", weight: 0.9 },
  { to: "prayer.today", need: "সব|পাঁচ + ওয়াক্ত|নামাজ + সময়|কখন|কয়টায়", may: "আজ|আজকের|দেখাও|বলো|এর" },
  { to: when, need: `@prayer + ${WHEN}|শুরু|শুরু হবে|বাকি|কত বাকি|আর কত`, may: `${PRAYER}|আজ|আজকে|আজকের|কী|কি|হবে|হয়|বলো|দেখাও|আযান|আজান|শুরু`, not: `${REMIND}|পড়েছি|টিক|${QADA}|রাকাত|রাকআত|সূরা|শেষ|থাকে|থাকবে` },
  { to: whenEnds, need: `@prayer + ${END}`, may: `${WHEN}|${PRAYER}|আজ|আজকে|আজকের|কী|কি|হবে|হয়|বলো|দেখাও|আর|পর্যন্ত`, not: `${REMIND}|পড়েছি|টিক|${QADA}|রাকাত|রাকআত|সূরা` },
  { to: tick, need: `@prayer + ${DONE}`, may: `${PRAYER}|আলহামদুলিল্লাহ|জামাতে|জামাতের সাথে|মসজিদে|আজ|আজকে|আজকের|এইমাত্র|মাত্র|এখন|টিক|দাও`, not: `${QADA}|${NEG}|${YESTERDAY}|${OTHERS_DID}|তুলে|সরাও|${NOT_FARD}`, past: true },
  { to: tick, need: `@prayer + ফরজ|ফরয + ${DONE}`, may: `${PRAYER}|${NOT_FARD}|ও|এবং|আর|সহ|আলহামদুলিল্লাহ|জামাতে|মসজিদে|আজ|আজকে`, not: `${QADA}|${NEG}|${YESTERDAY}|${OTHERS_DID}|তুলে|সরাও`, past: true },
  { to: tick, need: `@prayer + ও|আর|এবং|সহ|সাথে + ${NOT_FARD} + ${DONE}`, may: `${PRAYER}|নামাজ|আলহামদুলিল্লাহ|জামাতে|মসজিদে|আজ|আজকে`, not: `${QADA}|${NEG}|${YESTERDAY}|${OTHERS_DID}|তুলে|সরাও`, past: true, weight: 0.75 },
  { to: tick, need: "@prayer + টিক|টিকচিহ্ন|টিক চিহ্ন|চেক + দাও|দিন|দেও|দে|দিয়ে দাও|দিয়ে দিন|লাগাও|মারো|করো|দিয়ে রাখো", may: `${PRAYER}|আজ|আজকের`, not: `${NOT_FARD}|তুলে|তোলো|তুলো|সরাও|সরিয়ে|উঠাও|উঠিয়ে|বাদ|মুছে|কাটো|কেটে|${NEG}|${YESTERDAY}|${QADA}` },
  { to: tick, need: "@prayer + টিক|টিকচিহ্ন|টিক চিহ্ন", may: `${PRAYER}|আজ|আজকের`, not: `${NOT_FARD}|তুলে|তোলো|তুলো|সরাও|সরিয়ে|উঠাও|উঠিয়ে|বাদ|মুছে|কাটো|কেটে|ভুল|ভুলে|${NEG}|${YESTERDAY}|${QADA}`, weight: 0.75 },
  { to: tick, need: "@prayer + হয়ে গেছে|হয়েছে|হলো|হয়ে গেল", may: `${PRAYER}|আলহামদুলিল্লাহ|আমার|আজ|আজকের`, not: `${NOT_FARD}|${QADA}|${NEG}|${YESTERDAY}|${WHEN}|ওয়াক্ত|সময়|আযান|আজান`, past: true, weight: 0.7 },
  { to: { id: "prayer.tick", prayer: "dhuhr" }, need: `জুমা|জুমআ|জুমুআ|জুম্মা + ${DONE}`, may: PRAYER, not: `${NOT_FARD}|${QADA}|${NEG}|${YESTERDAY}`, past: true, weight: 0.7 },
  { to: untick, need: "@prayer + টিক তুলে দাও|টিক তুলে দিন|টিক তুলো|টিক তোলো|টিক তুলে ফেলো|টিক সরাও|টিক সরিয়ে দাও|টিক উঠাও|টিক উঠিয়ে দাও|টিক বাদ দাও|টিক মুছে দাও|টিক মুছো|টিক কাটো|টিক কেটে দাও|টিক তুলে|আনটিক|আনচেক", may: `${PRAYER}|আজ|আজকের|ভুলে|ভুল করে|ভুল হয়েছে|দেওয়া|দেয়া`, not: YESTERDAY },
  { to: untick, need: "@prayer + পড়িনি|পড়িনাই|পড়ি নাই|পড়ি নি|পড়া হয়নি|পড়া হয় নি|পড়া হয়নাই|আদায় হয়নি|আদায় করিনি", may: `${PRAYER}|আজ|আজকে|এখনো|এখনও|তো|কিন্তু|টিক`, not: YESTERDAY, weight: 0.7 },
  { to: untick, need: "@prayer + ভুলে|ভুল করে|ভুল + টিক", may: "দিয়েছি|দিয়ে ফেলেছি|দেওয়া হয়েছে|পড়েছে|তুলে দাও|সরাও|হয়েছে|হয়ে গেছে", not: YESTERDAY, weight: 0.9 },
  { to: "prayer.forbidden", need: "নিষিদ্ধ|মাকরুহ|মাকরূহ|হারাম|নিষেধ + সময়|ওয়াক্ত|সময়গুলো", may: `${PRAYER}|পড়ার|পড়া|কখন|আজ|আজকের|কী|কোনগুলো|কোন|কোনটা|বলো|দেখাও|তিন` },
  { to: "prayer.forbidden", need: "কখন + নামাজ পড়া যাবে না|নামাজ পড়া নিষেধ|নামাজ পড়া নিষিদ্ধ|নামাজ পড়া যায় না|নামাজ পড়া মাকরুহ", may: "আজ", weight: 0.95 },
  { to: "prayer.jumuah", need: "জুমা|জুমআ|জুমুআ|জুম্মা|জুমুয়া|খুতবা", may: `${WHEN}|${PRAYER}|আজ|শুক্রবার|শুক্রবারের|খুতবা|আযান|আজান|কী|বলো|শুরু`, not: `${REMIND}|সূরা|${DONE}|@deed`, bare: true },
  { to: "prayer.jumuah", need: "জুমা|জুমআ|জুমুআ|জুম্মা|শুক্রবার|শুক্রবারের|জুমাবার + নামাজ|সালাত + কখন|কয়টায়|সময়", may: "আজ|শুক্রবার|আগামী|এই" },

  { to: "prayer.next", need: "next|upcoming|coming + prayer|salah|namaz|salat|adhan|azan", may: "when|is|the|what|time|whats|what's|how|long|until|till|left|show|tell|me", not: `${REMIND}|fast|jumuah|friday` },
  { to: "prayer.next", need: "how long|how much time|time left|how many minutes + prayer|next|adhan|azan", may: "until|till|the|is|left|for|before", weight: 0.95 },
  { to: "prayer.next", need: "current|now|right now + prayer|waqt", may: "what|is|the|which|time", weight: 0.9 },
  { to: "prayer.today", need: `today|today's|todays + ${PRAYER_EN} + time|times|timings|schedule|timetable`, may: "all|what|are|the|show|tell|me" },
  { to: "prayer.today", need: `${PRAYER_EN} + times|timings|schedule|timetable`, may: "today|today's|all|the|show|tell|what|are|me|for", not: "@prayer|next|forbidden" },
  { to: when, need: `@prayer + ${WHEN_EN}`, may: "is|the|does|prayer|today|at|what|time|tonight|this|start|starts", not: `${REMIND}|${END_EN}|prayed|tick|qada|rakat|rakah|surah` },
  { to: whenEnds, need: `@prayer + ${END_EN}`, may: "when|what|time|is|the|does|do|prayer|today|at|tonight|this|how long|until|till|its", not: `${REMIND}|prayed|tick|qada|rakat|rakah|surah` },
  { to: tick, need: `@prayer + ${DONE_EN}`, may: "i|have|just|already|today|prayer|in|congregation|at|the|mosque|alhamdulillah|my|jamaat", not: `${NOT_FARD_EN}|${QADA_EN}|make up|made up|${NEG_EN}|${OTHERS_EN}|${YESTERDAY}|untick|uncheck|remove`, past: true },
  { to: tick, need: "mark|tick|check + @prayer", may: "as|prayed|done|complete|completed|off|the|prayer|today", not: `${NOT_FARD_EN}|untick|uncheck|unmark|remove|${NEG_EN}|${YESTERDAY}|${QADA_EN}` },
  { to: untick, need: "untick|uncheck|unmark|remove the tick|remove tick|clear the tick|clear tick|undo + @prayer", may: "from|for|the|prayer|today|mark" },
  { to: untick, need: "@prayer + not prayed|didn't pray|didnt pray|haven't prayed|havent prayed|haven't prayed yet|not yet prayed", may: "i|have|yet|today|prayer", not: OTHERS_EN, weight: 0.7 },
  { to: "prayer.forbidden", need: "forbidden|prohibited|makruh|disliked + time|times|hours|moments|prayer|pray|praying", may: "when|are|is|the|what|today|to|it|for" },
  { to: "prayer.forbidden", need: "when + can't|cant|cannot|not allowed|shouldn't|should not|must not|not supposed + pray|praying|prayer|salah", may: "i|we|is|it|to|the|one" },
  { to: "prayer.jumuah", need: "jumuah|jumma|juma|jummah|jumah|friday prayer|friday prayers|khutbah|khutba", may: "when|time|what|is|the|today|this|friday|start|starts|at", not: `${REMIND}|surah|prayed`, bare: true },

  /* ── কুরআন ── */
  { to: open, need: `@surah + ${OPEN}|পড়ব|পড়বো|পড়তে চাই|পড়ি|যাব|যেতে চাই|${OPEN_EN}|read|go|jump to|turn to`, may: "আয়াত|থেকে|শরীফ|পাতা|verse|ayah|the|to|from|at", not: `${LISTEN}|${LISTEN_EN}|অর্থ|মানে|অনুবাদ|meaning|translation` },
  { to: open, need: "@surah", may: "শরীফ|আয়াত|থেকে|verse|ayah", not: `${LISTEN}|${LISTEN_EN}|${REMIND}|অর্থ|মানে|অনুবাদ|বুকমার্ক|শেয়ার|খোঁজো|খুঁজুন|meaning|translation|bookmark|share|search|find`, bare: true },
  { to: listen, need: `@surah + ${LISTEN}|${LISTEN_EN}`, may: "@reciter|কণ্ঠে|গলায়|থেকে|শুরু|শুরু করো|করো|দাও|আয়াত|শরীফ|by|in|the|voice|of|from|verse|ayah", not: "অর্থ|মানে|অনুবাদ|meaning|translation|i listened|i've listened|i have listened|we listened|already listened" },
  { to: { id: "quran.listen", surah: 2, ayah: 255 }, need: `আয়াতুল কুরসি|আয়াতুল কুরসী|আয়াতুলকুরসি|আয়াতাল কুরসি|কুরসি|ayatul kursi|ayat al kursi|ayatal kursi|ayat ul kursi + ${LISTEN}|${LISTEN_EN}`, may: "@reciter|কণ্ঠে|the|by" },
  { to: thisSurah, need: `এই সূরা|এই সূরাটা|এই সূরাটি|সূরাটা|সূরাটি|পুরো সূরা|পুরো সূরাটা|this surah|the surah|current surah|whole surah + ${LISTEN}|${LISTEN_EN}`, page: "quran" },
  { to: thisSurah, need: `শুরু থেকে|প্রথম থেকে|গোড়া থেকে|from the beginning|from the start|from the top + ${LISTEN}|${LISTEN_EN}`, may: "আবার|আবারো|সূরাটা|সূরাটি|again|it|the|surah", page: "quran" },
  { to: playHere, need: `${LISTEN}|${LISTEN_EN}`, may: "কুরআন|কোরআন|তিলাওয়াত|কালাম পাক|কালামে পাক|আল্লাহর কালাম|কালামুল্লাহ|কুরআন শরীফ|থেকে|শুরু|শুরু করো|এখন|এখান থেকে|একটু|quran|recitation|the|it|now|from here", not: `@surah|@reciter|@para|@occasion|${REMIND}|${NOT_RECITATION}|আবার|বন্ধ|শেষ|থামাও|থামো|থামিয়ে|পজ|মিউট|stop|pause|mute|off|অর্থ|মানে|অনুবাদ|আস্তে|ধীরে|গতি|স্বাভাবিক|আযান|দোয়া|meaning|translation|slow|slower|normal|speed|adhan|dua`, weight: 0.9 },
  { to: ayahHere, need: "@ayah", may: `${OPEN}|${OPEN_EN}|নিয়ে যাও|যাও|go to|jump to`, page: "quran" },
  { to: numberHere, need: "@num", may: `নম্বর|নাম্বার|নং|${OPEN}|${OPEN_EN}|নিয়ে যাও|যাও|go to|jump to|number`, not: NOT_A_PLACE, page: "quran", weight: 0.9, bare: true },
  { to: para, need: `@para + ${OPEN}|পড়ব|পড়বো|পড়তে চাই|পড়ো|${OPEN_EN}|read|go to`, may: "পারা|শরীফ|the|number" },
  { to: para, need: "@para", may: "শরীফ", not: `${DONE}|খতম|আজ|আজকে|আজকের|today|khatm|done|read`, bare: true },
  { to: "quran.pause", need: "থামো|থামাও|থামুন|থামান|থামেন|থাম|থামিয়ে দাও|থামিয়ে দেন|থামিয়ে দিন|থামিয়ে রাখো|থেমে যাও|থেমে যান|থেমে থাকো|পজ|পজ করো|পজ দাও|অপেক্ষা করো", may: "তিলাওয়াত|কুরআন|একটু|এখন|এখানে|ক্বারী|এটা", not: `${REMIND}|${NOT_RECITATION}|@days|@deed|দিন` },
  { to: "quran.pause", need: "চুপ|চুপ করো|চুপ থাকো", may: "একটু|এখন", not: REMIND, weight: 0.85 },
  { to: "quran.resume", need: "আবার চালাও|আবার চালান|আবার চালু করো|আবার চালু করেন|আবার চালু করুন|আবার শুরু করো|আবার শুরু করেন|আবার শুরু করুন|আবার শোনাও|আবার পড়ো|চালিয়ে যাও|চালিয়ে যান|চালু রাখো|রিজিউম|আবার বাজাও", may: "তিলাওয়াত|কুরআন|একটু|এখন|যেখানে থেমেছিল|থেকে", not: `${REMIND}|${NOT_RECITATION}|@deed|@surah|খতম` },
  { to: "quran.stop", need: "বন্ধ করো|বন্ধ করুন|বন্ধ কর|বন্ধ করে দাও|বন্ধ করে দিন|বন্ধ|স্টপ|স্টপ করো", may: "তিলাওয়াত|কুরআন|শোনা|এখন|এটা|পুরোপুরি", not: `${REMIND}|${NOT_RECITATION}|@deed|@days|অ্যাপ|রং|লেখা|ভয়েস|মাইক|সব|বিরতি|মোড`, weight: 0.95 },
  { to: "quran.stop", need: "তিলাওয়াত|কুরআন|পড়া|শোনা + শেষ করো|শেষ করে দাও|শেষ কর|শেষ করুন", may: "এখন|এটা|আজকের মতো", not: `${REMIND}|খতম|আজকের অংশ`, weight: 0.95 },
  { to: "quran.nextSurah", need: "পরের|পরবর্তী|এর পরের|পরেরটা + সূরা|সূরাটা", may: `${OPEN}|${LISTEN}|দাও` },
  { to: "quran.prevSurah", need: "আগের|পূর্বের|পেছনের|আগেরটা + সূরা|সূরাটা", may: `${OPEN}|${LISTEN}|দাও` },
  // on the reader, "পরেরটায় যাও" and "আগেরটা শোনাও" are about the surah after or before it
  { to: "quran.nextSurah", need: "পরেরটা|পরেরটায়|পরেরটাতে|পরেরটি|পরবর্তীটা", may: `${OPEN}|${LISTEN}|দাও`, not: NOT_A_SURAH, page: "quran", weight: 0.95 },
  { to: "quran.prevSurah", need: "আগেরটা|আগেরটায়|আগেরটাতে|আগেরটি|পূর্বেরটা", may: `${OPEN}|${LISTEN}|দাও`, not: NOT_A_SURAH, page: "quran", weight: 0.95 },
  { to: "quran.continue", need: "যেখানে পড়া থেমেছিল|যেখানে থেমেছিলাম|যেখানে থেমেছিল|যেখানে শেষ করেছিলাম|যেখানে ছিলাম|যেখানে রেখেছিলাম|শেষ যেখানে পড়েছি|শেষ পড়া|আগের জায়গা|আগের জায়গায়|শেষ যে আয়াত|সর্বশেষ পড়া|শেষ পড়ার জায়গা|যেখানে পড়েছিলাম|যেখানে পড়ছিলাম|শেষবার যেখানে|শেষবার পড়া|শেষবার যে আয়াত", may: "থেকে|নিয়ে যাও|খোলো|পড়ব|পড়া|যাও|চলো|শুরু|শুরু করো|কুরআন|পড়েছিলাম|পড়ছিলাম" },
  { to: "quran.meaning", need: "অর্থ|মানে|অনুবাদ|তরজমা|তর্জমা|বাংলা অর্থ|বাংলা অনুবাদ|ব্যাখ্যা|তাফসির|তাফসীর + এই|এটার|এটা|এর|এটির|এইটার|এইটা|এই আয়াত|এই আয়াতের|আয়াতটার|আয়াতটির|আয়াতের", may: `${LISTEN}|পড়ো|পড়ে শোনাও|বলো|কী|কি|আয়াত|দেখাও` },
  { to: "quran.meaning", need: "অর্থ|মানে|অনুবাদ|তরজমা|বাংলা অর্থ|ব্যাখ্যা|তাফসির|meaning|translation|explanation|explain|tafsir", may: `${LISTEN}|পড়ো|পড়ে শোনাও|বলো|কী|দেখাও|read|the|out|tell|me|aloud|its`, page: "quran", weight: 0.95 },
  { to: reciter, need: "ক্বারী|কারী|ক্বারি|কারি|কণ্ঠ|কন্ঠ|তিলাওয়াতকারী|রিসাইটার + বদলাও|বদলে দাও|পাল্টাও|পাল্টে দাও|বদল করো|পরিবর্তন করো|পরিবর্তন|অন্য|অন্য কারো|চেঞ্জ|চেঞ্জ করো", may: "কণ্ঠে|গলায়|শোনাও|দিয়ে|@reciter" },
  { to: reciter, need: "@reciter", may: `কণ্ঠে|কণ্ঠ|গলায়|দিয়ে|এর|${LISTEN}|দাও|করো|voice|by|with|in|recited|${LISTEN_EN}|use|switch to|change to`, not: "@surah" },
  { to: "quran.slower", need: "আস্তে|আস্তে আস্তে|ধীরে|ধীরে ধীরে|ধীর|ধীরগতিতে|স্লো + পড়ো|পড়ুন|পড়|পড়েন|চালাও|তিলাওয়াত|শোনাও|করো|গতিতে|বলো", may: "একটু|আরেকটু|আরো|কুরআন" },
  { to: "quran.slower", need: "গতি|স্পিড + কমাও|কমিয়ে দাও|কম করো|কমান|কম", may: "তিলাওয়াতের|একটু" },
  { to: "quran.slower", need: "আস্তে|ধীরে|আস্তে আস্তে|ধীরে ধীরে", may: "আরেকটু|একটু|আরো|আরও|প্লিজ", not: `${REMIND}|আওয়াজ|শব্দ|ভলিউম|কথা|বলো`, weight: 0.75 },
  { to: "quran.normalSpeed", need: "স্বাভাবিক|সাধারণ|নরমাল|আগের + গতি|গতিতে|স্পিড|স্পিডে|তালে", may: "পড়ো|পড়ুন|চালাও|করো|ফিরিয়ে দাও|ফিরে যাও|তিলাওয়াত|মতো" },
  { to: "quran.normalSpeed", need: "আগের মতো|স্বাভাবিকভাবে|নরমালি + পড়ো|পড়ুন|চালাও", weight: 0.9 },

  { to: "quran.pause", need: "pause|hold on|wait|pause it|pause recitation|pause the recitation|hold", may: "the|recitation|quran|playing|a|moment|second|please|it", not: `${REMIND}|${NOT_RECITATION}|@days|days|day` },
  { to: "quran.resume", need: "resume|continue playing|keep playing|play again|unpause|carry on|go on|continue the recitation|resume recitation", may: "the|recitation|quran|playing|it|please", not: `${REMIND}|${NOT_RECITATION}|reading|@surah` },
  { to: "quran.resume", need: "continue|go ahead", may: "the|please|it", not: `${REMIND}|reading|read|@surah`, weight: 0.85 },
  { to: "quran.continue", need: "continue", may: "the|please|quran", not: `${REMIND}|playing|play|recitation|@surah`, weight: 0.85 },
  { to: "quran.stop", need: "stop|stop it|stop playing|stop recitation|stop the recitation|stop reciting|end recitation|turn it off", may: "the|recitation|quran|playing|now|please", not: `${REMIND}|${NOT_RECITATION}|@deed|@days|for|app|everything`, weight: 0.95 },
  { to: "quran.nextSurah", need: "next + surah|chapter|sura", may: "play|open|go|to|the" },
  { to: "quran.prevSurah", need: "previous|prior|preceding + surah|chapter|sura", may: "play|open|go|to|the|back" },
  { to: "quran.nextSurah", need: "next one|the next one|next", may: "play|open|go|to|the", not: NOT_A_SURAH, page: "quran", weight: 0.9 },
  { to: "quran.prevSurah", need: "previous one|the previous one|previous", may: "play|open|go|to|the|back", not: NOT_A_SURAH, page: "quran", weight: 0.9 },
  { to: "quran.continue", need: "continue reading|continue where i left off|where i left off|where did i leave off|where did i stop|where was i|where i stopped|resume reading|last read|last reading|pick up where|carry on reading|back to where i was", may: "the|quran|take|me|to|open|from|go|i|left|off" },
  { to: "quran.meaning", need: "meaning|translation|interpretation|explain|explanation|tafsir + this|this verse|this ayah|current verse|current ayah|it|verse|ayah", may: "read|the|of|out|tell|me|what|is|aloud|say" },
  { to: "quran.meaning", need: "what does this verse mean|what does this ayah mean|what does it mean|what does this mean|what does that mean" },
  { to: reciter, need: "change|switch|another|different|other|new + reciter|qari|voice", may: "the|a|to|me|please|@reciter" },
  { to: "quran.slower", need: "slower|slow down|slow it down|a bit slower|slowly|reduce speed|decrease speed|lower speed|slow", may: "read|recite|play|the|recitation|a|bit|little|please|it|more", not: "normal" },
  { to: "quran.normalSpeed", need: "normal|regular|usual|default|original + speed|pace|rate|tempo", may: "play|read|recite|at|back|to|the|set|go" },

  /* ── দোয়া ও যিকির ── */
  { to: { id: "dua.adhkar", time: "morning" }, need: "সকাল|সকালের|ভোরের + আমল|যিকির|জিকির|আযকার|আজকার|দোয়া|দুআ|দোয়াগুলো|তাসবিহ", may: `${OPEN}|পড়ব|শোনাও`, not: "সন্ধ্যা|বিকেল|বিকাল|রাত|রিমাইন্ডার" },
  { to: { id: "dua.adhkar", time: "evening" }, need: "সন্ধ্যা|সন্ধ্যার|বিকেলের|বিকালের|বিকেল|সন্ধ্যাবেলার + আমল|যিকির|জিকির|আযকার|আজকার|দোয়া|দুআ|দোয়াগুলো|তাসবিহ", may: `${OPEN}|পড়ব|শোনাও`, not: "সকাল|ভোর|রিমাইন্ডার" },
  { to: page("adhkar"), need: "সকাল + সন্ধ্যা + আমল|যিকির|জিকির|আযকার|দোয়া|দুআ", may: `${OPEN}|পড়ব|পাতা` },
  { to: page("adhkar"), need: "আযকার|আজকার|adhkar|azkar|athkar", may: `${OPEN}|${OPEN_EN}|পাতা|page`, not: "সকাল|সন্ধ্যা|morning|evening|after|নামাজের পরের", bare: true },
  { to: occasion, need: "@occasion + দোয়া|দুআ|দোআ|দুয়া|দোয়াটা|দোয়াগুলো|মোনাজাত|জবাব|dua|duas|supplication|supplications", may: `${OPEN}|পড়ার|পড়ব|পড়তে|পড়ে|কী|কি|কোনটা|শোনাও|বলো|আগে|পরে|পরের|সময়|শুরুতে|শেষে|যাওয়ার|ওঠার|হলে|এর|${OPEN_EN}|the|for|of|before|after|when|what|is|read|recite|say|to|while|leaving|entering|going|on` },
  { to: occasion, need: "@occasion + কী বলতে হয়|কী পড়তে হয়|কী বলব|কী পড়ব|কী বলবো|কী পড়বো|what to say|what do i say|what should i say", may: `${OPEN}|পড়ার|পড়ব|পড়তে|পড়ে|কী|কি|কোনটা|শোনাও|বলো|আগে|পরে|পরের|সময়|শুরুতে|শেষে|যাওয়ার|ওঠার|হলে|এর|${OPEN_EN}|the|for|of|before|after|when|what|is|read|recite|say|to|while|leaving|entering|going|on` , weight: 0.95 },
  { to: { id: "dua.occasion", occasion: "adhan" }, need: "আযানের জবাব|আজানের জবাব|আযানের উত্তর|আজানের উত্তর|answering the adhan|reply to the adhan|responding to the adhan", may: `${OPEN}|${OPEN_EN}|দোয়া|কী|dua|how`, bare: true },
  { to: { id: "dua.occasion", occasion: "istighfar" }, need: "সাইয়েদুল ইস্তিগফার|সাইয়িদুল ইস্তিগফার|সায়্যিদুল ইস্তিগফার|সাইয়েদুল|সাইয়িদুল|sayyidul istighfar|sayyid al istighfar|sayyidul", may: `${OPEN}|${OPEN_EN}|পড়ব|দোয়া|dua`, bare: true },
  { to: "dua.afterSalah", need: "নামাজের পরের|নামাজের পরে|নামাজ শেষে|নামাজ শেষের|সালাতের পরে|সালাতের পরের|ফরজ নামাজের পরে|ফরজ নামাজের পরের|সালাম ফিরিয়ে + যিকির|জিকির|তাসবিহ|তাসবীহ|তসবি|তাসবি|আমল|আযকার|আজকার", may: `${OPEN}|পড়ব|কী|গুলো`, not: "গুনব|গুনবো|গুনতে|গোনা|গোনার|গণনা|গুনি|কাউন্টার|দোয়া|দুআ" },
  { to: "dua.afterSalah", need: "নামাজের পর|নামাজের পরে|নামাজ শেষে|সালাতের পর|সালাম ফিরিয়ে + কী পড়ব|কী কী পড়ব|কী পড়তে হয়|কী কী পড়তে হয়|কী আমল|কী বলব", may: "ফরজ|দোয়া" },
  { to: "dua.kursi", need: "আয়াতুল কুরসি|আয়াতুল কুরসী|আয়াতুলকুরসি|আয়াতুল কুরছি|আয়াতাল কুরসি|কুরসি|কুরসী", may: `${OPEN}|পড়ব|পড়ো|দোয়া`, not: `${LISTEN}|অর্থ|মানে`, bare: true },
  { to: "dua.qul", need: "তিন কুল|৩ কুল|তিন ক্বুল|চার কুল|৪ কুল|তিনকুল|চারকুল|কুল সূরা|কুল সূরাগুলো|তিন কুলের সূরা", may: `${OPEN}|${LISTEN}|পড়ব|দোয়া|সূরা|গুলো`, bare: true },
  { to: "dua.counter", need: "গুনব|গুনবো|গুনতে চাই|গুনতে|গুনি|গোনা|গোনার|গণনা|গণনার|গুনে দাও|কাউন্টার|তাসবিহ গণনা|তসবি গোনা|গোনার পর্দা|গোনার বোতাম", may: `${OPEN}|পর্দা|যিকির|জিকির|তাসবিহ|তসবি|নামাজের পরের|নামাজের পরে|দাও|চাই|সুবহানাল্লাহ|কত বার`, not: `${QADA}|${REMIND}` },
  { to: "dua.counter", need: "তসবিহ|তাসবিহ|তাসবীহ|তসবি|তাসবি + পড়ব|পড়বো|গুনব|পড়তে চাই|খোলো|দাও|শুরু করো", may: "একটু|এখন", not: `${QADA}|${REMIND}` },

  { to: { id: "dua.adhkar", time: "morning" }, need: "morning + adhkar|azkar|athkar|dhikr|zikr|duas|dua|remembrance|remembrances|supplications", may: `${OPEN_EN}|the|read|my`, not: "evening|night|reminder" },
  { to: { id: "dua.adhkar", time: "evening" }, need: "evening|night|afternoon + adhkar|azkar|athkar|dhikr|zikr|duas|dua|remembrance|remembrances|supplications", may: `${OPEN_EN}|the|read|my`, not: "morning|reminder" },
  { to: page("adhkar"), need: "morning + evening + adhkar|azkar|athkar|dhikr|zikr|duas|remembrance", may: `${OPEN_EN}|the|and` },
  { to: "dua.afterSalah", need: "after prayer|after salah|after the prayer|after prayers|post prayer|after namaz|after fard + dhikr|zikr|tasbih|adhkar|azkar|remembrance|athkar", may: `${OPEN_EN}|the|read`, not: "count|counter|counting|dua|duas" },
  { to: "dua.kursi", need: "ayatul kursi|ayat al kursi|ayatal kursi|ayat ul kursi|the throne verse|throne verse|kursi", may: `${OPEN_EN}|read`, not: `${LISTEN_EN}|meaning`, bare: true },
  { to: "dua.qul", need: "three quls|3 quls|the quls|four quls|4 quls|three qul|teen qul|char qul|the three quls|quls", may: `${OPEN_EN}|read|the`, bare: true },
  { to: "dua.counter", need: "counter|count|counting|tasbih counter|dhikr counter|tally|tasbeeh counter", may: `${OPEN_EN}|dhikr|zikr|tasbih|the|after|prayer|my|screen|let|me|i|want|to|will`, not: `${QADA_EN}|${REMIND}|how many|days` },

  /* ── খোঁজা ও হাদিস ── */
  { to: "bookmarks", need: "বুকমার্ক|বুকমার্কগুলো|বুকমার্কস|বুকমার্কের তালিকা|সংরক্ষিত|সংরক্ষিত আয়াত|সেভ করা|সেভ করা আয়াত", may: `আমার|${OPEN}|সব|তালিকা|গুলো|লিস্ট`, not: "এটা|এটি|এই|করো|করুন|কর|করে রাখো|রাখো|দাও|যোগ", bare: true },
  { to: "bookmark.this", need: "বুকমার্ক|সেভ|সংরক্ষণ|চিহ্নিত + করো|করুন|কর|করে দাও|করে রাখো|রাখো|দাও|যোগ করো", may: "এটা|এটি|এই|এইটা|এই আয়াত|এই আয়াতটা|আয়াতটা|আয়াত", not: `দেখাও|খোলো|আমার|তালিকা|সব|${REMIND}` },
  { to: page("hadith"), need: "হাদিস|হাদীস|হাদিসগুলো", may: `${OPEN}|পাতা|বই|বইগুলো|কিতাব|কিতাবগুলো|সংকলন|তালিকা|পড়ব`, not: "@num|নিয়ে|সম্পর্কে|বিষয়ে|খোঁজো|খুঁজুন|খুঁজে|সার্চ|ফজিলত", bare: true },
  { to: page("search"), need: "সার্চ|খোঁজ|খোঁজার|খুঁজুন|সার্চের + পাতা|পেজ|অপশন|বক্স|ঘর|খোলো|খুলুন", may: "দাও|যাও" },
  { to: page("search"), need: "খোঁজো|খুঁজো|খুঁজুন|খোঁজ|সার্চ|সার্চ করো|খুঁজব|খুঁজতে চাই|search|search page|find something", may: "কিছু|একটা|আমি|i|want|to|something|open|the", weight: 0.9 },

  { to: "bookmarks", need: "bookmarks|bookmark|saved verses|saved|bookmarked", may: `${OPEN_EN}|my|all|the|list|of|me`, not: "this|it|add|save", bare: true },
  { to: "bookmark.this", need: "bookmark this|bookmark it|save this|add a bookmark|add bookmark|add to bookmarks|bookmark this verse|bookmark the verse|bookmark this ayah|save this verse|save it", may: "please|verse|ayah|the", not: "show|open|my|list" },
  { to: page("hadith"), need: "hadith|hadiths|ahadith", may: `${OPEN_EN}|page|books|collections|library|the|section|read`, not: "@num|about|on|regarding|search|find|virtue|virtues", bare: true },

  /* ── কিবলা, তারিখ ও রোজা ── */
  { to: "qibla", need: "কিবলা|কেবলা|ক্বিবলা|qibla|kibla", may: "কোন দিকে|কোনদিকে|কোন দিক|কোনদিক|দিক|দিকে|দিকটা|কোথায়|কোনখানে|দেখাও|বলো|বলুন|জানাও|এখানে|এখান থেকে|নামাজের|খুঁজে দাও", not: "খোলো|খুলুন|খোল|পাতা|পেজ|কম্পাস", bare: true },
  { to: page("qibla"), need: "কিবলা|কেবলা|ক্বিবলা + খোলো|খুলুন|খোল|পাতা|পেজ|কম্পাস", may: "এর|দেখাও" },
  { to: "qibla", need: "কাবা|কাবা শরীফ|কাবাঘর|কাবা ঘর|মক্কা|মক্কা শরীফ + কোন দিকে|কোনদিকে|কোন দিক|কোনদিক|কোথায়|দিকে|দিক", may: "শরীফ|এখান থেকে|এখানে|বলো|বলুন|দেখাও|ঘর" },
  { to: "qibla", need: "কোন দিকে|কোনদিকে|কোন দিক + মুখ করে|ফিরে|দাঁড়িয়ে + নামাজ|সালাত", may: "পড়ব|পড়তে হবে|পড়বো|পড়ি|হবে" },
  { to: "date.today", need: "তারিখ|তারিখটা|ডেট + আজ|আজকে|আজকের|কত|কী|কি|কোন", may: "আজ|কত|কী|বলো|জানাও|দেখাও|ইংরেজি|এখন", not: "হিজরি|হিজরী|আরবি|আরবী|চান্দ্র|ইসলামি|ইসলামী|বাংলা|বঙ্গাব্দ|রমজান" },
  { to: "date.today", need: "আজ|আজকে + কী|কি|কোন + বার|বারটা", may: "বলো" },
  { to: "date.hijri", need: "হিজরি|হিজরী|আরবি|আরবী|চান্দ্র|চাঁদের|ইসলামি|ইসলামী + তারিখ|মাস|সন|সাল|ডেট", may: "আজ|আজকে|আজকের|কত|কী|কি|কোন|বলো|দেখাও|চলছে|এখন" },
  { to: "date.bangla", need: "বাংলা|বঙ্গাব্দ + তারিখ|মাস|সন|সাল|ডেট", may: "আজ|আজকে|আজকের|কত|কী|কি|কোন|বলো|দেখাও|চলছে|এখন" },
  { to: "fast.sehri", need: "সাহরি|সেহরি|সাহরী|সেহেরি|সেহরী|সাহুর", may: `${WHEN}|শেষ|শেষ হবে|শেষ সময়|আজ|আজকে|কাল|আগামীকাল|খাওয়া|খাওয়ার|বলো|কী`, not: `${REMIND}|দোয়া|দুআ|@deed`, bare: true },
  { to: "fast.iftar", need: "ইফতার|ইফতারি|এফতার", may: `${WHEN}|আজ|আজকে|আজকের|কাল|বলো|কী|হবে|বাকি|আর কত`, not: `${REMIND}|দোয়া|দুআ`, bare: true },
  { to: "fast.next", need: "পরের|পরবর্তী|সামনের|আগামী|এরপরের + রোজা|রোযা|সিয়াম", may: "নফল|সুন্নত|সুন্নাত|কবে|কখন|কোন দিন|কোনদিন|বলো|দেখাও|কী", not: `রমজান|রমযান|${REMIND}` },
  { to: "fast.next", need: "নফল|সুন্নত|সুন্নাত + রোজা|রোযা + কবে|কখন|কোন দিন|কোনদিন", may: "বলো" },
  { to: "fast.next", need: "সোমবার|সোমবারের|বৃহস্পতিবার|বৃহস্পতিবারের|আইয়ামে বীয|আইয়ামে বীজ|আইয়ামে বীযের|আইয়ামে বীজের|আরাফার|আশুরার|শাওয়ালের|শাওয়াল + রোজা|রোযা", may: "কবে|কখন|কোন দিন|পরের|বলো|দেখাও|আগামী", not: REMIND },
  { to: "ramadan.left", need: "রমজান|রমযান|রামাদান|রামজান + বাকি|আর কত|কত দিন|কতদিন|কবে|কখন|শুরু|আসতে|আসবে|দিন বাকি", may: "আর|কত|দিন|হবে|বাকি|আছে|শুরু হবে|বলো", not: `${REMIND}|পাতা|খোলো|খতম` },
  { to: "ramadan.left", need: "রোজা|রোযা + কবে থেকে|কবে শুরু|শুরু কবে|শুরু হবে|শুরু|আর কত দিন|আর কতদিন|কত দিন বাকি|কতদিন বাকি|দিন বাকি", may: "রমজানের|কবে|এবার|এ বছর", not: `নফল|সুন্নত|সুন্নাত|পরের|সামনের|সোমবার|বৃহস্পতিবার|${REMIND}|কাযা`, weight: 0.9 },
  { to: page("ramadan"), need: "রমজান|রমযান|রামাদান + পাতা|পেজ|খোলো|খুলুন|ক্যালেন্ডার|সময়সূচি", may: "এর|দেখাও" },
  { to: page("ramadan"), need: "রমজান|রমযান|রামাদান|ramadan|ramzan", may: `${OPEN}|${OPEN_EN}`, not: `${REMIND}|রোজা|বাকি|কত|কবে|days|left|when|how`, bare: true, weight: 0.95 },

  { to: "qibla", need: "qibla|kibla|qiblah|kiblah", may: "which|way|is|the|where|direction|find|show|me|facing|tell|what", not: "open|page|compass", bare: true },
  { to: page("qibla"), need: "qibla|kibla|qiblah + open|page|compass", may: "the|show" },
  { to: "qibla", need: "kaaba|kaba|kabah|mecca|makkah + direction|which way|where|facing", may: "which|is|the|in|what|of|from|here|to|face" },
  { to: "date.today", need: "date|day + today|today's|todays|what|whats|what's|current", may: "is|it|the|tell|me|what|today", not: "hijri|islamic|arabic|lunar|bangla|bengali|ramadan|fast" },
  { to: "date.hijri", need: "hijri|islamic|arabic|lunar|hijra + date|month|year|calendar", may: "today|today's|what|is|the|it|current|tell|me" },
  { to: "date.bangla", need: "bangla|bengali|bangladeshi + date|month|year|calendar", may: "today|today's|what|is|the|it|current|tell|me" },
  { to: "fast.sehri", need: "sehri|suhoor|sahur|suhur|sehr|sehar", may: "when|time|end|ends|last|is|the|till|until|today|tomorrow|what|does|over", not: `${REMIND}|dua`, bare: true },
  { to: "fast.iftar", need: "iftar|iftaar|iftari", may: "when|time|is|the|today|what|until|how|long|left|tonight", not: `${REMIND}|dua`, bare: true },
  { to: "fast.iftar", need: "when|what time|how long + break my fast|break the fast|break our fast|open my fast|open the fast", may: "do|does|i|we|should|can|is|it|today|until|till" },
  { to: "fast.next", need: "next|upcoming|coming + fast|fasting|voluntary fast|sunnah fast|nafl fast|fasting day", may: "when|is|the|my|voluntary|sunnah|nafl|day|what", not: `ramadan|${REMIND}` },
  { to: "ramadan.left", need: "ramadan|ramzan|ramadhan + how many days|how long|days left|when|until|till|left|start|starts|begin|begins|countdown|coming|away", may: "is|does|the|it|until|days|many|how|to", not: "page|open" },
  { to: page("ramadan"), need: "ramadan|ramzan + page|open|calendar|timetable|schedule", may: "the|show" },

  /* ── খতম ও কাযা ── */
  { to: "khatm.today", need: "আজ|আজকে|আজকের + পারা|অংশ|খতম|খতমের অংশ|কতটুকু|কত টুকু|পড়া", may: "কত|কী|কি|কোন|কোনটা|পড়তে হবে|পড়ব|পড়বো|পড়তে|হবে|বলো|দেখাও|কুরআন|তিলাওয়াত", not: `${DONE}|শেষ|হয়েছে|হয়ে গেছে|হয়নি|শুরু|নামাজ|@prayer` },
  { to: "khatm.done", need: `আজ|আজকে|আজকের + পারা|অংশ|খতম|খতমের অংশ|তিলাওয়াত|পড়া + ${DONE}|শেষ|হয়ে গেছে|হয়েছে|সম্পন্ন|শেষ হয়েছে`, may: "কুরআন|আলহামদুলিল্লাহ|টুকু|টা", not: `${NEG}|কত|শুরু|গতকাল`, past: true },
  { to: khatm, need: "খতম|খতমের|কুরআন খতম|খতমে কুরআন + শুরু|শুরু করো|শুরু করব|শুরু করতে চাই|নতুন|আরম্ভ|শুরু করে দাও", may: "@days|দিনে|দিনের মধ্যে|মধ্যে|করো|দাও|পরিকল্পনা|প্ল্যান|একটা|আবার|আজ থেকে|থেকে|কুরআন", not: "শেষ|হয়েছে|করেছি|করেছিলাম|করলাম|করছি|চলছে|হয়েছিল" },
  { to: khatm, need: "@days + কুরআন|খতম + শেষ করতে চাই|শেষ করব|শেষ করবো|খতম করব|খতম করতে চাই|পড়ে শেষ করব", may: "পুরো|মধ্যে|দিনে", weight: 0.9 },
  { to: page("khatm"), need: "খতম|খতমের + পরিকল্পনা|প্ল্যান|পাতা|পেজ|খোলো|দেখাও|হিসাব|অবস্থা", may: OPEN, not: "শুরু|নতুন|আরম্ভ|@days|আজ|আজকের|আজকে" },
  { to: page("khatm"), need: "খতম|খতমের পরিকল্পনা", may: OPEN, not: "শুরু|নতুন|আরম্ভ|@days|আজ|আজকের|আজকে", bare: true, weight: 0.95 },
  { to: madeUp, need: `${QADA} + @qada + ${DONE}|রেখেছি|রাখলাম|রাখা হয়েছে|শোধ করেছি|পূরণ করেছি|করেছি|করলাম|দিয়েছি`, may: `একটা|এক|${PRAYER}|রোজা|আজ|আলহামদুলিল্লাহ|@num`, not: NEG, past: true },
  { to: madeUp, need: `${QADA} + @qada + কমাও|কমিয়ে দাও|কমান|এক কমাও|বিয়োগ করো`, may: "থেকে|একটা|এক|@num" },
  { to: page("qada"), need: `${QADA} + ${DONE}|রেখেছি|শোধ করেছি|করেছি`, may: "একটা|এক|@num|আজ", not: `@qada|${NEG}`, past: true, weight: 0.9 },
  { to: page("qada"), need: `${QADA}|কাযার + হিসাব|পাতা|পেজ|খোলো|দেখাও|কত|কতগুলো|কয়টা|বাকি|সংখ্যা|তালিকা|লিস্ট`, may: `${PRAYER}|রোজা|আমার|আছে|মোট|কত বাকি|@qada`, not: `${QADA_SET}|${DONE}|কমাও` },
  { to: page("qada"), need: QADA, may: OPEN, not: `${QADA_SET}|${DONE}|কমাও`, bare: true, weight: 0.95 },

  { to: "khatm.today", need: "today|today's|todays + portion|reading|juz|para|part|khatm|quran", may: "how|much|what|is|should|i|read|the|my|which|show|me|for", not: `done|finished|completed|${DONE_EN}|start|prayer|prayers|date|hijri|i've|have read` },
  { to: "khatm.today", need: "how much + read|recite|reading + today", may: "should|i|do|the|quran|have|to|need" },
  { to: "khatm.done", need: "today|today's|todays + portion|reading|juz|part|khatm|quran + done|finished|completed|read|complete", may: "i|i've|have|is|the|my|mark|as|it|already", not: `${NEG_EN}|how|much|what|start`, past: true },
  { to: khatm, need: "khatm|khatam|khatma|complete the quran|finish the quran|completion + start|begin|new|set up", may: "@days|in|days|a|the|quran|reading|within|over|to|i|want|plan", not: "done|finished" },
  { to: khatm, need: "@days + finish the quran|complete the quran|finish quran|complete quran|read the whole quran|khatm|khatam", may: "i|want|to|in|within|over|a|the|plan|would|like", not: "done|finished|completed|today", weight: 0.9 },
  { to: page("khatm"), need: "khatm|khatam + plan|page|open|show|progress", may: "my|the", not: "start|begin|new|@days|today" },
  { to: madeUp, need: "made up|i made up|have made up|i've made up + @qada", may: `i|a|one|prayer|have|just|the|of|my|fast|today|${QADA_EN}|missed`, not: `${NEG_EN}|${OTHERS_EN}`, past: true },
  { to: madeUp, need: `${QADA_EN} + @qada + prayed|did|completed|offered|made up|performed|done|kept`, may: "i|a|one|prayer|have|just|the|of|my|today", not: `${NEG_EN}|${OTHERS_EN}`, past: true },
  { to: page("qada"), need: `${QADA_EN} + how many|left|remaining|count|total|page|open|show|list|balance`, may: "my|the|are|is|prayers|do|i|have|missed", not: QADA_SET_EN },

  /* ── রিমাইন্ডার ও সেটিংস ── */
  { to: pause, need: `${REMIND} + ${OFF_SAID}|${OFF_EN}`, may: `@days|@all|${PRAYER}|নামাজের|জন্য|পর্যন্ত|দিন|একটু|কিছুদিন|কয়েক দিন|কিছু দিন|আপাতত|এখন|for|the|prayer|prayers|my|a|while|today|until|some`, not: "@deed|@prayer|@owner|চালু|অন|আবার|on|resume|back" },
  { to: pause, need: `${REMIND} + ${DONT_SEND}`, may: `@days|@all|${PRAYER}|নামাজের|জন্য|পর্যন্ত|দিন|একটু|কিছুদিন|কয়েক দিন|কিছু দিন|আপাতত|এখন|আর`, not: `@deed|@prayer|@owner|চালু|অন|${NOT_DONT}` },
  { to: pause, need: "no + reminders|reminder|notifications|alerts + today|for today|@days", may: "please|for|the", not: "@deed|@prayer|@owner", weight: 0.9 },
  { to: pause, need: "বিরতি|ছুটি + @days", may: "দাও|নাও|রিমাইন্ডার|নামাজের|সব|জন্য|এর", weight: 0.85 },
  { to: pause, need: `আযান|আজান + ${OFF_SAID}`, may: "@days|@all|জন্য|পর্যন্ত|দিন|সব|নামাজের", not: "@deed|চালু|অন|আবার|@prayer", weight: 0.8 },
  { to: pause, need: `আযান|আজান + ${DONT_SEND}`, may: "@days|@all|জন্য|পর্যন্ত|দিন|সব|নামাজের|আর", not: `@deed|চালু|অন|@prayer|${NOT_DONT}`, weight: 0.8 },
  { to: "reminders.resume", need: `${REMIND} + আবার চালু|চালু করো|চালু করুন|চালু করে দাও|অন করো|ফিরিয়ে আনো|ফিরিয়ে দাও|আবার শুরু|শুরু করো|চালু|অন|আবার দাও|আবার দিও|${ON_EN}`, may: "আবার|সব|নামাজের|এখন|থেকে|turn|the|my|all|prayer|again|back|please", not: "@deed|@prayer|@owner|বন্ধ|অফ|@days|off|pause|stop|mute" },
  { to: "reminders.resume", need: "বিরতি + শেষ করো|শেষ|তুলে দাও|তুলে নাও|বাতিল করো|বন্ধ করো|উঠিয়ে দাও", may: "রিমাইন্ডারের|এখনই" },
  { to: "reminders.resume", need: `আবার + ${REMIND} + দাও|দিও|দিয়ো|দিন|চালু|পাঠাও`, may: "সব|নামাজের|এখন থেকে", not: "@deed|@prayer|@owner|বন্ধ|অফ|@days" },
  // one prayer's reminder ("ফজরের রিমাইন্ডার বন্ধ করো") is set on the settings page, as is one the app may not have
  { to: page("amal"), need: `@prayer + ${REMIND} + ${OFF_SAID}|${DONT_SEND}|${OFF_EN}|${ON}|${ON_EN}`, may: "@days|@all|শুধু|শুধুমাত্র|জন্য|আজ|আজকের|only|the|for|my|today", not: "@deed", weight: 0.9 },
  { to: page("amal"), need: `@owner + ${REMIND} + ${OFF_SAID}|${DONT_SEND}|${OFF_EN}|${ON}|${ON_EN}`, may: "@days|@all|শুধু|জন্য|আজ|আজকের|only|the|for|my|today", not: "@deed|@prayer", weight: 0.7 },
  { to: "reminders.resume", need: "end|cancel|stop|remove|lift + pause|the pause", may: "the|reminder|reminders" },
  { to: "reminders.next", need: `পরের|পরবর্তী|সামনের|আগামী|next|upcoming|coming + ${REMIND}`, may: `${WHEN}|কোনটা|কী|কি|বলো|দেখাও|আসবে|গুলো|কোনগুলো|নামাজের|when|is|the|what|my|show|me` },
  { to: deedOff, need: `@deed + ${REMIND} + ${OFF_SAID}|${OFF_EN}`, may: "সব|আপাতত|এখন|the|for|my", not: "চালু|অন|on" },
  { to: deedOff, need: `@deed + ${REMIND} + ${DONT_SEND}`, may: "সব|আপাতত|এখন|আর", not: `চালু|অন|${NOT_DONT}` },
  { to: deedOn, need: `@deed + ${REMIND} + ${ON}|${ON_EN}`, may: "আবার|the|for|my|set", not: `${OFF}|না|নাহ|off|stop|pause|mute|disable` },
  { to: deedOn, need: "@deed + মনে করিয়ে দিও|মনে করিয়ে দিয়ো|মনে করিয়ে দাও|মনে করিয়ে দেবে|স্মরণ করিয়ে দিও|জাগিয়ে দিও|জাগিয়ে দিয়ো|জাগিয়ে দেবে|জাগিয়ে দাও|ঘুম থেকে তুলে দিও|remind me|remind|wake me|wake me up", may: "কথা|আমাকে|about|to|of|for|do", not: "না|not|don't|dont|stop" },
  { to: { id: "text.size", which: "bn", step: 1 }, need: "লেখা|লেখাগুলো|অক্ষর|ফন্ট|টেক্সট + বড় করো|বড় করুন|বড় করেন|বড় কর|বাড়াও|বাড়িয়ে দাও|বড় করে দাও|বড় করে দিন", may: "আরো|আরও|একটু|আরেকটু|অনেক|সাইজ|আকার|বাংলা", not: "আরবি|আরবী|ছোট|কমাও" },
  { to: { id: "text.size", which: "bn", step: 1 }, need: "লেখা|লেখাগুলো|অক্ষর|ফন্ট|টেক্সট + বড়", may: "আরো|আরও|একটু|আরেকটু|সাইজ|আকার|বাংলা", not: "আরবি|আরবী|ছোট|কমাও|অনেক|খুব|বেশি|বেশী|হয়ে গেছে|হয়ে গেল|লাগছে|লাগে|দেখি|দেখাচ্ছে|দেখায়", weight: 0.75 },
  { to: { id: "text.size", which: "bn", step: -1 }, need: "লেখা|লেখাগুলো|অক্ষর|ফন্ট|টেক্সট + ছোট করো|ছোট করুন|ছোট করেন|ছোট কর|কমাও|কমিয়ে দাও|ছোট করে দাও|ছোট করে দিন", may: "আরো|আরও|একটু|আরেকটু|অনেক|সাইজ|আকার|বাংলা", not: "আরবি|আরবী|বড়|বাড়াও" },
  { to: { id: "text.size", which: "bn", step: -1 }, need: "লেখা|লেখাগুলো|অক্ষর|ফন্ট|টেক্সট + ছোট", may: "আরো|আরও|একটু|আরেকটু|সাইজ|আকার|বাংলা", not: "আরবি|আরবী|বড়|বাড়াও|অনেক|খুব|বেশি|বেশী|হয়ে গেছে|হয়ে গেল|লাগছে|লাগে|দেখি|দেখাচ্ছে|দেখায়", weight: 0.75 },
  { to: { id: "text.size", which: "ar", step: 1 }, need: "আরবি|আরবী + বড়|বাড়াও|বড় করো|বড় করুন|বড় করেন|বড় করে দাও|বাড়িয়ে দাও", may: "লেখা|অক্ষর|ফন্ট|টেক্সট|আরো|একটু|আকার|সাইজ|করো|দাও", not: "ছোট|কমাও|তারিখ|মাস|অনেক|খুব|বেশি|বেশী|হয়ে গেছে|হয়ে গেল|লাগছে|লাগে|দেখি|দেখাচ্ছে|দেখায়" },
  { to: { id: "text.size", which: "ar", step: -1 }, need: "আরবি|আরবী + ছোট|কমাও|ছোট করো|ছোট করুন|ছোট করেন|ছোট করে দাও|কমিয়ে দাও", may: "লেখা|অক্ষর|ফন্ট|টেক্সট|আরো|একটু|আকার|সাইজ|করো|দাও", not: "বড়|বাড়াও|তারিখ|মাস|অনেক|খুব|বেশি|বেশী|হয়ে গেছে|হয়ে গেল|লাগছে|লাগে|দেখি|দেখাচ্ছে|দেখায়" },
  { to: { id: "text.size", which: "bn", step: 1 }, need: "বড় করো|বড় করুন|বড় করে দাও|জুম|জুম করো", may: "একটু|সব", weight: 0.7 },
  { to: { id: "theme", theme: "dark" }, need: "অন্ধকার|ডার্ক|কালো|রাতের + রং|রঙ|থিম|মোড|মোডে", may: "করো|চালু করো|দাও|করে দাও|চালু|অ্যাপ|অ্যাপের" },
  { to: { id: "theme", theme: "light" }, need: "আলো|আলোর|লাইট|সাদা|দিনের|উজ্জ্বল + রং|রঙ|থিম|মোড|মোডে", may: "করো|চালু করো|দাও|করে দাও|চালু|অ্যাপ|অ্যাপের" },
  { to: { id: "theme", theme: "dark" }, need: "নাইট মোড|অন্ধকার করো|অন্ধকার করে দাও", may: "চালু|করো", weight: 0.95 },

  { to: { id: "text.size", which: "bn", step: 1 }, need: "text|font|letters|writing|words + bigger|larger|increase|big|large|zoom in|up", may: "make|the|size|a|bit|more|please|font", not: "too|so|very|arabic|smaller|decrease|reduce|small" },
  { to: { id: "text.size", which: "bn", step: -1 }, need: "text|font|letters|writing|words + smaller|decrease|reduce|small|zoom out|down", may: "make|the|size|a|bit|more|please|font", not: "too|so|very|arabic|bigger|larger|increase|big" },
  { to: { id: "text.size", which: "ar", step: 1 }, need: "arabic + bigger|larger|increase|big|large|up", may: "make|the|size|text|font|letters|script|a|bit|more|please", not: "too|so|very|smaller|decrease|reduce|small|date|month" },
  { to: { id: "text.size", which: "ar", step: -1 }, need: "arabic + smaller|decrease|reduce|small|down", may: "make|the|size|text|font|letters|script|a|bit|more|please", not: "too|so|very|bigger|larger|increase|big|date|month" },
  { to: { id: "text.size", which: "bn", step: 1 }, need: "zoom in|enlarge|bigger|larger", may: "a|bit|please|make|it", weight: 0.7 },
  { to: { id: "theme", theme: "dark" }, need: "dark|night|black + mode|theme|colors|colours|color|colour|screen", may: "turn|on|switch|to|use|the|enable|make|it", not: "too|so|very" },
  { to: { id: "theme", theme: "light" }, need: "light|day|white|bright + mode|theme|colors|colours|color|colour|screen", may: "turn|on|switch|to|use|the|enable|make|it", not: "too|so|very" },

  /* ── পাতা খোলা ── */
  { to: page("home"), need: "হোম|হোমে|হোম পেজ|হোমপেজ|প্রথম পাতা|প্রথম পাতায়|মূল পাতা|মূল পাতায়|শুরুর পাতা|আজ পাতা|আজকের পাতা", may: `${OPEN}|ফিরে যাও|ফেরো|ফিরে চলো`, bare: true },
  { to: page("quran"), need: "কুরআন|কোরআন|কুরান|কুরআন শরীফ|কোরআন শরীফ|কুরআন মাজিদ|কালাম পাক|কালামে পাক|আল্লাহর কালাম|কালামুল্লাহ", may: `${OPEN}|পাতা|সূরার তালিকা|সূরাগুলো|তালিকা|পড়ব|পড়তে চাই`, not: `@surah|@para|${REMIND}|খতম|দোয়া|তিলাওয়াত|${LISTEN}|আজ|আজকে|আজকের|অর্থ|কতটুকু`, bare: true },
  { to: page("amal"), need: "সেটিংস|সেটিং|সেটিংসে|সেটিংস পাতা|সেটিংসের পাতা|আমল পাতা|আমলের পাতা|আমলের তালিকা|আমলগুলো", may: `${OPEN}|যাও`, bare: true },
  { to: page("amal"), need: "আমল", may: OPEN, not: "সকাল|সন্ধ্যা|বিকেল|ভোর|রাত|নামাজের পরের|নামাজের পরে|যিকির", bare: true, weight: 0.9 },
  { to: page("dua"), need: "দোয়া|দুআ|দোআ|দোয়াগুলো|দোয়ার পাতা|দোয়া ও যিকির|দোয়া আর যিকির|দোয়া যিকির", may: `${OPEN}|পাতা|সব|তালিকা|বই|পড়ব`, not: "@occasion|সকাল|সন্ধ্যা|বিকেল|কুরআনের|কোরআনের|কুরআনি|রাব্বানা|নামাজের পরের|খোঁজো|খুঁজুন|নিয়ে|সম্পর্কে", bare: true },
  { to: page("quranDuas"), need: "কুরআনের|কোরআনের|কুরআনি|কোরআনি|কুরআনী|রাব্বানা + দোয়া|দোয়াগুলো|দুআ|দোয়াসমূহ", may: `${OPEN}|পাতা|সব` },
  { to: page("about"), need: "অ্যাপ|এপ|অ্যাপের|তাযকিরাহ|তাজকিরা + সম্পর্কে|সম্বন্ধে|তথ্য|পরিচিতি|ভার্সন|সংস্করণ|বিস্তারিত", may: `${OPEN}|পাতা|জানতে চাই` },
  { to: page("privacy"), need: "গোপনীয়তা|গোপনীয়তার নীতি|প্রাইভেসি|প্রাইভেসি পলিসি|গোপনীয়তা নীতি", may: `${OPEN}|পাতা`, bare: true },
  { to: page("status"), need: "সব ঠিক আছে|সবকিছু ঠিক আছে|সব ঠিকঠাক|সব কিছু ঠিক আছে + কি না|কিনা|কি|কী|তো|দেখাও|চেক|চেক করো|খোলো|দেখো|জানাও|বলো", may: `অ্যাপের|অ্যাপ|ফোনের|${REMIND}`, bare: true },
  { to: page("status"), need: "স্ট্যাটাস|অবস্থার পাতা", may: `দেখাও|চেক|চেক করো|খোলো|অ্যাপের|অ্যাপ|ফোনের|${REMIND}`, bare: true },
  { to: page("status"), need: `${REMIND} + আসছে না|আসে না|আসেনা|আসছেনা|বাজছে না|বাজে না|কাজ করছে না|কাজ করে না|পাচ্ছি না|পাই না|আসেনি|দেখাচ্ছে না|বন্ধ হয়ে গেছে`, may: "কেন|আমার|ফোনে|নামাজের|এখন|কোনো" },

  { to: page("home"), need: "home|home page|home screen|main page|main screen|start page|go home", may: `${OPEN_EN}|back|to|go|the`, bare: true },
  { to: page("quran"), need: "quran|koran|holy quran", may: `${OPEN_EN}|surah list|list|page|surahs|read|the`, not: `@surah|@para|${REMIND}|khatm|dua|duas|today|today's|recitation|${LISTEN_EN}|meaning|much`, bare: true },
  { to: page("amal"), need: "settings|setting|preferences|amal page", may: `${OPEN_EN}|the|app`, bare: true },
  { to: page("dua"), need: "duas|dua|supplications|duas and dhikr|dua page", may: `${OPEN_EN}|page|list|all|the|my`, not: "@occasion|morning|evening|quranic|quran|from|rabbana|after|about|search", bare: true },
  { to: page("quranDuas"), need: "quranic|quran|rabbana|from the quran + duas|dua|supplications", may: `${OPEN_EN}|the|page` },
  { to: page("search"), need: "search page|search screen|open search|go to search", may: "the" },
  { to: page("about"), need: "about + app|the app|tazkirah|this app", may: OPEN_EN },
  { to: page("about"), need: "app info|app version|version", may: `${OPEN_EN}|the|what|is`, weight: 0.9 },
  { to: page("privacy"), need: "privacy|privacy policy|data policy", may: `${OPEN_EN}|the|page`, bare: true },
  { to: page("status"), need: "status|check status|is everything ok|is everything okay|is everything working|everything okay|system status|health check", may: `${OPEN_EN}|the|app|show|me`, bare: true },
  { to: page("status"), need: `${REMIND} + not working|not coming|not showing|stopped|don't come|dont come|aren't coming|arent coming|not arriving|didn't come|not getting|isn't working`, may: "my|why|are|the|i'm|i|am|is" },

  /* ── সাহায্য ── */
  { to: "help", need: "কী কী বলা যায়|কি কি বলা যায়|কী বলা যায়|কি বলা যায়|কী বলতে পারি|কি বলতে পারি|কী কী বলতে পারি|কী কী করতে পারো|কী কী পারো|কী বলব|কি বলব|সাহায্য|হেল্প|কমান্ড|কমান্ডগুলো|ভয়েস কমান্ড|কিভাবে বলব|কীভাবে ব্যবহার করব|ব্যবহারের নিয়ম", may: "দাও|করো|লাগবে|চাই|দেখাও|কী|আমি|তুমি|কী কী|তালিকা|আমাকে" },
  { to: "help", need: "help|what can i say|what can you do|what do you do|commands|voice commands|how does this work|how do i use this|what can i ask|list of commands", may: "me|please|show|the|i|need|with" },

  /* ── কখনো ভয়েসে নয় ── */
  { to: { id: "never", what: "erase" }, need: "সব|সমস্ত|সকল|পুরো|সবকিছু|সব কিছু|সব তথ্য|সব ডাটা|সব ডেটা|তথ্য|ডাটা|ডেটা|অ্যাপ + মুছে দাও|মুছে ফেলো|মুছে ফেল|মুছে দিন|মুছে ফেলুন|মুছো|মুছুন|মুছে|ডিলিট|ডিলিট করো|ডিলিট করে দাও|রিসেট|রিসেট করো|রিসেট করে দাও|ক্লিয়ার করো|পরিষ্কার করো", may: "আমার|অ্যাপের|অ্যাপ|দাও", not: `টিক|${QADA}|বুকমার্ক` },
  { to: { id: "never", what: "restore" }, need: "ব্যাকআপ|ব্যাক আপ|ব্যাকাপ + ফেরাও|ফিরিয়ে আনো|ফেরত আনো|ফিরিয়ে দাও|রিস্টোর|রিস্টোর করো|থেকে ফেরাও|লোড করো", may: "থেকে|আমার|পুরনো|আগের|তথ্য" },
  { to: { id: "never", what: "restore" }, need: "রিস্টোর|রিস্টোর করো", may: "আমার|ডাটা|তথ্য" },
  { to: { id: "never", what: "qadaTotals" }, need: `${QADA}|কাযার + ${QADA_SET}`, may: "@num|@qada|মোট|সংখ্যা|টা|আমার|নামাজ|রোজা" },
  { to: { id: "never", what: "method" }, need: "পদ্ধতি|হিসাবের পদ্ধতি|হিসাব পদ্ধতি|ক্যালকুলেশন|মেথড|নিয়ম + বদলাও|বদলে দাও|পাল্টাও|পাল্টে দাও|বদল করো|পরিবর্তন করো|পরিবর্তন|চেঞ্জ|চেঞ্জ করো|ঠিক করো", may: `${PRAYER}|নামাজের সময়ের|সময়ের|সময়|হিসাবের|হিসাব`, not: "মাযহাব|মাজহাব|হানাফি|শাফেয়ী" },
  { to: { id: "never", what: "method" }, need: "করাচি|উম্মুল কুরা|মিশরীয়|ইসনা|মুসলিম ওয়ার্ল্ড লীগ + পদ্ধতি|করো|দাও|মতে|অনুযায়ী|বদলাও|চালু করো", may: "হিসাব|সময়|নামাজের" },
  { to: { id: "never", what: "madhab" }, need: "মাযহাব|মাজহাব|হানাফি|হানাফী|শাফেয়ী|শাফেয়ি|শাফিঈ|শাফেঈ|মালিকি|হাম্বলি + বদলাও|বদলে দাও|পাল্টাও|পাল্টে দাও|বদল করো|পরিবর্তন করো|পরিবর্তন|চেঞ্জ|করো|করে দাও|চালু করো|মতে|অনুযায়ী|সেট করো", may: "আসরের|আসর|হিসাব|সময়|আমার" },
  { to: { id: "never", what: "share" }, need: "শেয়ার|শেয়ার করো|শেয়ার করুন|শেয়ার করে দাও|পাঠিয়ে দাও|পাঠাও|ফরোয়ার্ড করো|ফরওয়ার্ড", may: "এটা|এটি|এই|আয়াত|আয়াতটা|হাদিস|হাদিসটা|দোয়া|দোয়াটা|হোয়াটসঅ্যাপে|ফেসবুকে|মেসেঞ্জারে|কাউকে|বন্ধুকে|সবাইকে|লিংক|লিংকটা|ছবি", not: `${REMIND}|@deed` },

  { to: { id: "never", what: "erase" }, need: "delete|erase|wipe|clear|reset|remove + everything|all data|all my data|the app|my data|data|app data|all", may: "my|the|of|from|app" },
  { to: { id: "never", what: "erase" }, need: "factory reset|reset the app|reset app|start over" },
  { to: { id: "never", what: "restore" }, need: "restore|load|bring back + backup|my backup|from backup|data|my data", may: "the|from|my|a" },
  { to: { id: "never", what: "qadaTotals" }, need: `${QADA_EN} + ${QADA_SET_EN}`, may: "@num|@qada|to|my|total|the|count|as|missed" },
  { to: { id: "never", what: "method" }, need: "change|switch|set|use + calculation method|method|calculation|prayer time method|prayer calculation", may: "the|my|prayer|time|times|to" },
  { to: { id: "never", what: "madhab" }, need: "change|switch|set|use|make|to + madhab|madhhab|hanafi|shafi|shafii|maliki|hanbali|school", may: "the|my|it|asr|for" },
  { to: { id: "never", what: "share" }, need: "share|forward + this|it|verse|ayah|hadith|dua|to|with|on|whatsapp|facebook", may: "the|my|friends|family|someone|please|app" },
];

/* ───────────────────────────── help ───────────────────────────── */

/** Examples for "কী কী বলা যায়": every request but হ্যাঁ and না, as people would say it. */
export const VOICE_HELP: Record<VoiceLang, HelpGroup[]> = {
  bn: [
    {
      title: "নামাজ",
      items: [
        { say: "পরের নামাজ কখন", intent: { id: "prayer.next" } },
        { say: "আজকের নামাজের সময়গুলো বলো", intent: { id: "prayer.today" } },
        { say: "এশা কখন", intent: { id: "prayer.when", prayer: "isha" } },
        { say: "যোহর পড়েছি", intent: { id: "prayer.tick", prayer: "dhuhr" } },
        { say: "আসরের টিক তুলে দাও", intent: { id: "prayer.untick", prayer: "asr" } },
        { say: "নিষিদ্ধ সময় কখন", intent: { id: "prayer.forbidden" } },
        { say: "জুমা কখন", intent: { id: "prayer.jumuah" } },
      ],
    },
    {
      title: "কুরআন",
      items: [
        { say: "সূরা কাহফ খোলো", intent: { id: "quran.open", surah: 18, ayah: null } },
        { say: "সূরা ইয়াসিন শোনাও", intent: { id: "quran.listen", surah: 36, ayah: null } },
        { say: "বাকারা ২৫৫ খোলো", intent: { id: "quran.open", surah: 2, ayah: 255 } },
        { say: "৩০ নম্বর পারা খোলো", intent: { id: "quran.para", para: 30 } },
        { say: "থামো", intent: { id: "quran.pause" } },
        { say: "আবার চালাও", intent: { id: "quran.resume" } },
        { say: "তিলাওয়াত বন্ধ করো", intent: { id: "quran.stop" } },
        { say: "পরের সূরা", intent: { id: "quran.nextSurah" } },
        { say: "আগের সূরা", intent: { id: "quran.prevSurah" } },
        { say: "যেখানে পড়া থেমেছিল", intent: { id: "quran.continue" } },
        { say: "এই আয়াতের অর্থ পড়ে শোনাও", intent: { id: "quran.meaning" } },
        { say: "ক্বারী বদলাও", intent: { id: "quran.reciter" } },
        { say: "আস্তে পড়ো", intent: { id: "quran.slower" } },
        { say: "স্বাভাবিক গতিতে পড়ো", intent: { id: "quran.normalSpeed" } },
      ],
    },
    {
      title: "দোয়া ও যিকির",
      items: [
        { say: "সকালের আমল", intent: { id: "dua.adhkar", time: "morning" } },
        { say: "সন্ধ্যার আমল", intent: { id: "dua.adhkar", time: "evening" } },
        { say: "সফরের দোয়া", intent: { id: "dua.occasion", occasion: "travel" } },
        { say: "ঘুমানোর দোয়া", intent: { id: "dua.occasion", occasion: "sleep" } },
        { say: "নামাজের পরের যিকির", intent: { id: "dua.afterSalah" } },
        { say: "আয়াতুল কুরসি", intent: { id: "dua.kursi" } },
        { say: "তিন কুল", intent: { id: "dua.qul" } },
        { say: "গোনার পর্দা খোলো", intent: { id: "dua.counter" } },
      ],
    },
    {
      title: "খোঁজা ও হাদিস",
      items: [
        { say: "ধৈর্য নিয়ে হাদিস খোঁজো", intent: { id: "search", query: "ধৈর্য" } },
        { say: "বুখারী ১", intent: { id: "hadith.number", query: "বুখারী ১" } },
        { say: "মুসলিম ইফা ১২২৫", intent: { id: "hadith.number", query: "মুসলিম ইফা ১২২৫" } },
        { say: "আমার বুকমার্ক", intent: { id: "bookmarks" } },
        { say: "এটা বুকমার্ক করো", intent: { id: "bookmark.this" } },
      ],
    },
    {
      title: "কিবলা, তারিখ ও রোজা",
      items: [
        { say: "কিবলা কোন দিকে", intent: { id: "qibla" } },
        { say: "আজ কত তারিখ", intent: { id: "date.today" } },
        { say: "আজ হিজরি কত তারিখ", intent: { id: "date.hijri" } },
        { say: "আজ বাংলা কত তারিখ", intent: { id: "date.bangla" } },
        { say: "সাহরি কখন শেষ", intent: { id: "fast.sehri" } },
        { say: "ইফতার কখন", intent: { id: "fast.iftar" } },
        { say: "পরের নফল রোজা কবে", intent: { id: "fast.next" } },
        { say: "রমজান আর কত দিন বাকি", intent: { id: "ramadan.left" } },
      ],
    },
    {
      title: "খতম ও কাযা",
      items: [
        { say: "আজ কত পারা পড়তে হবে", intent: { id: "khatm.today" } },
        { say: "আজকের অংশ পড়া হয়েছে", intent: { id: "khatm.done" } },
        { say: "৩০ দিনে খতম শুরু করো", intent: { id: "khatm.start", days: 30 } },
        { say: "ফজরের একটা কাযা আদায় করেছি", intent: { id: "qada.madeUp", kind: "fajr" } },
        { say: "কাযার হিসাব দেখাও", intent: { id: "open", page: "qada" } },
      ],
    },
    {
      title: "রিমাইন্ডার ও সেটিংস",
      items: [
        { say: "তিন দিন নামাজের রিমাইন্ডার বন্ধ রাখো", intent: { id: "reminders.pause", days: 3, scope: "salah" } },
        { say: "রিমাইন্ডার আবার চালু করো", intent: { id: "reminders.resume" } },
        { say: "পরের রিমাইন্ডার কখন", intent: { id: "reminders.next" } },
        { say: "তাহাজ্জুদের রিমাইন্ডার বন্ধ করো", intent: { id: "reminder.set", deed: "tahajjud", on: false } },
        { say: "লেখা বড় করো", intent: { id: "text.size", which: "bn", step: 1 } },
        { say: "আরবি লেখা ছোট করো", intent: { id: "text.size", which: "ar", step: -1 } },
        { say: "অন্ধকার রং", intent: { id: "theme", theme: "dark" } },
        { say: "আলো রং", intent: { id: "theme", theme: "light" } },
        { say: "সেটিংস খোলো", intent: { id: "open", page: "amal" } },
      ],
    },
    {
      title: "সাহায্য",
      items: [
        { say: "কী কী বলা যায়", intent: { id: "help" } },
        { say: "বাতিল", intent: { id: "cancel" } },
        { say: "সব তথ্য মুছে দাও", intent: { id: "never", what: "erase" } },
      ],
    },
  ],
  en: [
    {
      title: "Prayer",
      items: [
        { say: "When is the next prayer?", intent: { id: "prayer.next" } },
        { say: "Today's prayer times", intent: { id: "prayer.today" } },
        { say: "When is Isha?", intent: { id: "prayer.when", prayer: "isha" } },
        { say: "I prayed Dhuhr", intent: { id: "prayer.tick", prayer: "dhuhr" } },
        { say: "Untick Asr", intent: { id: "prayer.untick", prayer: "asr" } },
        { say: "When are the forbidden times?", intent: { id: "prayer.forbidden" } },
        { say: "When is Jumuah?", intent: { id: "prayer.jumuah" } },
      ],
    },
    {
      title: "Quran",
      items: [
        { say: "Open Surah Kahf", intent: { id: "quran.open", surah: 18, ayah: null } },
        { say: "Play Surah Yasin", intent: { id: "quran.listen", surah: 36, ayah: null } },
        { say: "Open Baqarah 255", intent: { id: "quran.open", surah: 2, ayah: 255 } },
        { say: "Open Juz 30", intent: { id: "quran.para", para: 30 } },
        { say: "Pause", intent: { id: "quran.pause" } },
        { say: "Resume", intent: { id: "quran.resume" } },
        { say: "Stop the recitation", intent: { id: "quran.stop" } },
        { say: "Next surah", intent: { id: "quran.nextSurah" } },
        { say: "Previous surah", intent: { id: "quran.prevSurah" } },
        { say: "Continue reading", intent: { id: "quran.continue" } },
        { say: "Read the meaning of this verse", intent: { id: "quran.meaning" } },
        { say: "Change the reciter", intent: { id: "quran.reciter" } },
        { say: "Read slower", intent: { id: "quran.slower" } },
        { say: "Normal speed", intent: { id: "quran.normalSpeed" } },
      ],
    },
    {
      title: "Duas and dhikr",
      items: [
        { say: "Morning adhkar", intent: { id: "dua.adhkar", time: "morning" } },
        { say: "Evening adhkar", intent: { id: "dua.adhkar", time: "evening" } },
        { say: "Dua for travel", intent: { id: "dua.occasion", occasion: "travel" } },
        { say: "Dua before sleeping", intent: { id: "dua.occasion", occasion: "sleep" } },
        { say: "Dhikr after prayer", intent: { id: "dua.afterSalah" } },
        { say: "Ayatul Kursi", intent: { id: "dua.kursi" } },
        { say: "The three Quls", intent: { id: "dua.qul" } },
        { say: "Open the counter", intent: { id: "dua.counter" } },
      ],
    },
    {
      title: "Search and hadith",
      items: [
        { say: "Find hadith about patience", intent: { id: "search", query: "patience" } },
        { say: "Bukhari 1", intent: { id: "hadith.number", query: "Bukhari 1" } },
        { say: "Bukhari Adhunik 695", intent: { id: "hadith.number", query: "Bukhari Adhunik 695" } },
        { say: "My bookmarks", intent: { id: "bookmarks" } },
        { say: "Bookmark this", intent: { id: "bookmark.this" } },
      ],
    },
    {
      title: "Qibla, dates and fasts",
      items: [
        { say: "Which way is the qibla?", intent: { id: "qibla" } },
        { say: "What is the date today?", intent: { id: "date.today" } },
        { say: "What is the Hijri date?", intent: { id: "date.hijri" } },
        { say: "What is the Bangla date?", intent: { id: "date.bangla" } },
        { say: "When does sehri end?", intent: { id: "fast.sehri" } },
        { say: "When is iftar?", intent: { id: "fast.iftar" } },
        { say: "When is the next voluntary fast?", intent: { id: "fast.next" } },
        { say: "How many days until Ramadan?", intent: { id: "ramadan.left" } },
      ],
    },
    {
      title: "Khatm and qada",
      items: [
        { say: "How much Quran today?", intent: { id: "khatm.today" } },
        { say: "I finished today's portion", intent: { id: "khatm.done" } },
        { say: "Start a khatm in 30 days", intent: { id: "khatm.start", days: 30 } },
        { say: "I made up one Fajr", intent: { id: "qada.madeUp", kind: "fajr" } },
        { say: "Show my qada count", intent: { id: "open", page: "qada" } },
      ],
    },
    {
      title: "Reminders and settings",
      items: [
        { say: "Pause prayer reminders for 3 days", intent: { id: "reminders.pause", days: 3, scope: "salah" } },
        { say: "Turn reminders back on", intent: { id: "reminders.resume" } },
        { say: "When is the next reminder?", intent: { id: "reminders.next" } },
        { say: "Turn off the tahajjud reminder", intent: { id: "reminder.set", deed: "tahajjud", on: false } },
        { say: "Bigger text", intent: { id: "text.size", which: "bn", step: 1 } },
        { say: "Smaller Arabic text", intent: { id: "text.size", which: "ar", step: -1 } },
        { say: "Dark mode", intent: { id: "theme", theme: "dark" } },
        { say: "Light mode", intent: { id: "theme", theme: "light" } },
        { say: "Open settings", intent: { id: "open", page: "amal" } },
      ],
    },
    {
      title: "Help",
      items: [
        { say: "What can I say?", intent: { id: "help" } },
        { say: "Cancel", intent: { id: "cancel" } },
        { say: "Delete all my data", intent: { id: "never", what: "erase" } },
      ],
    },
  ],
};
