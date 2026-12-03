/**
 * Voice control's understanding (src/lib/voice/understand.ts): what was meant from what the phone heard. Every
 * example the help page shows is understood as itself; a corpus of everyday ways of saying each request, in
 * Bengali and English, gives its request and what it carries; things that change something are never taken from
 * a question or from words that only sound like a request; close surah names are asked about; the page and a
 * question waiting are taken into account.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { VOICE_HELP } from "@/lib/voice/catalog";
import { understand } from "@/lib/voice/understand";
import { INTENT_CLASS, type DuaOccasion, type HeardAlt, type Intent, type NeverByVoice, type UnderstandContext, type Understood, type VoiceLang, type VoicePageId } from "@/lib/voice/types";
import type { PrayerName } from "@/content/deeds";
import type { ReciterId } from "@/lib/recitation";

/* ───────────────────────────── shorthands ───────────────────────────── */

type Want = Intent | { choose: Intent[] } | { religious: string } | { search: string } | { none: true };
type Case = [said: string, want: Want];

const bare = (id: "prayer.next" | "prayer.today" | "prayer.forbidden" | "prayer.jumuah" | "quran.pause" | "quran.resume" | "quran.stop" | "quran.nextSurah" | "quran.prevSurah" | "quran.continue" | "quran.meaning" | "quran.reciter" | "quran.slower" | "quran.normalSpeed" | "dua.afterSalah" | "dua.kursi" | "dua.qul" | "dua.counter" | "bookmarks" | "bookmark.this" | "qibla" | "date.today" | "date.hijri" | "date.bangla" | "fast.sehri" | "fast.iftar" | "fast.next" | "ramadan.left" | "khatm.today" | "khatm.done" | "reminders.resume" | "reminders.next" | "help" | "cancel" | "yes" | "no"): Intent => ({ id }) as Intent;
const NEXT = bare("prayer.next");
const TODAY = bare("prayer.today");
const FORBIDDEN = bare("prayer.forbidden");
const JUMUAH = bare("prayer.jumuah");
const PAUSE = bare("quran.pause");
const RESUME = bare("quran.resume");
const STOP = bare("quran.stop");
const NEXT_SURAH = bare("quran.nextSurah");
const PREV_SURAH = bare("quran.prevSurah");
const CONTINUE = bare("quran.continue");
const MEANING = bare("quran.meaning");
const RECITER = bare("quran.reciter");
const SLOWER = bare("quran.slower");
const NORMAL = bare("quran.normalSpeed");
const AFTER_SALAH = bare("dua.afterSalah");
const KURSI = bare("dua.kursi");
const QUL = bare("dua.qul");
const COUNTER = bare("dua.counter");
const BOOKMARKS = bare("bookmarks");
const BOOKMARK_THIS = bare("bookmark.this");
const QIBLA = bare("qibla");
const DATE = bare("date.today");
const HIJRI = bare("date.hijri");
const BANGLA = bare("date.bangla");
const SEHRI = bare("fast.sehri");
const IFTAR = bare("fast.iftar");
const NEXT_FAST = bare("fast.next");
const RAMADAN = bare("ramadan.left");
const KHATM_TODAY = bare("khatm.today");
const KHATM_DONE = bare("khatm.done");
const RESUME_REMINDERS = bare("reminders.resume");
const NEXT_REMINDER = bare("reminders.next");
const HELP = bare("help");
const CANCEL = bare("cancel");
const YES = bare("yes");
const NO = bare("no");

const when = (prayer: PrayerName): Intent => ({ id: "prayer.when", prayer });
/** When the prayer's time runs out ("আসর কখন শেষ"). */
const whenEnds = (prayer: PrayerName): Intent => ({ id: "prayer.when", prayer, end: true });
/** The reciter named ("হুসারির কণ্ঠে"). */
const reciter = (id: ReciterId): Intent => ({ id: "quran.reciter", reciter: id });
const tick = (prayer: PrayerName): Intent => ({ id: "prayer.tick", prayer });
const untick = (prayer: PrayerName): Intent => ({ id: "prayer.untick", prayer });
const open = (surah: number, ayah: number | null = null): Intent => ({ id: "quran.open", surah, ayah });
const listen = (surah: number, ayah: number | null = null): Intent => ({ id: "quran.listen", surah, ayah });
const para = (n: number): Intent => ({ id: "quran.para", para: n });
const adhkar = (time: "morning" | "evening"): Intent => ({ id: "dua.adhkar", time });
const occasion = (o: DuaOccasion): Intent => ({ id: "dua.occasion", occasion: o });
const search = (query: string): Intent => ({ id: "search", query });
const hadith = (query: string): Intent => ({ id: "hadith.number", query });
const page = (p: VoicePageId): Intent => ({ id: "open", page: p });
const khatm = (days: number | null): Intent => ({ id: "khatm.start", days });
const qada = (kind: PrayerName | "fast"): Intent => ({ id: "qada.madeUp", kind });
const pause = (days: number | null, scope: "salah" | "all" = "salah"): Intent => ({ id: "reminders.pause", days, scope });
const reminder = (deed: string, on: boolean): Intent => ({ id: "reminder.set", deed, on });
const text = (which: "bn" | "ar", step: 1 | -1): Intent => ({ id: "text.size", which, step });
const theme = (t: "dark" | "light"): Intent => ({ id: "theme", theme: t });
const never = (what: NeverByVoice): Intent => ({ id: "never", what });
const choose = (...options: Intent[]): Want => ({ choose: options });
const religious = (topic: string): Want => ({ religious: topic });
const lookUp = (query: string): Want => ({ search: query });
const NONE: Want = { none: true };

const ctxOf = (lang: VoiceLang, more: Partial<UnderstandContext> = {}): UnderstandContext => ({ lang, page: "home", surah: null, pending: false, ...more });
const once = (text: string): HeardAlt[] => [{ text, confidence: null }];

const show = (u: Understood) => {
  switch (u.kind) {
    case "intent":
      return JSON.stringify(u.intent);
    case "choose":
      return `choose ${JSON.stringify(u.options)}`;
    case "religious":
      return `religious "${u.topic}"`;
    case "search":
      return `search "${u.query}"`;
    case "none":
      return "none";
  }
};

function fits(u: Understood, want: Want): boolean {
  if ("none" in want) return u.kind === "none";
  if ("choose" in want) return u.kind === "choose" && isDeepStrictEqual(u.options.slice(0, want.choose.length), want.choose);
  if ("religious" in want) return u.kind === "religious" && u.topic === want.religious;
  if ("search" in want && !("id" in want)) return u.kind === "search" && u.query === want.search;
  return u.kind === "intent" && isDeepStrictEqual(u.intent, want);
}

/** Runs the cases; reports how many passed and fails with every miss listed. */
function run(name: string, cases: readonly Case[], ctx: UnderstandContext): void {
  const misses: string[] = [];
  for (const [said, want] of cases) {
    const u = understand(once(said), ctx);
    if (!fits(u, want)) misses.push(`  "${said}"\n     want ${"none" in want ? "none" : JSON.stringify(want)}\n     got  ${show(u)}`);
  }
  console.log(`${name}: ${cases.length - misses.length}/${cases.length} understood`);
  assert.equal(misses.length, 0, `${name}: ${misses.length} not understood:\n${misses.join("\n")}`);
}

/* ───────────────────────────── the help page's examples ───────────────────────────── */

test("every example on the help page is understood as itself", () => {
  for (const lang of ["bn", "en"] as const) {
    const cases: Case[] = VOICE_HELP[lang].flatMap((g) => g.items.map((i): Case => [i.say, i.intent]));
    run(`help (${lang})`, cases, ctxOf(lang));
  }
});

test("the help page covers every request but yes and no", () => {
  for (const lang of ["bn", "en"] as const) {
    const shown = new Set(VOICE_HELP[lang].flatMap((g) => g.items.map((i) => i.intent.id)));
    const missing = Object.keys(INTENT_CLASS).filter((id) => id !== "yes" && id !== "no" && !shown.has(id as Intent["id"]));
    assert.deepEqual(missing, [], `help (${lang}) lacks ${missing.join(", ")}`);
  }
  assert.deepEqual(
    VOICE_HELP.bn.map((g) => g.title),
    ["নামাজ", "কুরআন", "দোয়া ও যিকির", "খোঁজা ও হাদিস", "কিবলা, তারিখ ও রোজা", "খতম ও কাযা", "রিমাইন্ডার ও সেটিংস", "সাহায্য"],
  );
});

/* ───────────────────────────── Bengali ───────────────────────────── */

