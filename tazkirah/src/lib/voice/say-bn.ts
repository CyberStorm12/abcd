/**
 * Voice control's lines in Bengali: short, plain and warm, for older people. Times are said as people say
 * them ("বিকেল ৩টা ৩৫", "সন্ধ্যা ৫টা ১১-তে"), with Bengali digits, and the app's own names for everything (the
 * prayers, surahs, months, deeds, reciters) are reused rather than spelled again.
 */
import type { PrayerName } from "@/content/deeds";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { BANGLA_MONTHS, banglaLabel } from "@/lib/bangla-date";
import { BN_WEEKDAYS, bn, pad2 } from "@/lib/bn";
import { bookQueryLabel, parseBookQuery } from "@/lib/book-numbers";
import { bnHadithNumber } from "@/lib/citation";
import { HIJRI_MONTHS_BN, gregorianLabel, hijriLabel } from "@/lib/hijri";
import { durationBn } from "@/lib/home";
import { ordinalBn, paceBn, parasBn, PARAS } from "@/lib/khatm";
import { FAST_TITLES, reminderTitle } from "@/lib/message";
import { PAUSE_SCOPE_BN, dayMonthBn } from "@/lib/pause";
import { degreesBn } from "@/lib/qibla";
import { RECITERS } from "@/lib/recitation";
import { deedOf } from "@/lib/schedule";
import { PRAYER_BN, PRAYER_BN_OF } from "@/lib/settings";
import type { QadaKind } from "@/lib/store";
import { parseJump } from "@/lib/search-shared";
import { parseYmd, weekday } from "@/lib/time";
import type { DuaOccasion, Intent, NeverByVoice, VoicePageId } from "./types";
import type { Clock, Period, Words } from "./plan-words";

/** The parts of the day, as bn.ts names them (with "বিকেল", as the proposal's lines say it). */
const PERIOD: Record<Period, string> = { night: "রাত", dawn: "ভোর", morning: "সকাল", noon: "দুপুর", afternoon: "বিকেল", evening: "সন্ধ্যা" };

/** "যোহরে টিক": a prayer's name in the locative. */
const PRAYER_IN: Record<PrayerName, string> = { fajr: "ফজরে", dhuhr: "যোহরে", asr: "আসরে", maghrib: "মাগরিবে", isha: "এশায়" };

/** "ফজরের কাযা", "রোজার কাযা". */
const QADA_OF: Record<QadaKind, string> = { ...PRAYER_BN_OF, fast: "রোজার" };

/**
 * The minutes whose spoken number ends in a vowel (দুই, এগারো…আঠারো, একান্ন…আটান্ন): "৫টা ১১-তে"; the others
 * take "-এ" ("৩টা ৩৫-এ"), and a whole hour "টায়" ("৯টায়").
 */
const VOWEL_MINUTES = new Set([2, 11, 12, 13, 14, 15, 16, 17, 18, 51, 52, 53, 54, 55, 56, 57, 58]);

/** "৩টা ৩৫", "৯টা": a time without its part of the day. */
const bare = (c: Clock) => `${bn(c.h % 12 || 12)}টা${c.m ? ` ${bn(pad2(c.m))}` : ""}`;
/** "বিকেল ৩টা ৩৫". */
const clock = (c: Clock) => `${PERIOD[c.period]} ${bare(c)}`;
/**
 * "কাল " for tomorrow, "গতকাল " for yesterday. A time in the small hours belongs, as people speak, to the night
 * that began the evening before: tomorrow's 1 am is the coming night's, said as "রাত ১টা ০৮" alone ("কাল রাত"
 * would be heard as the night after tomorrow's day). Answers name only today's and tomorrow's moments ahead.
 */
const dayWord = (c: Clock) => {
  const day = c.period === "night" && c.h < 12 && c.day === 1 ? 0 : c.day;
  return day === 1 ? "কাল " : day === -1 ? "গতকাল " : "";
};
/** "কাল ভোর ৫টা ০৬". */
const when = (c: Clock) => `${dayWord(c)}${clock(c)}`;
/** The locative: "বিকেল ৩টা ৩৫-এ", "সন্ধ্যা ৫টা ১১-তে", "সকাল ৯টায়". */
const at = (c: Clock) => `${clock(c)}${c.m === 0 ? "য়" : VOWEL_MINUTES.has(c.m) ? "-তে" : "-এ"}`;
const whenAt = (c: Clock) => `${dayWord(c)}${at(c)}`;