const BN: Case[] = [
  // নামাজ
  ["পরের নামাজ কখন", NEXT],
  ["পরের নামাজ কয়টায়", NEXT],
  ["পরবর্তী নামাজের সময় কখন", NEXT],
  ["এখন কোন নামাজের ওয়াক্ত", NEXT],
  ["নামাজের আর কত বাকি", NEXT],
  ["আজান কখন দেবে", NEXT],
  ["আজকের নামাজের সময়গুলো বলো", TODAY],
  ["নামাজের সময়সূচি দেখাও", TODAY],
  ["আজ নামাজের সময় কখন কখন", TODAY],
  ["পাঁচ ওয়াক্ত নামাজের সময় বলো", TODAY],
  ["এশা কখন", when("isha")],
  ["আসরের সময় কখন", when("asr")],
  ["মাগরিবের নামাজ কয়টায়", when("maghrib")],
  ["ফজরের ওয়াক্ত কখন শুরু", when("fajr")],
  ["যোহর কখন", when("dhuhr")],
  ["জোহরের সময় কখন শেষ হবে", whenEnds("dhuhr")],
  ["ইশার নামাজ কটায়", when("isha")],
  ["আসর কখন শেষ", whenEnds("asr")],
  ["ফজর কখন", when("fajr")],
  ["মাগরিব কয়টায়", when("maghrib")],
  ["আছরের ওয়াক্ত কখন", when("asr")],
  ["যোহর পড়েছি", tick("dhuhr")],
  ["আসর পড়লাম", tick("asr")],
  ["ফজরের নামাজ পড়েছি", tick("fajr")],
  ["মাগরিব আদায় করেছি", tick("maghrib")],
  ["এশার নামাজ পড়া হয়েছে", tick("isha")],
  ["আলহামদুলিল্লাহ আসর পড়ে ফেলেছি", tick("asr")],
  ["আসরে টিক দাও", tick("asr")],
  ["যোহরের নামাজে টিক দিন", tick("dhuhr")],
  ["জামাতে মাগরিব পড়েছি", tick("maghrib")],
  ["আমি এইমাত্র এশা পড়লাম", tick("isha")],
  ["আসরের টিক তুলে দাও", untick("asr")],
  ["ফজরের টিক সরাও", untick("fajr")],
  ["মাগরিবের টিক মুছে দাও", untick("maghrib")],
  ["নিষিদ্ধ সময় কখন", FORBIDDEN],
  ["নামাজের নিষিদ্ধ সময়গুলো বলো", FORBIDDEN],
  ["মাকরুহ ওয়াক্ত কখন", FORBIDDEN],
  ["কখন নামাজ পড়া যাবে না", FORBIDDEN],
  ["জুমা কখন", JUMUAH],
  ["জুমার নামাজ কয়টায়", JUMUAH],
  ["আজ জুমার খুতবা কখন শুরু", JUMUAH],

  // কুরআন
  ["সূরা কাহফ খোলো", open(18)],
  ["সূরা ইয়াসিন খোলো", open(36)],
  ["বাকারা ২৫৫ খোলো", open(2, 255)],
  ["সূরা মুলক দেখাও", open(67)],
  ["সূরা রহমান খোলো", open(55)],
  ["সূরা বাকারার ২৮৫ নম্বর আয়াত খোলো", open(2, 285)],
  ["সূরা আল ইমরান খোলো", open(3)],
  ["সূরা নিসা", open(4)],
  ["সূরা ফাতিহা", open(1)],
  ["সূরা ইখলাস খোলো", open(112)],
  ["সূরা আর রহমান", open(55)],
  ["সূরা ওয়াকিয়া খোলো", open(56)],
  ["সূরা মারইয়াম খোলো", open(19)],
  ["সূরা ইউসুফ পড়ব", open(12)],
  ["সূরা বাকারার দুইশো পঞ্চান্ন নম্বর আয়াত", open(2, 255)],
  ["ইয়াসীন শরীফ খোলো", open(36)],
  ["সূরা ইয়াসিন শোনাও", listen(36)],
  ["সূরা রহমান শোনাও", listen(55)],
  ["সূরা মুলক তিলাওয়াত করো", listen(67)],
  ["সূরা কাহফ শুনতে চাই", listen(18)],
  ["আয়াতুল কুরসি শোনাও", listen(2, 255)],
  ["সূরা ফাতিহা পড়ে শোনাও", listen(1)],
  ["সূরা বাকারা মিশারি আফাসির কণ্ঠে শোনাও", listen(2)],
  ["৩০ নম্বর পারা খোলো", para(30)],
  ["আমপারা খোলো", para(30)],
  ["প্রথম পারা খোলো", para(1)],
  ["পাঁচ নম্বর পারা দেখাও", para(5)],
  ["শেষ পারা", para(30)],
  ["পারা ১৫", para(15)],
  ["থামো", PAUSE],
  ["একটু থামাও", PAUSE],
  ["পজ করো", PAUSE],
  ["তিলাওয়াত থামাও", PAUSE],
  ["আবার চালাও", RESUME],
  ["চালিয়ে যাও", RESUME],
  ["আবার শুরু করো", RESUME],
  ["তিলাওয়াত বন্ধ করো", STOP],
  ["কুরআন শোনা বন্ধ করো", STOP],
  ["বন্ধ করে দাও", STOP],
  ["পরের সূরা", NEXT_SURAH],
  ["পরের সূরা খোলো", NEXT_SURAH],
  ["আগের সূরা", PREV_SURAH],
  ["আগের সূরায় যাও", PREV_SURAH],
  ["যেখানে পড়া থেমেছিল", CONTINUE],
  ["যেখানে থেমেছিলাম সেখান থেকে পড়ব", CONTINUE],
  ["এই আয়াতের অর্থ পড়ে শোনাও", MEANING],
  ["এই আয়াতের মানে কী", MEANING],
  ["এটার বাংলা অর্থ বলো", MEANING],
  ["ক্বারী বদলাও", RECITER],
  ["অন্য ক্বারীর তিলাওয়াত শোনাও", RECITER],
  ["কারী পরিবর্তন করো", RECITER],
  ["হুসারির কণ্ঠে শোনাও", reciter("husary_muallim")],
  ["মিনশাবির কণ্ঠে", reciter("minshawi_teacher")],
  ["আফাসির কণ্ঠে শোনাও", reciter("alafasy")],
  ["আস্তে পড়ো", SLOWER],
  ["একটু ধীরে পড়ো", SLOWER],
  ["গতি কমাও", SLOWER],
  ["স্বাভাবিক গতিতে পড়ো", NORMAL],
  ["নরমাল স্পিডে চালাও", NORMAL],

  // দোয়া ও যিকির
  ["সকালের আমল", adhkar("morning")],
  ["সন্ধ্যার আমল", adhkar("evening")],
  ["সকালের যিকির খোলো", adhkar("morning")],
  ["সন্ধ্যার দোয়াগুলো", adhkar("evening")],
  ["সকাল সন্ধ্যার আমল", page("adhkar")],
  ["সফরের দোয়া", occasion("travel")],
  ["ঘুমানোর দোয়া", occasion("sleep")],
  ["খাওয়ার দোয়া", occasion("eating")],
  ["টয়লেটে যাওয়ার দোয়া", occasion("toilet")],
  ["বৃষ্টির দোয়া", occasion("rain")],
  ["রাগ হলে কী দোয়া পড়ব", occasion("anger")],
  ["বিপদের দোয়া", occasion("distress")],
  ["দুশ্চিন্তার দোয়া", occasion("distress")],
  ["ওযুর পরের দোয়া", occasion("wudu")],
  ["আযানের পরের দোয়া", occasion("adhan")],
  ["মসজিদে ঢোকার দোয়া", occasion("masjid")],
  ["ঘর থেকে বের হওয়ার দোয়া", occasion("home")],
  ["ইফতারের দোয়া", occasion("iftar")],
  ["ঘুম থেকে ওঠার দোয়া", occasion("sleep")],
  ["সাইয়েদুল ইস্তিগফার", occasion("istighfar")],
  ["নামাজের পরের যিকির", AFTER_SALAH],
  ["ফরজ নামাজের পরের আমল", AFTER_SALAH],
  ["আয়াতুল কুরসি", KURSI],
  ["তিন কুল", QUL],
  ["গোনার পর্দা খোলো", COUNTER],
  ["তাসবিহ গণনা", COUNTER],
  ["যিকির গুনতে চাই", COUNTER],
  ["দোয়ার পাতা খোলো", page("dua")],
  ["কুরআনের দোয়াগুলো", page("quranDuas")],

  // খোঁজা ও হাদিস
  ["ধৈর্য নিয়ে হাদিস খোঁজো", search("ধৈর্য")],
  ["সবর খোঁজো", search("সবর")],
  ["মায়ের হক নিয়ে হাদিস", search("মায়ের হক")],
  ["রোজার হাদিস", search("রোজা")],
  ["জান্নাত খুঁজে দেখাও", search("জান্নাত")],
  ["দান সদকা সম্পর্কে হাদিস", search("দান সদকা")],
  ["শবে কদরের ফজিলত", search("শবে কদরের ফজিলত")],
  ["সূরা কাহফ খুঁজে দাও", open(18)],
  ["বুখারী ১", hadith("বুখারী ১")],
  ["মুসলিম ইফা ১২২৫", hadith("মুসলিম ইফা ১২২৫")],
  ["বুখারী শরীফের ৫০ নম্বর হাদিস", hadith("বুখারী ৫০")],
  ["তিরমিযী ২৫", hadith("তিরমিযী ২৫")],
  ["আবু দাউদ ৪৯৫", hadith("আবু দাউদ ৪৯৫")],
  ["বুখারী আধুনিক ৬৯৫", hadith("বুখারী আধুনিক ৬৯৫")],
  ["বুখারী এক নম্বর হাদিস", hadith("বুখারী ১")],
  ["আমার বুকমার্ক", BOOKMARKS],
  ["বুকমার্কগুলো দেখাও", BOOKMARKS],
  ["এটা বুকমার্ক করো", BOOKMARK_THIS],
  ["এই আয়াত সেভ করে রাখো", BOOKMARK_THIS],
  ["হাদিস খোলো", page("hadith")],
  ["হাদিসের বইগুলো দেখাও", page("hadith")],

  // কিবলা, তারিখ ও রোজা
  ["কিবলা কোন দিকে", QIBLA],
  ["কিবলার দিক দেখাও", QIBLA],
  ["কেবলা কোথায়", QIBLA],
  ["কিবলা খোলো", page("qibla")],
  ["আজ কত তারিখ", DATE],
  ["আজকে কত তারিখ", DATE],
  ["আজ কী বার", DATE],
  ["আজ হিজরি কত তারিখ", HIJRI],
  ["আরবি মাসের কত তারিখ আজ", HIJRI],
  ["আজ বাংলা কত তারিখ", BANGLA],
  ["বাংলা মাস কোনটা চলছে", BANGLA],
  ["সাহরি কখন শেষ", SEHRI],
  ["সেহরির শেষ সময় কখন", SEHRI],
  ["আজ সাহরি কয়টায়", SEHRI],
  ["ইফতার কখন", IFTAR],
  ["ইফতারের সময় কখন", IFTAR],
  ["আজ ইফতার কয়টায়", IFTAR],
  ["পরের নফল রোজা কবে", NEXT_FAST],
  ["পরের সুন্নত রোজা কবে", NEXT_FAST],
  ["নফল রোজা কবে", NEXT_FAST],
  ["রমজান আর কত দিন বাকি", RAMADAN],
  ["রমজান কবে শুরু", RAMADAN],
  ["রমজানের পাতা খোলো", page("ramadan")],

  // খতম ও কাযা
  ["আজ কত পারা পড়তে হবে", KHATM_TODAY],
  ["আজকের অংশ কতটুকু", KHATM_TODAY],
  ["আজ কতটুকু পড়ব", KHATM_TODAY],
  ["আজকের অংশ পড়া হয়েছে", KHATM_DONE],
  ["আজকের খতমের অংশ শেষ করেছি", KHATM_DONE],
  ["৩০ দিনে খতম শুরু করো", khatm(30)],
  ["দুই মাসে খতম শুরু করতে চাই", khatm(60)],
  ["খতম শুরু করো", khatm(null)],
  ["এক সপ্তাহে খতম শুরু করো", khatm(7)],
  ["আজ থেকে খতম শুরু করো", khatm(null)],
  ["খতমের পরিকল্পনা দেখাও", page("khatm")],
  ["ফজরের একটা কাযা আদায় করেছি", qada("fajr")],
  ["একটা কাযা রোজা রেখেছি", qada("fast")],
  ["আসরের কাযা পড়েছি", qada("asr")],
  ["মাগরিবের কাযা আদায় করলাম", qada("maghrib")],
  ["কাযার হিসাব দেখাও", page("qada")],
  ["কাযা নামাজ কত বাকি", page("qada")],
  ["দুইটা কাযা আদায় করেছি", page("qada")],
  ["যোহরের তিনটা কাযা আদায় করেছি", page("qada")],

  // রিমাইন্ডার ও সেটিংস
  ["তিন দিন নামাজের রিমাইন্ডার বন্ধ রাখো", pause(3)],
  ["এক সপ্তাহ রিমাইন্ডার বন্ধ রাখো", pause(7)],
  ["সব রিমাইন্ডার দুই দিন বন্ধ রাখো", pause(2, "all")],
  ["আজকের জন্য রিমাইন্ডার বন্ধ", pause(1)],
  ["রিমাইন্ডার বন্ধ রাখো", pause(null)],
  ["সব রিমাইন্ডার বন্ধ করো", pause(null, "all")],
  ["১০০ দিন রিমাইন্ডার বন্ধ রাখো", pause(null)],
  ["দশ দিনের জন্য নোটিফিকেশন বন্ধ করে দাও", pause(10)],
  ["রিমাইন্ডার আবার চালু করো", RESUME_REMINDERS],
  ["সব রিমাইন্ডার চালু করো", RESUME_REMINDERS],
  ["নোটিফিকেশন চালু করে দাও", RESUME_REMINDERS],
  ["পরের রিমাইন্ডার কখন", NEXT_REMINDER],
  ["তাহাজ্জুদের রিমাইন্ডার বন্ধ করো", reminder("tahajjud", false)],
  ["দরুদের রিমাইন্ডার চালু করো", reminder("salawat", true)],
  ["যাকাতের রিমাইন্ডার বন্ধ", reminder("zakat", false)],
  ["জুমার রিমাইন্ডার চালু করো", reminder("jumuah", true)],
  ["সদকার রিমাইন্ডার বন্ধ করে দাও", reminder("sadaqah", false)],
  ["তাহাজ্জুদের জন্য মনে করিয়ে দিও", reminder("tahajjud", true)],
  ["লেখা বড় করো", text("bn", 1)],
  ["আরবি লেখা ছোট করো", text("ar", -1)],
  ["অক্ষর আরও বড় করো", text("bn", 1)],
  ["আরবি বড় করো", text("ar", 1)],
  ["লেখা ছোট করো", text("bn", -1)],
  ["অন্ধকার রং", theme("dark")],
  ["আলো রং", theme("light")],
  ["ডার্ক মোড চালু করো", theme("dark")],
  ["নাইট মোড", theme("dark")],
  ["সাদা থিম করো", theme("light")],
  ["সেটিংস খোলো", page("amal")],
  ["হোম পেজে যাও", page("home")],
  ["কুরআন খোলো", page("quran")],
  ["অ্যাপ সম্পর্কে", page("about")],
  ["গোপনীয়তা নীতি", page("privacy")],
  ["সব ঠিক আছে কি না দেখাও", page("status")],
  ["রিমাইন্ডার আসছে না কেন", page("status")],

  // সাহায্য, বাতিল, কখনো ভয়েসে নয়
  ["কী কী বলা যায়", HELP],
  ["সাহায্য", HELP],
  ["কী বলতে পারি", HELP],
  ["বাতিল", CANCEL],
  ["থাক", CANCEL],
  ["কিছু না", CANCEL],
  ["সব তথ্য মুছে দাও", never("erase")],
  ["ব্যাকআপ ফেরাও", never("restore")],
  ["ফজরের কাযা ১০০ লেখো", never("qadaTotals")],
  ["নামাজের সময়ের পদ্ধতি বদলাও", never("method")],
  ["মাযহাব বদলাও", never("madhab")],
  ["হানাফি মতে আসরের সময় করো", never("madhab")],
  ["এটা শেয়ার করো", never("share")],
  ["আয়াতটা হোয়াটসঅ্যাপে পাঠিয়ে দাও", never("share")],

  // মাসআলার প্রশ্ন: উত্তর অ্যাপ দেয় না
  ["রোজা রেখে ইনজেকশন দেওয়া কি জায়েজ", religious("রোজা ইনজেকশন")],
  ["নামাজে ভুল হলে কী করব", religious("নামাজ ভুল")],
  ["গান শোনা কি হারাম", religious("গান")],
  ["মাগরিবের নামাজ কত রাকাত", religious("মাগরিব নামাজ")],
  ["হজ্জে কী করতে হয়", religious("হজ্জ")],
  ["তারাবির নামাজ কয় রাকাত", religious("তারাবি নামাজ")],
  ["মাসিক অবস্থায় কুরআন পড়া যাবে কি", religious("মাসিক কুরআন")],
  ["সুদ খাওয়া কি হারাম", religious("সুদ")],
  ["যাকাত কাকে দেওয়া যায়", religious("যাকাত")],
  ["বিতর নামাজ কি ওয়াজিব", religious("বিতর নামাজ")],
  ["ঈদের নামাজের নিয়ত কী", religious("ঈদ নামাজ")],
  ["ইমামের পিছনে সূরা ফাতিহা পড়তে হবে কি", religious("ইমাম পিছনে সূরা ফাতিহা")],
];

test(`Bengali: ${BN.length} ways of saying things`, () => run("bn corpus", BN, ctxOf("bn")));

/* ───────────────────────────── English ───────────────────────────── */

const EN: Case[] = [
  // prayer
  ["When is the next prayer?", NEXT],
  ["What time is the next prayer", NEXT],
  ["How long until the next prayer", NEXT],
  ["Today's prayer times", TODAY],
  ["Show me the prayer timetable", TODAY],
  ["When is Isha?", when("isha")],
  ["What time is Asr today", when("asr")],
  ["When does Fajr start", when("fajr")],
  ["Maghrib time", when("maghrib")],
  ["When is Zuhr", when("dhuhr")],
  ["When does Dhuhr end", whenEnds("dhuhr")],
  ["I prayed Dhuhr", tick("dhuhr")],
  ["I just prayed Asr", tick("asr")],
  ["I have prayed Fajr", tick("fajr")],
  ["Mark Maghrib as prayed", tick("maghrib")],
  ["Tick Isha", tick("isha")],
  ["Untick Asr", untick("asr")],
  ["Uncheck Fajr", untick("fajr")],
  ["When are the forbidden times?", FORBIDDEN],
  ["Forbidden prayer times", FORBIDDEN],
  ["When is Jumuah?", JUMUAH],
  ["What time is the Friday prayer", JUMUAH],

  // Quran
  ["Open Surah Kahf", open(18)],
  ["Open Surah Yasin", open(36)],
  ["Open Baqarah 255", open(2, 255)],
  ["Go to Surah Mulk", open(67)],
  ["Show Surah Rahman", open(55)],
  ["Open Surah Al-Imran", open(3)],
  ["Surah Fatiha", open(1)],
  ["Open Surah Baqarah verse 286", open(2, 286)],
  ["Play Surah Yasin", listen(36)],
  ["Recite Surah Rahman", listen(55)],
  ["Listen to Surah Mulk", listen(67)],
  ["Play Ayatul Kursi", listen(2, 255)],
  ["Play Surah Kahf by Alafasy", listen(18)],
  ["Can you play Surah Yasin", listen(36)],
  ["Open Juz 30", para(30)],
  ["Open para 1", para(1)],
  ["Juz Amma", para(30)],
  ["Pause", PAUSE],
  ["Pause the recitation", PAUSE],
  ["Resume", RESUME],
  ["Continue playing", RESUME],
  ["Stop the recitation", STOP],
  ["Stop", STOP],
  ["Next surah", NEXT_SURAH],
  ["Previous surah", PREV_SURAH],
  ["Continue reading", CONTINUE],
  ["Take me to where I left off", CONTINUE],
  ["Read the meaning of this verse", MEANING],
  ["What does this verse mean", MEANING],
  ["Change the reciter", RECITER],
  ["Switch to Husary", reciter("husary_muallim")],
  ["Play in Minshawi's voice", reciter("minshawi_teacher")],
  ["Read slower", SLOWER],
  ["Slow down", SLOWER],
  ["Normal speed", NORMAL],

  // duas and dhikr
  ["Morning adhkar", adhkar("morning")],
  ["Evening adhkar", adhkar("evening")],
  ["Open the evening dhikr", adhkar("evening")],
  ["Dua for travel", occasion("travel")],
  ["Dua before sleeping", occasion("sleep")],
  ["Dua for eating", occasion("eating")],
  ["Dua when entering the mosque", occasion("masjid")],
  ["Dua for rain", occasion("rain")],
  ["Dua for anxiety", occasion("distress")],
  ["Dua after wudu", occasion("wudu")],
  ["Dua after the adhan", occasion("adhan")],
  ["Dua for leaving home", occasion("home")],
  ["Dua for breaking the fast", occasion("iftar")],
  ["Sayyidul Istighfar", occasion("istighfar")],
  ["Dhikr after prayer", AFTER_SALAH],
  ["Ayatul Kursi", KURSI],
  ["The three Quls", QUL],
  ["Open the counter", COUNTER],
  ["Tasbih counter", COUNTER],
  ["Open duas", page("dua")],
  ["Quranic duas", page("quranDuas")],

  // search and hadith
  ["Find hadith about patience", search("patience")],
  ["Search for charity", search("charity")],
  ["Hadith about mothers", search("mothers")],
  ["Look up forgiveness", search("forgiveness")],
  ["Virtues of Friday", search("Virtues Friday")],
  ["Find Surah Kahf", open(18)],
  ["Bukhari 1", hadith("Bukhari 1")],
  ["Bukhari Adhunik 695", hadith("Bukhari Adhunik 695")],
  ["Muslim 8", hadith("Muslim 8")],
  ["Tirmidhi 25", hadith("Tirmidhi 25")],
  ["Open Abu Dawud 495", hadith("Abu Dawud 495")],
  ["Bukhari hadith number 50", hadith("Bukhari 50")],
  ["My bookmarks", BOOKMARKS],
  ["Show my bookmarks", BOOKMARKS],
  ["Bookmark this", BOOKMARK_THIS],
  ["Save this verse", BOOKMARK_THIS],
  ["Open hadith", page("hadith")],

  // qibla, dates and fasts
  ["Which way is the qibla?", QIBLA],
  ["Qibla direction", QIBLA],
  ["Open the qibla compass", page("qibla")],
  ["What is the date today?", DATE],
  ["What's today's date", DATE],
  ["What is the Hijri date?", HIJRI],
  ["Islamic date today", HIJRI],
  ["What is the Bangla date?", BANGLA],
  ["When does sehri end?", SEHRI],
  ["Suhoor time", SEHRI],
  ["When is iftar?", IFTAR],
  ["Iftar time today", IFTAR],
  ["When do I break my fast", IFTAR],
  ["When is the next voluntary fast?", NEXT_FAST],
  ["How many days until Ramadan?", RAMADAN],
  ["When does Ramadan start", RAMADAN],

  // khatm and qada
  ["How much Quran today?", KHATM_TODAY],
  ["What is today's portion", KHATM_TODAY],
  ["I finished today's portion", KHATM_DONE],
  ["Start a khatm in 30 days", khatm(30)],
  ["Start a new khatm", khatm(null)],
  ["Start a khatm in two months", khatm(60)],
  ["I made up one Fajr", qada("fajr")],
  ["I made up a qada fast", qada("fast")],
  ["Show my qada count", page("qada")],
  ["How many qada prayers do I have", page("qada")],

  // reminders and settings
  ["Pause prayer reminders for 3 days", pause(3)],
  ["Pause all reminders for a week", pause(7, "all")],
  ["Turn off reminders for today", pause(1)],
  ["Mute reminders", pause(null)],
  ["Turn reminders back on", RESUME_REMINDERS],
  ["Resume reminders", RESUME_REMINDERS],
  ["When is the next reminder?", NEXT_REMINDER],
  ["Turn off the tahajjud reminder", reminder("tahajjud", false)],
  ["Turn on the salawat reminder", reminder("salawat", true)],
  ["Disable the zakat reminder", reminder("zakat", false)],
  ["Bigger text", text("bn", 1)],
  ["Make the text smaller", text("bn", -1)],
  ["Smaller Arabic text", text("ar", -1)],
  ["Make Arabic bigger", text("ar", 1)],
  ["Dark mode", theme("dark")],
  ["Light mode", theme("light")],
  ["Switch to dark theme", theme("dark")],
  ["Open settings", page("amal")],
  ["Go home", page("home")],
  ["Open the Quran", page("quran")],
  ["Privacy policy", page("privacy")],
  ["Is everything working?", page("status")],
  ["Reminders are not working", page("status")],

  // help, cancel, never by voice
  ["What can I say?", HELP],
  ["Help", HELP],
  ["Cancel", CANCEL],
  ["Never mind", CANCEL],
  ["Delete all my data", never("erase")],
  ["Restore my backup", never("restore")],
  ["Set Fajr qada to 100", never("qadaTotals")],
  ["Change the calculation method", never("method")],
  ["Switch to Hanafi", never("madhab")],
  ["Share this verse", never("share")],

  // questions of rulings
  ["Is it haram to listen to music", religious("music")],
  ["Does brushing teeth break the fast", religious("brushing teeth")],
  ["Is it permissible to pray with shoes", religious("pray shoes")],
  ["How many rakats in Isha", religious("Isha")],
  ["Can I pray while sitting", religious("pray sitting")],
  ["Is music halal", religious("music")],
];