const surahName = (s: number) => `সূরা ${SURAH_NAMES_BN[s - 1] ?? bn(s)}`;
const weekdayOf = (key: string) => BN_WEEKDAYS[weekday(parseYmd(key))];
/** "৩ ডিসেম্বর ২০২৬", as the home's date line. */
const fullDate = (key: string) => {
  const { y, m, d } = parseYmd(key);
  return gregorianLabel(new Date(Date.UTC(y, m - 1, d, 12)), "UTC");
};
/** "১ জানুয়ারি", with the year when it isn't this year's ("১ জানুয়ারি ২০২৭"). */
const dateFrom = (key: string, today: string) => (key.slice(0, 4) === today.slice(0, 4) ? dayMonthBn(key) : fullDate(key));
const deedTitle = (id: string) => deedOf(id)?.title ?? "এই আমলের";

const DUA_SHOWN: Record<DuaOccasion, string> = {
  salah: "সালাতের পরের দোয়াগুলো দেখাচ্ছি।",
  sleep: "ঘুমানো ও জেগে ওঠার দোয়াগুলো দেখাচ্ছি।",
  home: "ঘর থেকে বের হওয়ার দোয়া দেখাচ্ছি।",
  masjid: "মসজিদে ঢোকা ও বের হওয়ার দোয়া দেখাচ্ছি।",
  eating: "খাওয়ার দোয়াগুলো দেখাচ্ছি।",
  iftar: "ইফতারের দোয়া দেখাচ্ছি।",
  toilet: "শৌচাগারের দোয়া দেখাচ্ছি।",
  travel: "সফরের দোয়াগুলো দেখাচ্ছি।",
  distress: "দুশ্চিন্তা ও বিপদের দোয়াগুলো দেখাচ্ছি।",
  wudu: "ওযুর পরের দোয়া দেখাচ্ছি।",
  adhan: "আযানের পরের দোয়া দেখাচ্ছি।",
  anger: "রাগ হলে পড়ার দোয়া দেখাচ্ছি।",
  rain: "বৃষ্টির দোয়া দেখাচ্ছি।",
  istighfar: "সাইয়েদুল ইস্তিগফার দেখাচ্ছি।",
};

const DUA_LABEL: Record<DuaOccasion, string> = {
  salah: "সালাতের পরের দোয়া",
  sleep: "ঘুমের দোয়া",
  home: "ঘর থেকে বের হওয়ার দোয়া",
  masjid: "মসজিদের দোয়া",
  eating: "খাওয়ার দোয়া",
  iftar: "ইফতারের দোয়া",
  toilet: "শৌচাগারের দোয়া",
  travel: "সফরের দোয়া",
  distress: "বিপদের দোয়া",
  wudu: "ওযুর পরের দোয়া",
  adhan: "আযানের পরের দোয়া",
  anger: "রাগ হলে দোয়া",
  rain: "বৃষ্টির দোয়া",
  istighfar: "সাইয়েদুল ইস্তিগফার",
};

/** "… খোলা হলো।" for each page (bookmarks and the help page have answers of their own). */
const PAGE_OPENED: Record<VoicePageId, string> = {
  home: "আজকের পাতা খোলা হলো।",
  quran: "কুরআন খোলা হলো।",
  hadith: "হাদিস খোলা হলো।",
  search: "খোঁজার পাতা খোলা হলো।",
  amal: "আমল পাতা খোলা হলো।",
  qibla: "কিবলার দিক খোলা হলো।",
  ramadan: "রমজানের পাতা খোলা হলো।",
  dua: "দোয়া ও যিকির খোলা হলো।",
  adhkar: "সকাল-সন্ধ্যার আমল খোলা হলো।",
  quranDuas: "কুরআনের দোয়া খোলা হলো।",
  khatm: "খতমের পরিকল্পনা খোলা হলো।",
  qada: "কাযার হিসাব খোলা হলো।",
  bookmarks: "আপনার বুকমার্কগুলো।",
  voiceHelp: "যা যা বলতে পারেন, দেখাচ্ছি।",
  about: "নীতিমালা ও উৎসের পাতা খোলা হলো।",
  privacy: "গোপনীয়তার পাতা খোলা হলো।",
  status: "“সব ঠিক আছে কি না” পাতা খোলা হলো।",
};