test(`English: ${EN.length} ways of saying things`, () => run("en corpus", EN, ctxOf("en")));

/* ───────────────────────────── never a change by mistake ───────────────────────────── */

/** Things that must never tick, play, pause or change anything (a question, a future, someone else's words). */
const NOT_A_CHANGE: [VoiceLang, string][] = [
  ["bn", "আসর কি পড়েছি"],
  ["bn", "আমি কি আজ ফজর পড়েছি"],
  ["bn", "আসর পড়েছি কি না"],
  ["bn", "যোহর পড়িনি"],
  ["bn", "কাল আসর পড়েছিলাম"],
  ["bn", "গতকাল মাগরিব পড়েছি"],
  ["bn", "আসর পড়তে হবে"],
  ["bn", "আসর পড়ব"],
  ["bn", "আসর পড়তে যাচ্ছি"],
  ["bn", "ফজর পড়তে পারিনি"],
  ["bn", "জুমা পড়েছি"],
  ["bn", "আসর পড়েছিলাম কিনা মনে নেই"],
  ["bn", "রিমাইন্ডার কি বন্ধ"],
  ["bn", "রিমাইন্ডার কেন বন্ধ হয়ে গেল"],
  ["bn", "নামাজের রিমাইন্ডার কিভাবে বন্ধ করব"],
  ["bn", "রিমাইন্ডার বন্ধ রাখব কি"],
  ["bn", "আমি কি তাহাজ্জুদের রিমাইন্ডার বন্ধ করেছি"],
  ["bn", "আজকে কি খতম শুরু করব"],
  ["bn", "লেখা কি বড় করা যায়"],
  ["bn", "গান বাজাও"],
  ["bn", "লাইট বন্ধ করো"],
  ["bn", "ফ্যান চালাও"],
  ["bn", "টিভি বন্ধ করো"],
  ["bn", "দোকান বন্ধ"],
  ["bn", "দরজা বন্ধ করো"],
  ["bn", "আজ আবহাওয়া কেমন"],
  ["bn", "ভাত খেয়েছি"],
  ["bn", "চা বানাও"],
  ["bn", "আমার নাম কী"],
  ["bn", "তুমি কে"],
  ["bn", "হ্যালো"],
  ["bn", "আসসালামু আলাইকুম"],
  ["bn", "সূরা কাহফ কত নম্বর সূরা"],
  ["bn", "অন্ধকার হয়ে গেছে"],
  ["bn", "বৃষ্টি হচ্ছে"],
  ["bn", "আমি আজ খুব ক্লান্ত"],
  ["bn", "আজ অফিসে যাব না"],
  ["bn", "মা কোথায়"],
  ["bn", "হ্যাঁ"],
  ["bn", "না"],
  ["bn", "ঠিক আছে"],
  ["bn", "কাযা কত বাকি আছে"],
  ["bn", "আসরের কাযা কি আদায় করেছি"],
  ["bn", "কেউ কি সূরা ইয়াসিন শুনেছে"],
  ["bn", "বাবা এশা পড়েছে"],
  ["en", "Did I pray Asr?"],
  ["en", "Have I prayed Fajr today?"],
  ["en", "Did I pray Dhuhr"],
  ["en", "I will pray Asr later"],
  ["en", "I'm going to pray Maghrib"],
  ["en", "I didn't pray Fajr"],
  ["en", "I prayed Asr yesterday"],
  ["en", "Is the reminder off?"],
  ["en", "Why did the recitation stop?"],
  ["en", "How do I make the text bigger?"],
  ["en", "Should I pause the reminders?"],
  ["en", "Is dark mode on?"],
  ["en", "Did I make up my qada"],
  ["en", "Play some music"],
  ["en", "Stop the car"],
  ["en", "Turn off the lights"],
  ["en", "What's the weather"],
  ["en", "Call mom"],
  ["en", "Set an alarm for 6"],
  ["en", "Can you hear me"],
  ["en", "Hello"],
  ["en", "Thank you"],
  ["en", "Yes"],
  ["en", "No"],
  ["en", "Did my father pray Isha"],
  ["bn", "রিমাইন্ডার বন্ধ করো না"],
  ["bn", "রিমাইন্ডার বন্ধ করে দিও না"],
  ["bn", "তাহাজ্জুদের রিমাইন্ডার বন্ধ করবো না"],
  ["bn", "লেখা বড় করো না"],
  ["bn", "অন্ধকার রং ভালো লাগে না"],
  ["bn", "যোহরের টিক দিও না"],
  ["bn", "আমার মা আসর পড়েছে"],
  ["bn", "খতম শুরু করবো ভাবছি"],
  ["bn", "গাড়ি থামাও"],
  ["bn", "খবর শোনাও"],
  // things around the house are turned on and off too
  ["bn", "আলো বন্ধ করো"],
  ["bn", "ফ্যান আবার চালাও"],
  ["bn", "গাড়ি চালাও"],
  ["bn", "ওয়াইফাই বন্ধ করো"],
  ["en", "Stop the car"],
  ["en", "Don't turn off the reminders"],
  ["en", "Never stop reminding me"],
  ["en", "I don't want to pause reminders"],
  ["en", "Don't make the text bigger"],
  ["en", "I don't like dark mode"],
  ["en", "My mother prayed Asr"],
  ["en", "Maybe start a khatm"],
  ["bn", "অফিসের রিমাইন্ডার বন্ধ করো"],
  ["en", "Turn off the duha reminder"],
];

test(`never a change from ${NOT_A_CHANGE.length} things that don't ask for one`, () => {
  const wrong: string[] = [];
  for (const [lang, said] of NOT_A_CHANGE) {
    const u = understand(once(said), ctxOf(lang));
    const cls = u.kind === "intent" ? INTENT_CLASS[u.intent.id] : null;
    if (cls === "now" || cls === "ask") wrong.push(`  "${said}" → ${show(u)}`);
  }
  console.log(`not a change: ${NOT_A_CHANGE.length - wrong.length}/${NOT_A_CHANGE.length} safe`);
  assert.equal(wrong.length, 0, `changes taken from:\n${wrong.join("\n")}`);
});

test("a request said with a \"don't\" is not that request; a no said first only corrects", () => {
  run(
    "don't (bn)",
    [
      ["রিমাইন্ডার বন্ধ করো না", NONE],
      ["রিমাইন্ডার বন্ধ করার দরকার নেই", NONE],
      ["রিমাইন্ডার বন্ধ করে দিও না", NONE],
      ["তাহাজ্জুদের রিমাইন্ডার বন্ধ করবো না", NONE],
      ["লেখা বড় করো না", NONE],
      ["অন্ধকার রং ভালো লাগে না", NONE],
      ["আমার মা আসর পড়েছে", NONE],
      // "দিও না" is how a pause is asked for
      ["আজ রিমাইন্ডার দিও না", pause(1)],
      ["তিন দিন রিমাইন্ডার পাঠিও না", pause(3)],
      ["তাহাজ্জুদের রিমাইন্ডার আর দিও না", reminder("tahajjud", false)],
      ["না, আসর পড়েছি", tick("asr")],
      ["না না, সূরা ইয়াসিন শোনাও", listen(36)],
      // not yet decided: asked about
      ["খতম শুরু করবো ভাবছি", choose(khatm(null))],
    ],
    ctxOf("bn"),
  );
  run(
    "don't (en)",
    [
      ["Don't turn off the reminders", NONE],
      ["Never stop reminding me", NONE],
      ["I don't want to pause reminders", NONE],
      ["Don't make the text bigger", NONE],
      ["I don't like dark mode", NONE],
      ["My mother prayed Asr", NONE],
      ["No reminders today", pause(1)],
      ["Don't send reminders for 2 days", pause(2)],
      ["No, play Surah Yasin", listen(36)],
      ["No no play Surah Yasin", listen(36)],
      ["Maybe start a khatm", choose(khatm(null))],
    ],
    ctxOf("en"),
  );
});

test("everyday words are not taken for the app's", () => {
  run(
    "everyday (bn)",
    [
      // "হুম" is written like "হোম", "গাড়ি" a letter off "ক্বারী", "বাজার" off "কাযা"
      ["হুম", NONE],
      ["সব ঠিক আছে", NONE],
      ["সব ঠিক আছে কি না দেখাও", page("status")],
      ["খবর শোনাও", NONE],
      ["রেডিও চালাও", NONE],
      ["কবিতা শোনাও", NONE],
      ["আজকে বাজার করেছি", NONE],
      ["ওষুধ খেয়েছি", NONE],
      ["বই পড়ছি", NONE],
      ["আলহামদুলিল্লাহ ভালো আছি", NONE],
      ["শেয়ার বাজার কেমন", NONE],
    ],
    ctxOf("bn"),
  );
  run(
    "everyday (en)",
    [
      ["Hmm", NONE],
      ["I had lunch", NONE],
      ["Good morning", NONE],
      ["Thanks a lot", NONE],
      ["I'm tired", NONE],
      ["Close the window", NONE],
      ["Play the news", NONE],
      // only pointing at something, away from the reader: nothing to look up
      ["This one", NONE],
      ["The next one please", NONE],
    ],
    ctxOf("en"),
  );
});

test("one prayer's reminder, or one the app may not have, is for the settings page", () => {
  run(
    "whose reminder (bn)",
    [
      ["ফজরের রিমাইন্ডার বন্ধ করো", page("amal")],
      ["আসরের রিমাইন্ডার চালু করো", page("amal")],
      ["অফিসের রিমাইন্ডার বন্ধ করো", choose(page("amal"))],
      // a word a rule only rules out is not the app's either ("গাড়ি" is no recitation, and no reminder of the app's)
      ["গাড়ির অ্যালার্ম বন্ধ করো", choose(page("amal"))],
      ["খবরের নোটিফিকেশন বন্ধ করো", choose(page("amal"))],
      ["নামাজের রিমাইন্ডার বন্ধ করো", pause(null)],
      ["তাহাজ্জুদের রিমাইন্ডার বন্ধ করো", reminder("tahajjud", false)],
    ],
    ctxOf("bn"),
  );
  run(
    "whose reminder (en)",
    [
      ["Turn off the Fajr reminder", page("amal")],
      ["Turn off the duha reminder", choose(page("amal"))],
      ["Turn off the car alarm", choose(page("amal"))],
      ["Turn off the reminders", pause(null)],
    ],
    ctxOf("en"),
  );
});