const PAGE_LABEL: Record<VoicePageId, string> = {
  home: "আজকের পাতা খোলো",
  quran: "কুরআন খোলো",
  hadith: "হাদিস খোলো",
  search: "খোঁজার পাতা খোলো",
  amal: "আমল পাতা খোলো",
  qibla: "কিবলার দিক খোলো",
  ramadan: "রমজানের পাতা খোলো",
  dua: "দোয়া ও যিকির খোলো",
  adhkar: "সকাল-সন্ধ্যার আমল খোলো",
  quranDuas: "কুরআনের দোয়া খোলো",
  khatm: "খতমের পরিকল্পনা খোলো",
  qada: "কাযার হিসাব খোলো",
  bookmarks: "আমার বুকমার্ক",
  voiceHelp: "কী কী বলা যায়",
  about: "নীতিমালা ও উৎস খোলো",
  privacy: "গোপনীয়তা খোলো",
  status: "সব ঠিক আছে কি না, দেখাও",
};

const NEVER_LABEL: Record<NeverByVoice, string> = {
  erase: "সব তথ্য মুছে দাও",
  restore: "ব্যাকআপ থেকে ফেরাও",
  qadaTotals: "কাযার মোট সংখ্যা লেখো",
  method: "নামাজের সময়ের নিয়ম বদলাও",
  madhab: "মাযহাব বদলাও",
  share: "শেয়ার করো",
};

/** "সূরা আল-কাহফ (১৮)", "সূরা আল-বাকারা (২), আয়াত ২৫৫". */
const surahLabel = (s: number, a: number | null) =>
  `${SURAH_NAMES_BN[s - 1] ? `${surahName(s)} (${bn(s)})` : surahName(s)}${a !== null ? `, আয়াত ${bn(a)}` : ""}`;

/** A spoken hadith number's label as the search page shows it ("সহীহ বুখারী ১"), else what was said. */
function hadithLabel(q: string): string {
  const book = parseBookQuery(q);
  if (book) return bookQueryLabel(book, book.collection ? COLLECTION_BY_SLUG[book.collection]?.bn : undefined);
  return parseJump(q)?.label ?? q;
}

function label(i: Intent, long: boolean): string {
  switch (i.id) {
    case "prayer.next":
      return "পরের নামাজ কখন";
    case "prayer.today":
      return "আজকের নামাজের সময়";
    case "prayer.when":
      return `${PRAYER_BN[i.prayer]} কখন`;
    case "prayer.tick":
      return `${PRAYER_BN[i.prayer]} পড়েছি`;
    case "prayer.untick":
      return `${PRAYER_BN_OF[i.prayer]} টিক তুলে দাও`;
    case "prayer.forbidden":
      return "নিষিদ্ধ সময় কখন";
    case "prayer.jumuah":
      return "জুমা কখন";
    case "quran.open":
      return surahLabel(i.surah, i.ayah);
    case "quran.listen":
      return `${surahLabel(i.surah, i.ayah)}${i.ayah !== null ? " থেকে" : ""} শোনাও`;
    case "quran.para":
      return `${ordinalBn(i.para)} পারা`;
    case "quran.pause":
      return "থামো";
    case "quran.resume":
      return "আবার চালাও";
    case "quran.stop":
      return "তিলাওয়াত বন্ধ করো";
    case "quran.nextSurah":
      return "পরের সূরা";
    case "quran.prevSurah":
      return "আগের সূরা";
    case "quran.continue":
      return "যেখানে পড়া থেমেছিল";
    case "quran.meaning":
      return "এই আয়াতের অর্থ";
    case "quran.reciter":
      return "ক্বারী বদলাও";
    case "quran.slower":
      return "আস্তে পড়ো";
    case "quran.normalSpeed":
      return "স্বাভাবিক গতিতে পড়ো";
    case "dua.adhkar":
      return i.time === "morning" ? "সকালের আমল" : "সন্ধ্যার আমল";
    case "dua.occasion":
      return DUA_LABEL[i.occasion];
    case "dua.afterSalah":
      return "নামাজের পরের যিকির";
    case "dua.kursi":
      return "আয়াতুল কুরসি";
    case "dua.qul":
      return "তিন কুল";
    case "dua.counter":
      return "গোনার পর্দা";
    case "search":
      return `“${i.query.trim()}” খোঁজো`;
    case "hadith.number":
      return hadithLabel(i.query.trim());
    case "bookmarks":
      return "আমার বুকমার্ক";
    case "bookmark.this":
      return "এটা বুকমার্ক করো";
    case "qibla":
      return "কিবলা কোন দিকে";
    case "date.today":
      return "আজ কত তারিখ";
    case "date.hijri":
      return "আজ হিজরি কত তারিখ";
    case "date.bangla":
      return "আজ বাংলা কত তারিখ";
    case "fast.sehri":
      return "সাহরি কখন শেষ";
    case "fast.iftar":
      return "ইফতার কখন";
    case "fast.next":
      return "পরের নফল রোজা কবে";
    case "ramadan.left":
      return "রমজান আর কত দিন বাকি";
    case "khatm.today":
      return "আজ কত পারা পড়তে হবে";
    case "khatm.done":
      return "আজকের অংশ পড়া হয়েছে";
    case "khatm.start":
      return i.days !== null ? `${bn(i.days)} দিনে খতম শুরু করো` : "খতম শুরু করো";
    case "qada.madeUp":
      return `${QADA_OF[i.kind]} একটা কাযা আদায় করেছি`;
    case "reminders.pause":
      if (i.days === null) return i.scope === "salah" ? "নামাজের রিমাইন্ডার বন্ধ রাখো" : "সব রিমাইন্ডার বন্ধ রাখো";
      return long ? `${bn(i.days)} দিন ${i.scope === "salah" ? "নামাজের" : "সব"} রিমাইন্ডার বন্ধ রাখো` : `${bn(i.days)} দিন`;
    case "reminders.resume":
      return "রিমাইন্ডার আবার চালু করো";
    case "reminders.next":
      return "পরের রিমাইন্ডার কখন";
    case "reminder.set":
      return `${deedOf(i.deed)?.title ?? ""} রিমাইন্ডার ${i.on ? "চালু" : "বন্ধ"} করো`.trim();
    case "text.size":
      return `${i.which === "ar" ? "আরবি লেখা" : "লেখা"} ${i.step > 0 ? "বড়" : "ছোট"} করো`;
    case "theme":
      return i.theme === "dark" ? "অন্ধকার রং" : "আলো রং";
    case "open":
      return PAGE_LABEL[i.page];
    case "help":
      return "কী কী বলা যায়";
    case "cancel":
      return "বাতিল";
    case "yes":
      return "হ্যাঁ";
    case "no":
      return "না";
    case "never":
      return NEVER_LABEL[i.what];
  }
}