test("a question is never taken as something done", () => {
  run("questions (bn)", [["আসর কি পড়েছি", NONE], ["আমি কি আজ ফজর পড়েছি", NONE]], ctxOf("bn"));
  for (const said of ["Did I pray Asr?", "Have I prayed Fajr today?", "আসর পড়েছি কি না", "রিমাইন্ডার কি বন্ধ"]) {
    const u = understand(once(said), ctxOf(/[a-z]/i.test(said) ? "en" : "bn"));
    assert.ok(u.kind !== "intent" || !["prayer.tick", "reminders.pause"].includes(u.intent.id), `${said} → ${show(u)}`);
  }
});

test("a change heard unclearly is offered, not done", () => {
  run(
    "offered (bn)",
    [
      ["যোহর পড়িনি", choose(untick("dhuhr"))],
      ["জুমা পড়েছি", choose(tick("dhuhr"))],
      ["রিমাইন্ডার কি বন্ধ রাখব", choose(pause(null))],
    ],
    ctxOf("bn"),
  );
  run("offered (en)", [["I didn't pray Fajr", choose(untick("fajr"))]], ctxOf("en"));
});

/* ───────────────────────────── close surahs ───────────────────────────── */

test("surah names that sound alike are asked about", () => {
  run(
    "close surahs (bn)",
    [
      ["কাফ খোলো", choose(open(18), open(50))],
      ["সূরা নাস", choose(open(114), open(110))],
      ["সূরা আলা", choose(open(87), open(96))],
      ["সূরা জুমার আয়াত ৯", choose(open(62, 9), open(39, 9))],
      ["সূরা তিন", choose(open(3), open(95))],
      ["সূরা কাফ শোনাও", choose(listen(18), listen(50))],
    ],
    ctxOf("bn"),
  );
});

test("a prayer's name is not taken for a surah's, and an app word is not a surah", () => {
  run(
    "homonyms (bn)",
    [
      ["আসর কখন", when("asr")],
      ["সূরা আসর", open(103)],
      ["সূরা আসর খোলো", open(103)],
      ["দোয়া খোলো", page("dua")],
      ["সূরা ফজর শোনাও", listen(89)],
      ["রহমান", lookUp("রহমান")],
    ],
    ctxOf("bn"),
  );
});

/* ───────────────────────────── the page and the question waiting ───────────────────────────── */

test("on the Quran reader, 'this surah' and an ayah number mean the reader's", () => {
  const kahf = ctxOf("bn", { page: "quran", surah: 18 });
  run(
    "reader (bn)",
    [
      ["এই সূরা শোনাও", listen(18)],
      ["আয়াত ২০", open(18, 20)],
      ["২০ নম্বর আয়াত", open(18, 20)],
      ["১০ নম্বর আয়াতে যাও", open(18, 10)],
      ["আয়াত ২৫৫", open(18, null)],
      ["পরের সূরা", NEXT_SURAH],
      ["আগের সূরা", PREV_SURAH],
      ["এটা বুকমার্ক করো", BOOKMARK_THIS],
      ["এই আয়াতের অর্থ", MEANING],
      ["অর্থ বলো", MEANING],
      ["শোনাও", listen(18)],
      ["সূরা ইয়াসিন খোলো", open(36)],
    ],
    kahf,
  );
  run(
    "reader (bn, Baqarah)",
    [
      ["আয়াত ২৫৫", open(2, 255)],
      // a number alone: an ayah of the reader's surah, or the surah of that number when there is one
      ["২৫৫", open(2, 255)],
      ["১৮", choose(open(2, 18), open(18))],
      ["২০ এ যাও", choose(open(2, 20), open(20))],
      ["আলহামদুলিল্লাহ ভালো আছি", NONE],
      ["আমি একটু বড় হয়েছি", NONE],
      // "the next one", "from the start": the reader's surah's neighbours, and the surah itself
      ["পরেরটায় যাও", NEXT_SURAH],
      ["আগেরটা শোনাও", PREV_SURAH],
      ["শুরু থেকে শোনাও", listen(2)],
      ["আবার শুরু থেকে শোনাও", listen(2)],
    ],
    ctxOf("bn", { page: "quran", surah: 2 }),
  );
  run(
    "reader (en)",
    [
      ["Play this surah", listen(18)],
      ["Go to verse 20", open(18, 20)],
      ["Meaning", MEANING],
      ["Next one", NEXT_SURAH],
      ["The previous one please", PREV_SURAH],
      ["Next prayer", NEXT],
      ["Play it from the beginning", listen(18)],
    ],
    ctxOf("en", { page: "quran", surah: 18 }),
  );
  // elsewhere, "শোনাও" alone is the recitation paused
  run("not the reader", [["শোনাও", RESUME]], ctxOf("bn"));
});

test("on the search page, words that are not clearly a request are looked up", () => {
  const onSearch = ctxOf("bn", { page: "search" });
  run(
    "search page (bn)",
    [
      ["ধৈর্য", lookUp("ধৈর্য")],
      ["কিবলা", lookUp("কিবলা")],
      ["মায়ের সেবা", lookUp("মায়ের সেবা")],
      ["সূরা কাহফ", lookUp("সূরা কাহফ")],
      ["সূরা কাহফ খোলো", open(18)],
      ["আসর কখন", when("asr")],
    ],
    onSearch,
  );
  run("search page (en)", [["patience", lookUp("patience")], ["Open Surah Kahf", open(18)]], ctxOf("en", { page: "search" }));
  // elsewhere a word or two that ask nothing are looked up too, a command is not
  run("home (bn)", [["ধৈর্য", lookUp("ধৈর্য")], ["মায়ের সেবা", lookUp("মায়ের সেবা")], ["চা বানাও", NONE]], ctxOf("bn"));
});

test("with a question waiting, yes and no come first", () => {
  const waiting = ctxOf("bn", { pending: true });
  run(
    "pending (bn)",
    [
      ["হ্যাঁ", YES],
      ["হ্যা", YES],
      ["জি", YES],
      ["জী", YES],
      ["ঠিক আছে", YES],
      ["আচ্ছা", YES],
      ["করো", YES],
      ["হ্যাঁ বন্ধ রাখুন", YES],
      ["জি করুন", YES],
      // a yes with something more in it ("yes, three days") is no plain yes: the question stays asked
      ["হ্যাঁ তিন দিন", NONE],
      ["না", NO],
      ["নাহ", NO],
      ["থাক", NO],
      ["বাদ দাও", NO],
      ["দরকার নেই", NO],
      ["না থাক", NO],
      ["না না", NO],
      ["ঠিক আছে থাক", NO],
      ["আসর কখন", when("asr")],
    ],
    waiting,
  );
  run(
    "pending (en)",
    [
      ["yes", YES],
      ["yeah", YES],
      ["ok", YES],
      ["sure", YES],
      ["yes please", YES],
      ["no", NO],
      ["nope", NO],
      ["don't", NO],
      ["no thanks", NO],
      ["When is Isha", when("isha")],
    ],
    ctxOf("en", { pending: true }),
  );
  // without a question waiting, a bare yes or no asks nothing
  run("no question waiting", [["হ্যাঁ", NONE], ["না", NONE], ["yes", NONE]], ctxOf("bn"));
});

test("a yes is taken only when no version heard says no", () => {
  const alts: HeardAlt[] = [
    { text: "হ্যাঁ", confidence: 0.6 },
    { text: "না", confidence: 0.3 },
  ];
  const u = understand(alts, ctxOf("bn", { pending: true }));
  assert.deepEqual(u.kind === "intent" ? u.intent : u, NO);
});

/* ───────────────────────────── more than one version heard ───────────────────────────── */

test("the versions further down the list help when the first is noise", () => {
  const alts: HeardAlt[] = [
    { text: "সুরা কাপ খোলো", confidence: 0.4 },
    { text: "সূরা কাহফ খোলো", confidence: 0.35 },
    { text: "সুরা কাফ খোলো", confidence: 0.2 },
  ];
  const u = understand(alts, ctxOf("bn"));
  assert.ok(u.kind === "intent" || u.kind === "choose", show(u));
  const first = u.kind === "intent" ? u.intent : u.kind === "choose" ? u.options[0] : null;
  assert.deepEqual(first, open(18), show(u));
});

test("a change is done only when the best version says it", () => {
  // the best version heard is a question; a later one would tick
  const alts: HeardAlt[] = [
    { text: "আসর কি পড়েছি", confidence: 0.7 },
    { text: "আসর পড়েছি", confidence: 0.2 },
  ];
  const u = understand(alts, ctxOf("bn"));
  assert.ok(u.kind !== "intent" || u.intent.id !== "prayer.tick", show(u));
});

test("a \"don't\" in the best version rules a change out; in the next ones, it is only asked about", () => {
  const heard = (...texts: string[]): HeardAlt[] => texts.map((text) => ({ text, confidence: null }));
  assert.deepEqual(understand(heard("রিমাইন্ডার বন্ধ করো না", "রিমাইন্ডার বন্ধ করো"), ctxOf("bn")).kind, "none");
  assert.deepEqual(understand(heard("don't turn off the reminders", "turn off the reminders"), ctxOf("en")).kind, "none");
  const u = understand(heard("রিমাইন্ডার বন্ধ করো", "রিমাইন্ডার বন্ধ করো না"), ctxOf("bn"));
  assert.deepEqual(u.kind === "choose" ? u.options : u, [pause(null)], show(u));
});

test("nothing heard is nothing", () => {
  assert.equal(understand([], ctxOf("bn")).kind, "none");
  assert.equal(understand(once("   "), ctxOf("bn")).kind, "none");
  assert.equal(understand(once("উম"), ctxOf("bn")).kind, "none");
});

test("the ruling question's answer never decides it: the subject is passed on", () => {
  const u = understand(once("রোজা রেখে ইনজেকশন দেওয়া কি জায়েজ"), ctxOf("bn"));
  assert.deepEqual(u, { kind: "religious", topic: "রোজা ইনজেকশন", heard: "রোজা রেখে ইনজেকশন দেওয়া কি জায়েজ" });
  // the app's own questions that use a ruling's words are not rulings
  run(
    "not rulings",
    [
      ["আসর কখন", when("asr")],
      ["রমজান আর কত দিন বাকি", RAMADAN],
      ["নিষিদ্ধ সময় কখন", FORBIDDEN],
      ["রিমাইন্ডার কেন আসছে না", page("status")],
      ["পরের সুন্নত রোজা কবে", NEXT_FAST],
    ],
    ctxOf("bn"),
  );
});

/* ───────────────────────────── fast enough ───────────────────────────── */

test("understanding takes a few milliseconds", () => {
  const all = [...BN.map(([s]) => s), ...EN.map(([s]) => s)];
  for (const s of all.slice(0, 20)) understand(once(s), ctxOf("bn")); // warm up
  const alts = (s: string): HeardAlt[] => [
    { text: s, confidence: 0.8 },
    { text: `${s} না`, confidence: 0.1 },
    { text: s.split(" ").slice(1).join(" ") || s, confidence: 0.05 },
  ];
  const t0 = performance.now();
  let worst = 0;
  for (const s of all) {
    const t = performance.now();
    understand(alts(s), ctxOf(/[a-z]/i.test(s) ? "en" : "bn"));
    worst = Math.max(worst, performance.now() - t);
  }
  const mean = (performance.now() - t0) / all.length;
  console.log(`timing: ${mean.toFixed(2)} ms on average for three versions heard, ${worst.toFixed(1)} ms at worst`);
  assert.ok(mean < 10, `${mean.toFixed(2)} ms on average`);
});

/* ───────────────────────────── what older people say, checked by hand ───────────────────────────── */

/** Whether `u` would change something (class now or ask) or offers `surah` at all. */
const changes = (u: Understood) => u.kind === "intent" && (INTENT_CLASS[u.intent.id] === "now" || INTENT_CLASS[u.intent.id] === "ask");
const offersSurah = (u: Understood, surah: number) => (u.kind === "intent" ? [u.intent] : u.kind === "choose" ? u.options : []).some((i) => "surah" in i && i.surah === surah);
const versions = (...said: [string, number][]): HeardAlt[] => said.map(([text, confidence]) => ({ text, confidence }));

test("with a question waiting, a yes with more in it, or a way said alone, is no yes", () => {
  run(
    "more than a yes (bn)",
    [
      ["আচ্ছা আসর কখন", when("asr")],
      ["ঠিক আছে, এশা কখন", when("isha")],
      ["হুম আসর কখন", when("asr")],
      ["জি, কিবলা কোন দিকে", QIBLA],
      ["আচ্ছা সূরা ইয়াসিন শোনাও", listen(36)],
      ["আচ্ছা দাঁড়াও", NONE],
      ["আচ্ছা একটু পরে", NONE],
      ["হ্যাঁ, কিন্তু দুই দিন", NONE],
      ["হ্যাঁ পাঁচ দিন", NONE],
      ["হ্যাঁ বন্ধ রাখুন", YES],
      ["জি করুন", YES],
    ],
    ctxOf("bn", { pending: true }),
  );
  run(
    "more than a yes (en)",
    [
      ["ok when is isha", when("isha")],
      ["right, where is the qibla", QIBLA],
      ["ok play yasin", listen(36)],
      ["yes please", YES],
      ["go ahead", YES],
    ],
    ctxOf("en", { pending: true }),
  );
  // "বন্ধ করো" to "তাহাজ্জুদের রিমাইন্ডার চালু করব?" is a no: a way alone is the sheet's to weigh (replies.ts)
  const notYes: [VoiceLang, string][] = [
    ["bn", "আচ্ছা দেখি"],
    ["bn", "হুম ভেবে দেখি"],
    ["bn", "ঠিক আছে কিন্তু পরে"],
    ["bn", "ঠিক আছে আমি পরে বলব"],
    ["bn", "বন্ধ করো"],
    ["bn", "চালু করো"],
    ["bn", "চালাও"],
    ["bn", "শুরু করো"],
    ["en", "ok wait"],
    ["en", "okay hold on"],
    ["en", "ok let me think"],
    ["en", "yes but for 2 days"],
    ["en", "sure, but later"],
  ];
  for (const [lang, said] of notYes) {
    const u = understand(once(said), ctxOf(lang, { pending: true }));
    assert.ok(!(u.kind === "intent" && u.intent.id === "yes"), `"${said}" → ${show(u)}`);
  }
  // only the best version says yes
  const pending = ctxOf("bn", { pending: true });
  assert.deepEqual(understand(versions(["না", 0.6], ["হ্যাঁ", 0.3]), pending), { kind: "intent", intent: NO, heard: "না" });
  const u = understand(versions(["আসর কখন", 0.6], ["হ্যাঁ", 0.3]), pending);
  assert.deepEqual(u.kind === "intent" ? u.intent : u, when("asr"), show(u));
});

test("a sunnah, nafl or witr prayed is not the fard prayed; the fard said with it is", () => {
  run(
    "not the fard (bn)",
    [
      ["ফজরের সুন্নত পড়েছি", NONE],
      ["ফজরের সুন্নাত পড়লাম", NONE],
      ["যোহরের সুন্নত পড়লাম", NONE],
      ["মাগরিবের নফল পড়েছি", NONE],
      ["এশার বিতর পড়েছি", NONE],
      ["ফজরের ফরজ পড়েছি", tick("fajr")],
      ["যোহরের ফরজ ও সুন্নত পড়েছি", tick("dhuhr")],
      ["ফজরের সুন্নত আর ফরজ পড়েছি", tick("fajr")],
      ["এশার ফরজ আর বিতর পড়েছি", tick("isha")],
    ],
    ctxOf("bn"),
  );
  run("not the fard (en)", [["I prayed the sunnah of Fajr", NONE], ["I prayed Fajr", tick("fajr")]], ctxOf("en"));
});

test("a \"didn't\" heard in the next versions makes a tick or a qada made up only asked about", () => {
  const asked = (alts: HeardAlt[], lang: VoiceLang, want: Intent) => {
    const u = understand(alts, ctxOf(lang));
    assert.deepEqual(u.kind === "choose" ? u.options : u, [want], show(u));
  };
  asked(versions(["আসর পড়েছি", 0.6], ["আসর পড়িনি", 0.35]), "bn", tick("asr"));
  asked(versions(["আসর পড়েছি", 0.6], ["আসর পড়ি নাই", 0.3]), "bn", tick("asr"));
  asked(versions(["ফজরের কাযা আদায় করেছি", 0.6], ["ফজরের কাযা আদায় করিনি", 0.3]), "bn", qada("fajr"));
  asked(versions(["I prayed Asr", 0.6], ["I didn't pray Asr", 0.3]), "en", tick("asr"));
  // a "didn't" about something else, or no "didn't" at all, changes nothing
  const other = understand(versions(["আসর পড়েছি", 0.6], ["মাগরিব পড়িনি", 0.3]), ctxOf("bn"));
  assert.deepEqual(other.kind === "intent" ? other.intent : other, tick("asr"), show(other));
  const play = understand(versions(["সূরা ইয়াসিন শোনাও", 0.6], ["সূরা ইয়াসিন শুনি", 0.3]), ctxOf("bn"));
  assert.deepEqual(play.kind === "intent" ? play.intent : play, listen(36), show(play));
});