export const BN: Words = {
  needPlace: () => "এর জন্য আপনার এলাকা জানা দরকার। এলাকা বাছাই করার পাতা খুলে দিচ্ছি।",
  noTimes: () => "আপনার এলাকায় আজ এই সময়টা হিসাব করা যাচ্ছে না।",

  prayerAt: (p, c, wait) => `${PRAYER_BN[p]}, ${when(c)}।${wait !== null ? ` আর ${durationBn(wait, "up")} বাকি।` : ""}`,
  runningNote: (p, left) => `এখন ${PRAYER_BN_OF[p]} ওয়াক্ত চলছে${left !== null ? `, শেষ হতে আর ${durationBn(left, "down")}` : ""}।`,
  prayerRunning: (p, start, left) =>
    `${PRAYER_BN_OF[p]} ওয়াক্ত চলছে, শুরু হয়েছে ${whenAt(start)}।${left !== null ? ` শেষ হতে আর ${durationBn(left, "down")}।` : ""}`,
  prayerBegan: (p, start) => `${PRAYER_BN[p]} শুরু হয়েছে ${whenAt(start)}।`,
  midnightNote: (c) => `মধ্যরাত ${bare(c)}`,
  prayerWindow: (p, start, end) => `${PRAYER_BN_OF[p]} ওয়াক্ত শুরু হবে ${whenAt(start)}, শেষ হবে ${whenAt(end)}।`,
  prayerEnd: (p, end) => `${PRAYER_BN_OF[p]} ওয়াক্ত শেষ হবে ${whenAt(end)}।`,
  prayerStarts: (p, start) => `${PRAYER_BN_OF[p]} ওয়াক্ত শুরু হবে ${whenAt(start)}।`,
  todayTimes: (list) => `${list.map(({ p, c }) => `${PRAYER_BN[p]} ${bare(c)}`).join(", ")}।`,
  areaNote: (place) => `এলাকা: ${place}`,
  ticked: (p, late) => `${late ? "গতকালের " : ""}${PRAYER_IN[p]} টিক দেওয়া হলো।`,
  tickAlready: (p, late) => `${late ? "গতকালের " : ""}${PRAYER_IN[p]} আগেই টিক দেওয়া আছে।`,
  notBegun: (p, start) => `${PRAYER_BN_OF[p]} সময় এখনো হয়নি। শুরু হবে ${whenAt(start)}।`,
  unticked: (p, late) => `${late ? "গতকালের " : ""}${PRAYER_BN_OF[p]} টিক তুলে দেওয়া হলো।`,
  untickNone: (p, late) => `${late ? "গতকালের " : ""}${PRAYER_IN[p]} কোনো টিক দেওয়া নেই।`,
  forbidden: (sunrise, noon, sunset) =>
    `আজকের নিষিদ্ধ সময়গুলো দেখাচ্ছি। সূর্যোদয় ${bare(sunrise)}, ঠিক দুপুর ${bare(noon)}, সূর্যাস্ত ${bare(sunset)}।`,
  forbiddenNote: () => "সূত্র: সহীহ মুসলিম ৮৩১",
  jumuah: (day, key, dhuhr, begun, jamaat) =>
    `${day === 0 ? "আজ জুমা।" : day === 1 ? `কাল জুমা, ${dayMonthBn(key)}।` : `পরের জুমা ${dayMonthBn(key)}।`}` +
    ` যোহরের ওয়াক্ত শুরু ${begun ? "হয়েছে" : "হবে"} ${at(dhuhr)}।` +
    (jamaat ? ` আপনার দেওয়া জামাতের সময় ${clock(jamaat)}।` : ""),

  noSurah: () => "এই নম্বরের কোনো সূরা নেই। সূরা আছে ১ থেকে ১১৪ পর্যন্ত।",
  surahOpened: (s) => `${surahName(s)} খোলা হলো।`,
  ayahOpened: (s, a) => `${surahName(s)}, আয়াত ${bn(a)}।`,
  ayahMissing: (s, count) => `${surahName(s)}, এতে আয়াত ${bn(count)}টি। পুরো সূরাটা খুলে দিচ্ছি।`,
  listening: (s, from) => (from > 1 ? `${surahName(s)}, আয়াত ${bn(from)} থেকে শুরু হচ্ছে।` : `${surahName(s)} শুরু হচ্ছে।`),
  reciterNote: (id) => `ক্বারী: ${RECITERS[id].name}`,
  paraOpened: (para, s, a) => `${ordinalBn(para)} পারা শুরু ${surahName(s)}${a > 1 ? `, আয়াত ${bn(a)}` : ""} থেকে।`,
  noPara: () => "পারা আছে ১ থেকে ৩০ পর্যন্ত। কোন পারা, আবার বলুন।",
  continueFrom: (s, a) => `${surahName(s)}, আয়াত ${bn(a)} থেকে।`,
  noLastRead: () => "আগে কোথায় পড়া থেমেছিল, তা এখনো রাখা নেই। কুরআনের পাতা খুলে দিচ্ছি।",
  noSurahHere: () => "এখন কোনো সূরা খোলা নেই। কুরআনের পাতা খুলে দিচ্ছি।",
  lastSurah: () => `এটাই শেষ সূরা, ${surahName(114)}।`,
  firstSurah: () => `এটাই প্রথম সূরা, ${surahName(1)}।`,
  nothingPlaying: () => "এখন কোনো তিলাওয়াত চলছে না।",
  alreadyPaused: () => "তিলাওয়াত থামানোই আছে।",
  alreadyPlaying: () => "তিলাওয়াত চলছে।",
  pausedNote: () => "তিলাওয়াত থামানো হলো।",
  resumedNote: () => "তিলাওয়াত আবার চলছে।",
  stoppedNote: () => "তিলাওয়াত বন্ধ করা হলো।",
  meaningNote: (s, a) => `${surahName(s)}, আয়াত ${bn(a)}-এর অর্থ পড়া হচ্ছে।`,
  noAyahHere: () => "কোন আয়াত, তা বোঝা গেল না। সূরাটা খুলে আয়াতটা পর্দায় আনুন, তারপর আবার বলুন।",
  reciterChanged: (id) => `ক্বারী বদলানো হলো। এখন ${RECITERS[id].name}।`,
  reciterAlready: (id) => `ক্বারী আগে থেকেই ${RECITERS[id].name}।`,
  reciterKind: (id) => RECITERS[id].note ?? null,
  rateSet: (rate) => (rate === 0.8 ? "এখন থেকে অর্থ একটু ধীরে পড়া হবে।" : "এখন থেকে অর্থ স্বাভাবিক গতিতে পড়া হবে।"),
  rateAlready: (rate) => (rate === 0.8 ? "অর্থ আগে থেকেই ধীরে পড়া হচ্ছে।" : "অর্থ আগে থেকেই স্বাভাবিক গতিতে পড়া হচ্ছে।"),
  rateNote: () => "আয়াতের পরে অর্থ শোনা (অর্থসহ) চালু থাকলে এটা কাজে লাগবে।",

  adhkarOpened: () => "সকাল-সন্ধ্যার আমল খোলা হলো।",
  duaShown: (o) => DUA_SHOWN[o],
  afterSalah: () => "নামাজের পরের যিকির দেখাচ্ছি।",
  kursi: () => "আয়াতুল কুরসি দেখাচ্ছি।",
  qul: () => "তিন কুল দেখাচ্ছি।",
  counterOpened: () => "গোনার পর্দা খোলা হলো।",
  counterNote: () => "গোনা হবে বড় বোতাম চেপে, কণ্ঠে নয়।",

  searching: (q) => `“${q}” খুঁজে দেখাচ্ছি।`,
  searchingUnsaid: () => "যা বলেছেন, তা খুঁজে দেখাচ্ছি।",
  searchEmpty: () => "কী খুঁজবেন, তা শোনা যায়নি। খোঁজার পাতা খুলে দিচ্ছি।",
  searchNote: (q) => `খোঁজা হচ্ছে: ${q}`,
  bookNumber: (b) => `${bookQueryLabel(b, b.collection ? COLLECTION_BY_SLUG[b.collection]?.bn : undefined)}।`,
  hadithNumber: (c, ref) => `${COLLECTION_BY_SLUG[c]?.bn ?? "হাদিস"} ${bnHadithNumber(ref)}।`,
  jumpOpened: () => "খুলে দিচ্ছি।",
  bookmarksShown: () => "আপনার বুকমার্কগুলো।",
  bookmarkCount: (n) => `মোট ${bn(n)}টি বুকমার্ক`,
  noBookmarks: () => "এখনো কোনো বুকমার্ক নেই। কুরআনের পাতা খুলে দিচ্ছি।",
  bookmarked: (s, a) => `${surahName(s)}, আয়াত ${bn(a)} বুকমার্ক করা হলো।`,
  bookmarkAlready: (s, a) => `${surahName(s)}, আয়াত ${bn(a)} আগেই বুকমার্ক করা আছে।`,

  qibla: (direction) => `${direction}। ফোন সমান করে ধরুন।`,
  qiblaNote: (bearing) => `${degreesBn(bearing)}, উত্তর থেকে ঘড়ির কাঁটার দিকে মেপে`,
  nearKaaba: () => "আপনার বাছাই করা এলাকা কাবার খুব কাছে, তাই এখানে কোনো দিক বলা হয় না। কাছের মসজিদের কিবলা দেখে নিন।",
  todayIs: (key) => `আজ ${weekdayOf(key)}, ${fullDate(key)}।`,
  otherDates: (h, b) => `${hijriLabel(h)}${b ? ` · ${banglaLabel(b)}` : ""}`,
  hijriIs: (h) => `আজ ${bn(h.day)} ${HIJRI_MONTHS_BN[h.month - 1]}, ${bn(h.year)} হিজরি।`,
  banglaIs: (b) => `আজ ${bn(b.day)} ${BANGLA_MONTHS[b.month - 1]}, ${bn(b.year)} বঙ্গাব্দ।`,
  banglaNotHere: () => "বাংলা তারিখ দেখানো হয় শুধু বাংলাদেশের এলাকার জন্য।",

  sehriEnds: (c) => `${c.day === 1 ? "কাল" : "আজ"} সাহরির শেষ সময় ${clock(c)}।`,
  iftarAt: (c) => `${c.day === 1 ? "কাল" : "আজ"} ইফতার ${at(c)}।`,
  fastTimesNote: (sehri, iftar) => `যিনি রোজা রাখছেন, তাঁর জন্য: সাহরি শেষ ${clock(sehri)}, ইফতার ${clock(iftar)}।`,
  nextFast: (day, key) =>
    day === 0
      ? `পরের নফল রোজা আজ, ${dayMonthBn(key)}।`
      : day === 1
        ? `পরের নফল রোজা কাল ${weekdayOf(key)}, ${dayMonthBn(key)}।`
        : `পরের নফল রোজা ${weekdayOf(key)}, ${dayMonthBn(key)}।`,
  nextFastNote: (kind, sehri) => `${FAST_TITLES[kind]} · সাহরি শেষ ${clock(sehri)}`,
  noFastAhead: () => "সামনের এক বছরে আপনার বেছে নেওয়া কোনো নফল রোজা পাওয়া গেল না। আমল পাতায় রোজাগুলো বেছে নেওয়া যায়।",
  ramadanDay: (day) => `আজ রমজানের ${ordinalBn(day)} দিন।`,
  ramadanIn: (days, key) =>
    days === 1 ? `কাল থেকে রমজান, প্রথম রোজা ${dayMonthBn(key)}।` : `রমজান শুরু হতে আর ${bn(days)} দিন বাকি। প্রথম রোজা ${dayMonthBn(key)}।`,
  moonNote: () => "চাঁদ দেখার ওপর এক দিন আগে-পরে হতে পারে।",

  noKhatm: () => "খতমের কোনো পরিকল্পনা এখনো নেই। “৩০ দিনে খতম শুরু করো” বললেই শুরু করা যায়।",
  khatmToday: (paras) => `আজ ${parasBn(paras)} পারা।`,
  khatmTodayDone: () => "আজকের অংশ পড়া হয়ে গেছে।",
  khatmComplete: () => "খতম সম্পূর্ণ হয়েছে।",
  khatmNote: (done, para, s, a) => `${bn(done)}/${bn(PARAS)} পারা পড়া হয়েছে · ${ordinalBn(para)} পারা শুরু ${surahName(s)}${a > 1 ? `, আয়াত ${bn(a)}` : ""} থেকে`,
  khatmMarked: (paras, completes) =>
    `আজকের অংশ, ${parasBn(paras)} পারা, পড়া হয়েছে বলে চিহ্ন দেওয়া হলো।${completes ? " খতম সম্পূর্ণ হলো।" : ""}`,
  khatmAsk: (days, end, today) => `${bn(days)} দিনে খতমের পরিকল্পনা শুরু হবে, শেষ হবে ${dateFrom(end, today)}। ঠিক আছে?`,
  khatmAskNote: (days, replacing) => `${paceBn(1, days)}।${replacing ? " এখনকার পরিকল্পনার জায়গায় নতুনটা শুরু হবে।" : ""}`,
  khatmYes: () => "হ্যাঁ, শুরু করুন",
  khatmStarted: (paras) => `খতমের পরিকল্পনা শুরু হলো। আজ ${parasBn(paras)} পারা।`,
  khatmBadDays: () => "কত দিনে খতম করবেন, তা বোঝা গেল না। আবার বলুন, যেমন “৩০ দিনে খতম শুরু করো”।",
  khatmTooLong: (max) => `সবচেয়ে বেশি ${bn(max)} দিনের পরিকল্পনা করা যায়।`,

  qadaOff: () => "কাযার হিসাব চালু নেই। আমল পাতায় চালু করা যায়, পাতাটা খুলে দিচ্ছি।",
  qadaUnchanged: (kind) => `${QADA_OF[kind]} কাযা: কিছু বদলানো হয়নি।`,
  qadaNoneLeftNote: (kind) => `${QADA_OF[kind]} কাযার হিসাবে বাকি কিছু লেখা নেই।`,
  qadaMadeUp: (kind) => `${QADA_OF[kind]} কাযা থেকে একটা কমানো হলো।`,
  qadaLeftNote: (kind, left) => `${QADA_OF[kind]} কাযা বাকি: ${bn(left)}`,

  pauseHowLong: () => "কত দিনের জন্য বন্ধ রাখবেন?",
  pauseAsk: (scope, until) => `${PAUSE_SCOPE_BN[scope]} রিমাইন্ডার ${dayMonthBn(until)} পর্যন্ত বন্ধ থাকবে। ঠিক আছে?`,
  pauseSpan: (days, until, back) =>
    `${bn(days)} দিন: ${days === 1 ? "শুধু আজ" : days === 2 ? "আজ আর কাল" : days === 3 ? "আজ, কাল আর পরশু" : `আজ থেকে ${dayMonthBn(until)}`}। ${dayMonthBn(back)} থেকে নিজেই আবার চালু হবে।`,
  pauseLimit: (max) => `সবচেয়ে বেশি ${bn(max)} দিন বন্ধ রাখা যায়।`,
  pauseReplaces: (p) => `এখন ${dayMonthBn(p.until)} পর্যন্ত বিরতি চলছে, তার জায়গায় এটা থাকবে।`,
  pauseSehriAlarm: () => "সাহরির অ্যালার্ম চালু থাকবে। সেটাও বন্ধ করতে বলুন “সব রিমাইন্ডার বন্ধ রাখো”।",
  pauseYes: () => "হ্যাঁ, বন্ধ রাখুন",
  pauseDone: (scope, until) => `${PAUSE_SCOPE_BN[scope]} রিমাইন্ডার ${dayMonthBn(until)} পর্যন্ত বন্ধ রাখা হলো।`,
  pauseAlready: (p) => `${PAUSE_SCOPE_BN[p.scope]} রিমাইন্ডার আগেই ${dayMonthBn(p.until)} পর্যন্ত বন্ধ আছে।`,
  resumeNone: () => "এখন কোনো রিমাইন্ডার বন্ধ নেই।",
  resumed: () => "রিমাইন্ডার আবার চালু হলো।",
  reminderName: (o) =>
    o.deedId === "salah" && o.prayer ? PRAYER_BN[o.prayer] : o.deedId === "jumuah" ? deedTitle("jumuah") : reminderTitle(o),
  nextReminder: (name, c) => `পরের রিমাইন্ডার ${name}, ${when(c)}।`,
  laterReminders: (items) => `তারপর ${items.map((i) => `${i.name}, ${when(i.c)}`).join(" · ")}`,
  noDeeds: () => "এখনো কোনো রিমাইন্ডার চালু নেই। আমল পাতায় বেছে নেওয়া যায়, পাতাটা খুলে দিচ্ছি।",
  noRemindersSoon: () => "আজ আর কাল কোনো রিমাইন্ডার নেই।",
  remindersPaused: (p) => `${PAUSE_SCOPE_BN[p.scope]} রিমাইন্ডার ${dayMonthBn(p.until)} পর্যন্ত বন্ধ আছে।`,
  unknownDeed: () => "এমন কোনো রিমাইন্ডার পাওয়া গেল না। আমল পাতা খুলে দিচ্ছি, সেখান থেকে বেছে নিন।",
  deedAlready: (id, on) => `“${deedTitle(id)}” রিমাইন্ডার আগেই ${on ? "চালু" : "বন্ধ"} আছে।`,
  deedAsk: (id, on) => `“${deedTitle(id)}” রিমাইন্ডার ${on ? "চালু" : "বন্ধ"} হবে। ঠিক আছে?`,
  deedBlurb: (id) => deedOf(id)?.blurb ?? null,
  deedYes: (on) => (on ? "হ্যাঁ, চালু করুন" : "হ্যাঁ, বন্ধ করুন"),
  deedDone: (id, on) => `“${deedTitle(id)}” রিমাইন্ডার ${on ? "চালু" : "বন্ধ"} হলো।`,

  textChanged: (which, step) => `${which === "ar" ? "আরবি লেখা" : "লেখা"} একটু ${step > 0 ? "বড়" : "ছোট"} করা হলো।`,
  textAtEnd: (which, step) => `${which === "ar" ? "আরবি লেখা" : "লেখা"} ${step > 0 ? "সবচেয়ে বড়" : "সবচেয়ে ছোট"} করাই আছে।`,
  textNote: (scale) => `এখন ${bn(Math.round(scale * 100))}%`,
  themeSet: (theme) => (theme === "dark" ? "অন্ধকার রং চালু হলো।" : "আলো রং চালু হলো।"),
  themeAlready: (theme) => (theme === "dark" ? "অন্ধকার রং আগেই চালু আছে।" : "আলো রং আগেই চালু আছে।"),

  opened: (page) => PAGE_OPENED[page],
  never: () => "এটা ভয়েসে করা হয় না। পাতাটা খুলে দিচ্ছি, সেখানে নিজে করুন।",
  neverShare: () => "এটা ভয়েসে করা হয় না। যা পাঠাতে চান, তার পাশের শেয়ার বোতাম চাপুন।",

  choose: (n) => (n === 1 ? "এটা বলতে চেয়েছেন?" : "কোনটা বলতে চেয়েছেন?"),
  religious: () => "এমন প্রশ্নের উত্তর অ্যাপ নিজে দেয় না। এ বিষয়ের হাদিস দেখাচ্ছি। মাসআলার জন্য একজন আলেমকে জিজ্ঞেস করুন।",
  none: () => "দুঃখিত, বুঝতে পারিনি। এগুলোর কোনোটা বলতে চেয়েছিলেন?",
  help: () => "যা যা বলতে পারেন, দেখাচ্ছি।",
  cancel: () => "ঠিক আছে।",
  notAsked: () => "এখন কিছু জিজ্ঞেস করা হয়নি।",
  declined: () => "ঠিক আছে, কিছু বদলানো হলো না।",
  noButton: () => "না",
  label,
};