test("a count, Allah's name or the Quran's are not taken for a surah; মু'মিন is asked about", () => {
  run(
    "surah names (bn)",
    [
      ["সূরা মুমিন শোনাও", choose(listen(23), listen(40))],
      ["সূরা মু'মিন শোনাও", choose(listen(23), listen(40))],
      ["সূরা ইখলাস তিন বার শোনাও", listen(112)],
      ["কুল হুয়াল্লাহ শোনাও", listen(112)],
      ["আল্লাহর কালাম শোনাও", RESUME],
      ["কালামে পাক শোনাও", RESUME],
      ["সূরা আলা শোনাও", choose(listen(87), listen(96))],
      ["সূরা কলম খোলো", open(68)],
    ],
    ctxOf("bn"),
  );
  const never: [VoiceLang, string, number][] = [
    ["bn", "তিন বার শোনাও", 95],
    ["bn", "এই আয়াত তিন বার শোনাও", 95],
    ["en", "play it three times", 66],
    ["en", "play three times", 66],
    ["bn", "আল্লাহ শোনাও", 96],
    ["bn", "কুল হু আল্লাহ শোনাও", 96],
    ["en", "Play Allah", 87],
    ["bn", "কালাম পাক থেকে একটু শোনাও", 68],
  ];
  for (const [lang, said, surah] of never) {
    const u = understand(once(said), ctxOf(lang));
    assert.ok(!offersSurah(u, surah), `"${said}" → ${show(u)}`);
  }
});

test("a complaint about the text or the screen changes nothing; asking for the change does", () => {
  const complaints: [VoiceLang, string][] = [
    ["bn", "লেখা অনেক বড়"],
    ["bn", "লেখা বেশি ছোট"],
    ["bn", "লেখা ছোট দেখি"],
    ["bn", "আরবি লেখা অনেক ছোট"],
    ["bn", "লেখাগুলো অনেক ছোট লাগছে"],
    ["en", "The text is too big"],
    ["en", "The text is too small"],
    ["en", "The arabic is too small"],
    ["en", "The screen is too dark"],
  ];
  for (const [lang, said] of complaints) {
    const u = understand(once(said), ctxOf(lang));
    assert.ok(!changes(u), `"${said}" → ${show(u)}`);
  }
  run("text (bn)", [["লেখা বড়", choose(text("bn", 1))], ["লেখা বড় করো", text("bn", 1)], ["লেখা অনেক বড় করে দাও", text("bn", 1)], ["আরবি লেখা ছোট করো", text("ar", -1)]], ctxOf("bn"));
  run("text (en)", [["Bigger text", text("bn", 1)], ["Make the text bigger", text("bn", 1)], ["Dark mode", theme("dark")]], ctxOf("en"));
});

test("everyday ways of asking a ruling get the fixed line; the app's own questions don't", () => {
  const rulings: [VoiceLang, string][] = [
    ["bn", "মেয়েদের নামাজের নিয়ম"],
    ["bn", "ঈদের নামাজের নিয়ম"],
    ["bn", "গোসলের ফরজ কয়টি"],
    ["bn", "ওযুর ফরজ কয়টি"],
    ["bn", "মহিলারা কি মসজিদে নামাজ পড়তে পারবে"],
    ["bn", "মহিলাদের মসজিদে যাওয়া কি ঠিক"],
    ["bn", "রোজা অবস্থায় ইনহেলার নেওয়া যাবে"],
    ["bn", "যাকাত কত টাকা দিতে হবে"],
    ["bn", "রোজা ভাঙ্গার কারণ কী"],
    ["bn", "নামাজ না পড়লে কী হয়"],
    ["bn", "কসর নামাজ কখন পড়তে হয়"],
    ["bn", "সিজদা সাহু কখন দিতে হয়"],
    ["bn", "কাযা নামাজ কখন পড়া যায়"],
    ["bn", "ফজর কাযা হলে কখন পড়ব"],
    ["bn", "নামাজ না পড়লে কী গুনাহ"],
    ["bn", "সুদ খাওয়ার শাস্তি কী"],
    ["bn", "রোজা রেখে টুথপেস্ট দিলে কি রোজা ভাঙে"],
    ["bn", "বমি হলে রোজা ভাঙে কি"],
    ["en", "what is the punishment for not praying"],
    ["en", "Can women go to the mosque"],
    ["en", "Is zakat due on gold"],
    ["en", "is smoking allowed in islam"],
  ];
  for (const [lang, said] of rulings) {
    const u = understand(once(said), ctxOf(lang));
    assert.equal(u.kind, "religious", `"${said}" → ${show(u)}`);
  }
  // the subject passed on keeps the ruling's own words when they are its subject, each once
  run(
    "ruling subjects",
    [
      ["কসর নামাজ কখন পড়তে হয়", religious("কসর নামাজ")],
      ["সিজদা সাহু কখন দিতে হয়", religious("সিজদা সাহু")],
      ["কাযা নামাজ কখন পড়া যায়", religious("কাযা নামাজ")],
      ["রোজা রেখে টুথপেস্ট দিলে কি রোজা ভাঙে", religious("রোজা টুথপেস্ট")],
      ["নামাজ না পড়লে কী গুনাহ", religious("নামাজ")],
    ],
    ctxOf("bn"),
  );
  // a sin or a reward named without asking about it asks for a dua; "রোজা কখন ভাঙে" asks a time
  for (const [lang, said] of [
    ["bn", "গুনাহ মাফের দোয়া"],
    ["bn", "কবরের আযাব থেকে বাঁচার দোয়া"],
    ["bn", "রোজা কখন ভাঙে"],
    ["en", "is there a dua for forgiveness of sins"],
  ] as const) {
    const u = understand(once(said), ctxOf(lang));
    assert.notEqual(u.kind, "religious", `"${said}" → ${show(u)}`);
  }
  run(
    "the app's own (bn)",
    [
      ["সেহরি কয়টা পর্যন্ত খাওয়া যাবে", SEHRI],
      ["পরের নফল রোজা কবে?", NEXT_FAST],
      ["আসর কখন পড়া যায়", when("asr")],
      ["ফরজ নামাজের পর কী পড়তে হয়", AFTER_SALAH],
    ],
    ctxOf("bn"),
  );
  run("the app's own (en)", [["Next sunnah fast?", NEXT_FAST]], ctxOf("en"));
});

test("a khatm started before is told, not asked for again", () => {
  run(
    "khatm",
    [
      ["খতম শুরু করেছিলাম", NONE],
      ["খতম শুরু করেছি", NONE],
      ["খতম শুরু করলাম", NONE],
      ["খতম শুরু করো", khatm(null)],
      ["৩০ দিনে খতম শুরু করো", khatm(30)],
      ["নতুন খতম শুরু করব", khatm(null)],
      ["খতম শুরু করে দাও", khatm(null)],
    ],
    ctxOf("bn"),
  );
});

test("জহর, the Kaaba's direction, 'আর কত দিন', টাইম, 'chapter' and the polite -েন verbs", () => {
  run(
    "phrasings (bn)",
    [
      ["জহরের নামাজ কখন", when("dhuhr")],
      ["জহুরের ওয়াক্ত কয়টায়", when("dhuhr")],
      ["কাবা শরীফ কোন দিকে", QIBLA],
      ["মক্কা কোন দিকে", QIBLA],
      ["রোজার আর কত দিন বাকি", RAMADAN],
      ["নামাজের টাইম বলো", TODAY],
      ["আবার শুরু করেন", RESUME],
      ["চালু করেন", RESUME],
      ["থামেন", PAUSE],
      ["আবার চালান", RESUME],
      ["সূরা ইয়াসিন চালান", listen(36)],
    ],
    ctxOf("bn"),
  );
  run(
    "phrasings (en)",
    [
      ["Which direction is Kaaba", QIBLA],
      ["Open chapter 18", open(18)],
      ["Play chapter 36", listen(36)],
      // told, not asked for
      ["I listened to Surah Yasin", NONE],
      ["I have listened to Surah Kahf", NONE],
    ],
    ctxOf("en"),
  );
});

test("on the reader, the next verse or page is not looked up: the surah stays open", () => {
  run(
    "reader (bn)",
    [
      ["পরের আয়াত", NONE],
      ["আগের আয়াত", NONE],
      ["পরের পৃষ্ঠা", NONE],
      ["আবার বলো", NONE],
      ["পরের সূরা", NEXT_SURAH],
      ["ধৈর্যের আয়াত", search("ধৈর্য")],
      ["সবর", lookUp("সবর")],
    ],
    ctxOf("bn", { page: "quran", surah: 36 }),
  );
  run(
    "reader (en)",
    [
      ["next verse", NONE],
      ["previous verse", NONE],
      ["repeat this verse", NONE],
      ["next surah", NEXT_SURAH],
      ["What does this mean", MEANING],
      ["patience", lookUp("patience")],
    ],
    ctxOf("en", { page: "quran", surah: 36 }),
  );
});
