/**
 * Voice control's lines in English, for those who chose English as "ভয়েসের ভাষা" (the pages stay in Bengali).
 * The same answers as say-bn.ts, said the way English is: "Asr, 3:35 pm. 40 minutes left." Names that the
 * app only has in Bengali (the deeds, the fasts, the reciters, the months) are given their usual English forms
 * here; nothing about the religion is added that the Bengali doesn't say.
 */
import type { FastKind, PrayerName } from "@/content/deeds";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { SURAH_NAMES_EN } from "@/content/surah-names";
import type { BookEdition, BookQuery } from "@/lib/book-numbers";
import { parseBookQuery } from "@/lib/book-numbers";
import { PARAS } from "@/lib/khatm";
import type { ReciterId } from "@/lib/recitation";
import { parseJump } from "@/lib/search-shared";
import type { Pause } from "@/lib/settings";
import type { QadaKind } from "@/lib/store";
import { parseYmd, weekday } from "@/lib/time";
import type { DuaOccasion, Intent, NeverByVoice, VoicePageId } from "./types";
import type { Clock, Words } from "./plan-words";

const PRAYER: Record<PrayerName, string> = { fajr: "Fajr", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha" };
/** "Fajr qada", "qada fasts". */
const qadaName = (kind: QadaKind) => (kind === "fast" ? "qada fasts" : `${PRAYER[kind]} qada`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const HIJRI_MONTHS = [
  "Muharram",
  "Safar",
  "Rabi al-Awwal",
  "Rabi al-Thani",
  "Jumada al-Ula",
  "Jumada al-Akhirah",
  "Rajab",
  "Shaban",
  "Ramadan",
  "Shawwal",
  "Dhul Qadah",
  "Dhul Hijjah",
];
/** bangla-date.ts BANGLA_MONTHS, as they are spelt in English. */
const BANGLA_MONTHS = ["Boishakh", "Joishtho", "Asharh", "Srabon", "Bhadro", "Ashwin", "Kartik", "Ogrohayon", "Poush", "Magh", "Falgun", "Choitro"];

/** recitation.ts RECITERS' names. */
const RECITER: Record<ReciterId, { name: string; note: string | null }> = {
  alafasy: { name: "Mishary Rashid Alafasy", note: null },
  husary_muallim: { name: "Mahmoud Khalil Al-Husary", note: "Muallim: a slow recitation for learning" },
  minshawi_teacher: { name: "Muhammad Siddiq Al-Minshawi", note: "A recitation for learning" },
};

/** message.ts FAST_TITLES. */
const FAST: Record<FastKind, string> = {
  monthu: "The Monday and Thursday fast",
  white: "The fast of the white days",
  arafah: "The fast of the Day of Arafah",
  ashura: "The Ashura fast",
  shawwal: "The six fasts of Shawwal",
};

/** content/deeds.ts titles. */
const DEED: Record<string, string> = {
  salah: "Five daily prayers",
  jamaah: "Prayer in congregation at the mosque",
  jumuah: "Jumu'ah prayer",
  ramadan: "Ramadan fasting",
  zakat: "Paying zakat",
  quran: "Daily Quran recitation",
  adhkar: "Morning and evening dhikr",
  tahajjud: "Tahajjud",
  istighfar: "Istighfar and tawbah",
  salawat: "Salawat on the Prophet",
  "fasting-sunnah": "Voluntary fasts",
  sadaqah: "Regular charity",
  parents: "Kindness to parents",
  kinship: "Keeping ties of kinship",
  neighbours: "Rights of neighbours",
  anger: "Controlling anger",
  truth: "Truthfulness and keeping promises",
  backbiting: "Backbiting and tale-bearing",
  gaze: "Guarding the gaze and chastity",
  riba: "Interest and unlawful earnings",
  intoxicants: "Intoxicants",
  arrogance: "Arrogance",
  hijab: "Hijab and modesty",
};

/** book-numbers.ts EDITION_BN. */
const EDITION: Record<BookEdition, string> = { ap: "Adhunik Prokashoni", if: "Islamic Foundation" };

/** qibla.ts directionWords' eight directions. */
const DIRECTION: Record<string, string> = {
  উত্তর: "north",
  "উত্তর-পূর্ব": "north-east",
  পূর্ব: "east",
  "দক্ষিণ-পূর্ব": "south-east",
  দক্ষিণ: "south",
  "দক্ষিণ-পশ্চিম": "south-west",
  পশ্চিম: "west",
  "উত্তর-পশ্চিম": "north-west",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** "3:35 pm", "9 am". */
const clock = (c: Clock) => `${c.h % 12 || 12}${c.m ? `:${pad2(c.m)}` : ""} ${c.h < 12 ? "am" : "pm"}`;
/** "5:06 am tomorrow". */
const when = (c: Clock) => `${clock(c)}${c.day === 1 ? " tomorrow" : c.day === -1 ? " yesterday" : ""}`;
const at = (c: Clock) => `at ${when(c)}`;

/** home.ts durationBn in English: "1 hour 20 minutes"; what is left counts down ("less than a minute"), a wait up. */
function duration(ms: number, round: "down" | "up"): string {
  const mins = Math.max(0, round === "down" ? Math.floor(ms / 60_000) : Math.ceil(ms / 60_000));
  if (round === "down" && mins === 0) return "less than a minute";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return plural(m, "minute");
  return m ? `${plural(h, "hour")} ${plural(m, "minute")}` : plural(h, "hour");
}

const surahName = (s: number) => `Surah ${SURAH_NAMES_EN[s - 1] ?? s}`;
const dayMonth = (key: string) => {
  const { m, d } = parseYmd(key);
  return `${d} ${MONTHS[m - 1]}`;
};
const fullDate = (key: string) => `${dayMonth(key)} ${parseYmd(key).y}`;
const dateFrom = (key: string, today: string) => (key.slice(0, 4) === today.slice(0, 4) ? dayMonth(key) : fullDate(key));
const weekdayOf = (key: string) => WEEKDAYS[weekday(parseYmd(key))];
const deedName = (id: string) => DEED[id] ?? id;

/** khatm.ts parasBn in English: "13", "13 and 14", "13 to 15", "2, 5 and 9". */
function paras(list: number[]): string {
  if (list.length >= 3 && list.every((p, i) => i === 0 || p === list[i - 1] + 1)) return `${list[0]} to ${list[list.length - 1]}`;
  return list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : String(list[0] ?? "");
}

/** khatm.ts paceBn in English, for a plan from para 1. */
function pace(from: number, span: number): string {
  const plan = PARAS - from + 1;
  const d = Math.max(1, Math.round(span));
  const p = plan / d;
  if (Number.isInteger(p)) return `${plural(p, "juz")} a day`;
  if (p > 1) return `${Math.floor(p)} or ${Math.ceil(p)} juz a day`;
  const per = d / plan;
  if (Number.isInteger(per)) return `One juz every ${per} days`;
  return per < 1.5 ? "About one juz a day" : `One juz about every ${Math.round(per)} days`;
}

const scopeWords = (scope: Pause["scope"]) => (scope === "salah" ? "Only the prayer reminders" : "All reminders");

/** The direction from qibla.ts directionWords ("পশ্চিমে, একটু উত্তর ঘেঁষে") in English. */
function directionEn(words: string): string | null {
  const m = /^(.+?)ে(?:, একটু (.+?) ঘেঁষে)?$/.exec(words.trim());
  const dir = m ? DIRECTION[m[1]] : undefined;
  if (!dir) return null;
  const lean = m?.[2] ? DIRECTION[m[2]] : undefined;
  return `To the ${dir}${lean ? `, a little toward the ${lean}` : ""}`;
}

const DUA_SHOWN: Record<DuaOccasion, string> = {
  salah: "Here are the duas after salah.",
  sleep: "Here are the duas for sleeping and waking up.",
  home: "Here is the dua for leaving home.",
  masjid: "Here are the duas for entering and leaving the mosque.",
  eating: "Here are the duas for eating.",
  iftar: "Here is the dua for iftar.",
  toilet: "Here is the dua for the toilet.",
  travel: "Here are the duas for travel.",
  distress: "Here are the duas for worry and hardship.",
  wudu: "Here is the dua after wudu.",
  adhan: "Here is the dua after the adhan.",
  anger: "Here is the dua for when you are angry.",
  rain: "Here is the dua for rain.",
  istighfar: "Here is Sayyid al-Istighfar.",
};

const DUA_LABEL: Record<DuaOccasion, string> = {
  salah: "Duas after salah",
  sleep: "Duas for sleep",
  home: "Dua for leaving home",
  masjid: "Duas for the mosque",
  eating: "Duas for eating",
  iftar: "Dua for iftar",
  toilet: "Dua for the toilet",
  travel: "Duas for travel",
  distress: "Duas in hardship",
  wudu: "Dua after wudu",
  adhan: "Dua after the adhan",
  anger: "Dua when angry",
  rain: "Dua for rain",
  istighfar: "Sayyid al-Istighfar",
};

const PAGE_OPENED: Record<VoicePageId, string> = {
  home: "Opening today's page.",
  quran: "Opening the Quran.",
  hadith: "Opening the hadith.",
  search: "Opening search.",
  amal: "Opening the Amal page.",
  qibla: "Opening the qibla direction.",
  ramadan: "Opening the Ramadan page.",
  dua: "Opening duas and dhikr.",
  adhkar: "Opening the morning and evening adhkar.",
  quranDuas: "Opening the duas of the Quran.",
  khatm: "Opening the khatm plan.",
  qada: "Opening the qada count.",
  bookmarks: "Your bookmarks.",
  voiceHelp: "Here's what you can say.",
  about: "Opening the principles and sources page.",
  privacy: "Opening the privacy page.",
  status: "Opening the page that checks everything is working.",
};

const PAGE_LABEL: Record<VoicePageId, string> = {
  home: "Open today's page",
  quran: "Open the Quran",
  hadith: "Open the hadith",
  search: "Open search",
  amal: "Open the Amal page",
  qibla: "Open the qibla direction",
  ramadan: "Open the Ramadan page",
  dua: "Open duas and dhikr",
  adhkar: "Open the morning and evening adhkar",
  quranDuas: "Open the duas of the Quran",
  khatm: "Open the khatm plan",
  qada: "Open the qada count",
  bookmarks: "My bookmarks",
  voiceHelp: "What can I say",
  about: "Open principles and sources",
  privacy: "Open privacy",
  status: "Check everything is working",
};

const NEVER_LABEL: Record<NeverByVoice, string> = {
  erase: "Erase all data",
  restore: "Restore from a backup",
  qadaTotals: "Write the qada totals",
  method: "Change the prayer time method",
  madhab: "Change the madhab",
  share: "Share",
};

/** A Bengali book's number: "Sahih al-Bukhari, Adhunik Prokashoni 695". */
const bookLabel = (b: BookQuery) => `${b.collection ? `${COLLECTION_BY_SLUG[b.collection]?.en ?? ""}, ` : ""}${EDITION[b.edition]} ${b.num}`;

const surahLabel = (s: number, a: number | null) => `${SURAH_NAMES_EN[s - 1] ? `${surahName(s)} (${s})` : surahName(s)}${a !== null ? `, ayah ${a}` : ""}`;

/** A spoken hadith number's label: the book's, else what parseJump opens, else what was said. */
function hadithLabel(q: string): string {
  const book = parseBookQuery(q);
  if (book) return bookLabel(book);
  const jump = parseJump(q);
  if (!jump) return q;
  const quran = /^\/quran\/(\d{1,3})\/?(?:#(\d{1,3}))?$/.exec(jump.href);
  if (quran) return surahLabel(Number(quran[1]), quran[2] ? Number(quran[2]) : null);
  const hadith = /^\/hadith\/(?:view\/?\?c=([a-z0-9]+)&r=([^&#]+)|([a-z0-9]+)\/([^/?#]+)\/?)$/.exec(jump.href);
  if (hadith) {
    const slug = hadith[1] ?? hadith[3];
    const ref = decodeURIComponent(hadith[2] ?? hadith[4]);
    return `${COLLECTION_BY_SLUG[slug]?.en ?? "Hadith"} ${ref}`;
  }
  return q;
}

function label(i: Intent, long: boolean): string {
  switch (i.id) {
    case "prayer.next":
      return "When is the next prayer";
    case "prayer.today":
      return "Today's prayer times";
    case "prayer.when":
      return `When is ${PRAYER[i.prayer]}`;
    case "prayer.tick":
      return `I prayed ${PRAYER[i.prayer]}`;
    case "prayer.untick":
      return `Untick ${PRAYER[i.prayer]}`;
    case "prayer.forbidden":
      return "When are the forbidden times";
    case "prayer.jumuah":
      return "When is Jumu'ah";
    case "quran.open":
      return surahLabel(i.surah, i.ayah);
    case "quran.listen":
      return `Play ${SURAH_NAMES_EN[i.surah - 1] ? `${surahName(i.surah)} (${i.surah})` : surahName(i.surah)}${i.ayah !== null ? ` from ayah ${i.ayah}` : ""}`;
    case "quran.para":
      return `Juz ${i.para}`;
    case "quran.pause":
      return "Pause";
    case "quran.resume":
      return "Resume";
    case "quran.stop":
      return "Stop the recitation";
    case "quran.nextSurah":
      return "Next surah";
    case "quran.prevSurah":
      return "Previous surah";
    case "quran.continue":
      return "Where I stopped reading";
    case "quran.meaning":
      return "The meaning of this ayah";
    case "quran.reciter":
      return "Change the reciter";
    case "quran.slower":
      return "Read slower";
    case "quran.normalSpeed":
      return "Read at normal speed";
    case "dua.adhkar":
      return i.time === "morning" ? "Morning adhkar" : "Evening adhkar";
    case "dua.occasion":
      return DUA_LABEL[i.occasion];
    case "dua.afterSalah":
      return "Dhikr after salah";
    case "dua.kursi":
      return "Ayat al-Kursi";
    case "dua.qul":
      return "The three Quls";
    case "dua.counter":
      return "The counter";
    case "search":
      return `Search “${i.query.trim()}”`;
    case "hadith.number":
      return hadithLabel(i.query.trim());
    case "bookmarks":
      return "My bookmarks";
    case "bookmark.this":
      return "Bookmark this";
    case "qibla":
      return "Which way is the qibla";
    case "date.today":
      return "Today's date";
    case "date.hijri":
      return "Today's Hijri date";
    case "date.bangla":
      return "Today's Bengali date";
    case "fast.sehri":
      return "When does sehri end";
    case "fast.iftar":
      return "When is iftar";
    case "fast.next":
      return "When is the next voluntary fast";
    case "ramadan.left":
      return "How long until Ramadan";
    case "khatm.today":
      return "What to read today";
    case "khatm.done":
      return "Today's portion is read";
    case "khatm.start":
      return i.days !== null ? `Start a khatm in ${plural(i.days, "day")}` : "Start a khatm";
    case "qada.madeUp":
      return i.kind === "fast" ? "I made up one qada fast" : `I made up one ${PRAYER[i.kind]} qada`;
    case "reminders.pause":
      if (i.days === null) return i.scope === "salah" ? "Pause the prayer reminders" : "Pause all reminders";
      return long ? `Pause ${i.scope === "salah" ? "the prayer" : "all"} reminders for ${plural(i.days, "day")}` : plural(i.days, "day");
    case "reminders.resume":
      return "Turn the reminders back on";
    case "reminders.next":
      return "When is the next reminder";
    case "reminder.set":
      return `Turn ${i.on ? "on" : "off"} “${deedName(i.deed)}”`;
    case "text.size":
      return `Make the ${i.which === "ar" ? "Arabic text" : "text"} ${i.step > 0 ? "bigger" : "smaller"}`;
    case "theme":
      return i.theme === "dark" ? "Dark colours" : "Light colours";
    case "open":
      return PAGE_LABEL[i.page];
    case "help":
      return "What can I say";
    case "cancel":
      return "Cancel";
    case "yes":
      return "Yes";
    case "no":
      return "No";
    case "never":
      return NEVER_LABEL[i.what];
  }
}

export const EN: Words = {
  needPlace: () => "For this I need to know your area. Opening the page to choose it.",
  noTimes: () => "This time can't be worked out for your area today.",

  prayerAt: (p, c, wait) => `${PRAYER[p]}, ${when(c)}.${wait !== null ? ` ${duration(wait, "up")} left.` : ""}`,
  runningNote: (p, left) => `${PRAYER[p]} time is running now${left !== null ? `, ${duration(left, "down")} left` : ""}.`,
  prayerRunning: (p, start, left) =>
    `${PRAYER[p]} time is running. It began ${at(start)}.${left !== null ? ` ${duration(left, "down")} left.` : ""}`,
  prayerBegan: (p, start) => `${PRAYER[p]} began ${at(start)}.`,
  midnightNote: (c) => `Middle of the night: ${clock(c)}`,
  prayerWindow: (p, start, end) => `${PRAYER[p]} begins ${at(start)} and ends ${at(end)}.`,
  prayerEnd: (p, end) => `${PRAYER[p]} time ends ${at(end)}.`,
  prayerStarts: (p, start) => `${PRAYER[p]} begins ${at(start)}.`,
  todayTimes: (list) => `${list.map(({ p, c }) => `${PRAYER[p]} ${clock(c)}`).join(", ")}.`,
  areaNote: (place) => `Area: ${place}`,
  ticked: (p, late) => `${late ? "Yesterday's " : ""}${PRAYER[p]} is ticked.`,
  tickAlready: (p, late) => `${late ? "Yesterday's " : ""}${PRAYER[p]} is already ticked.`,
  notBegun: (p, start) => `${PRAYER[p]} time hasn't begun yet. It begins ${at(start)}.`,
  unticked: (p, late) => `The tick on ${late ? "yesterday's " : ""}${PRAYER[p]} is taken off.`,
  untickNone: (p, late) => `${late ? "Yesterday's " : ""}${PRAYER[p]} isn't ticked.`,
  forbidden: (sunrise, noon, sunset) =>
    `Here are today's forbidden times. Sunrise ${clock(sunrise)}, midday ${clock(noon)}, sunset ${clock(sunset)}.`,
  forbiddenNote: () => "Source: Sahih Muslim 831",
  jumuah: (day, key, dhuhr, begun, jamaat) =>
    `${day === 0 ? "Jumu'ah is today." : day === 1 ? `Jumu'ah is tomorrow, ${dayMonth(key)}.` : `The next Jumu'ah is on ${dayMonth(key)}.`}` +
    ` Dhuhr time ${begun ? "began" : "begins"} at ${clock(dhuhr)}.` +
    (jamaat ? ` Your mosque's Jumu'ah jamaat is at ${clock(jamaat)}.` : ""),

  noSurah: () => "There's no surah with that number. The surahs go from 1 to 114.",
  surahOpened: (s) => `Opening ${surahName(s)}.`,
  ayahOpened: (s, a) => `${surahName(s)}, ayah ${a}.`,
  ayahMissing: (s, count) => `${surahName(s)} has ${plural(count, "ayah")}. Opening the whole surah.`,
  listening: (s, from) => (from > 1 ? `Starting ${surahName(s)} from ayah ${from}.` : `Starting ${surahName(s)}.`),
  reciterNote: (id) => `Reciter: ${RECITER[id].name}`,
  paraOpened: (para, s, a) => `Juz ${para} starts at ${surahName(s)}${a > 1 ? `, ayah ${a}` : ""}.`,
  noPara: () => "The juz go from 1 to 30. Which one? Please say it again.",
  continueFrom: (s, a) => `${surahName(s)}, from ayah ${a}.`,
  noLastRead: () => "There's no saved place where you stopped reading yet. Opening the Quran page.",
  noSurahHere: () => "No surah is open right now. Opening the Quran page.",
  lastSurah: () => `This is the last surah, ${surahName(114)}.`,
  firstSurah: () => `This is the first surah, ${surahName(1)}.`,
  nothingPlaying: () => "No recitation is playing right now.",
  alreadyPaused: () => "The recitation is already paused.",
  alreadyPlaying: () => "The recitation is playing.",
  pausedNote: () => "Recitation paused.",
  resumedNote: () => "Recitation playing again.",
  stoppedNote: () => "Recitation stopped.",
  meaningNote: (s, a) => `Reading the meaning of ${surahName(s)}, ayah ${a}.`,
  noAyahHere: () => "I couldn't tell which ayah. Open the surah, bring the ayah onto the screen, then say it again.",
  reciterChanged: (id) => `Reciter changed. Now ${RECITER[id].name}.`,
  reciterAlready: (id) => `${RECITER[id].name} is already the reciter.`,
  reciterKind: (id) => RECITER[id].note,
  rateSet: (rate) => (rate === 0.8 ? "From now on, the meaning will be read a little slower." : "From now on, the meaning will be read at normal speed."),
  rateAlready: (rate) => (rate === 0.8 ? "The meaning is already read slowly." : "The meaning is already read at normal speed."),
  rateNote: () => "This is for the meaning read after each ayah, when that is turned on.",

  adhkarOpened: () => "Opening the morning and evening adhkar.",
  duaShown: (o) => DUA_SHOWN[o],
  afterSalah: () => "Here is the dhikr after salah.",
  kursi: () => "Here is Ayat al-Kursi.",
  qul: () => "Here are the three Quls.",
  counterOpened: () => "The counter is open.",
  counterNote: () => "Count by tapping the big button, not by voice.",

  searching: (q) => `Searching for “${q}”.`,
  searchingUnsaid: () => "Searching for what you said.",
  searchEmpty: () => "I didn't hear what to search for. Opening the search page.",
  searchNote: (q) => `Searching: ${q}`,
  bookNumber: (b) => `${bookLabel(b)}.`,
  hadithNumber: (c, ref) => `${COLLECTION_BY_SLUG[c]?.en ?? "Hadith"} ${ref}.`,
  jumpOpened: () => "Opening it.",
  bookmarksShown: () => "Your bookmarks.",
  bookmarkCount: (n) => plural(n, "bookmark"),
  noBookmarks: () => "There are no bookmarks yet. Opening the Quran page.",
  bookmarked: (s, a) => `${surahName(s)}, ayah ${a} is bookmarked.`,
  bookmarkAlready: (s, a) => `${surahName(s)}, ayah ${a} is already bookmarked.`,

  qibla: (direction) => `${directionEn(direction) ?? "The direction is on the screen"}. Hold the phone flat.`,
  qiblaNote: (bearing) => `${Math.round(bearing) % 360}°, measured clockwise from north`,
  nearKaaba: () => "The area you chose is very close to the Kaaba, so no direction is given here. Please follow the qibla of a nearby mosque.",
  todayIs: (key) => `Today is ${weekdayOf(key)}, ${fullDate(key)}.`,
  otherDates: (h, b) => `${h.day} ${HIJRI_MONTHS[h.month - 1]} ${h.year} AH${b ? ` · ${b.day} ${BANGLA_MONTHS[b.month - 1]} ${b.year}` : ""}`,
  hijriIs: (h) => `Today is ${h.day} ${HIJRI_MONTHS[h.month - 1]}, ${h.year} Hijri.`,
  banglaIs: (b) => `Today is ${b.day} ${BANGLA_MONTHS[b.month - 1]}, ${b.year} in the Bengali calendar.`,
  banglaNotHere: () => "The Bengali date is shown only for areas in Bangladesh.",

  sehriEnds: (c) => `Sehri ${c.day === 1 ? "tomorrow" : "today"} ends at ${clock(c)}.`,
  iftarAt: (c) => `Iftar ${c.day === 1 ? "tomorrow" : "today"} is at ${clock(c)}.`,
  fastTimesNote: (sehri, iftar) => `For anyone fasting that day: sehri ends ${clock(sehri)}, iftar ${clock(iftar)}.`,
  nextFast: (day, key) =>
    day === 0
      ? `The next voluntary fast is today, ${dayMonth(key)}.`
      : day === 1
        ? `The next voluntary fast is tomorrow, ${weekdayOf(key)} ${dayMonth(key)}.`
        : `The next voluntary fast is on ${weekdayOf(key)}, ${dayMonth(key)}.`,
  nextFastNote: (kind, sehri) => `${FAST[kind]} · sehri ends ${clock(sehri)}`,
  noFastAhead: () => "None of the voluntary fasts you chose comes in the next year. You can choose them on the Amal page.",
  ramadanDay: (day) => `Today is day ${day} of Ramadan.`,
  ramadanIn: (days, key) =>
    days === 1 ? `Ramadan begins tomorrow. The first fast is on ${dayMonth(key)}.` : `Ramadan begins in ${days} days. The first fast is on ${dayMonth(key)}.`,
  moonNote: () => "It can be a day earlier or later, by the sighting of the moon.",

  noKhatm: () => "There's no khatm plan yet. Say “start a khatm in 30 days” to begin one.",
  khatmToday: (list) => `Today: juz ${paras(list)}.`,
  khatmTodayDone: () => "Today's portion is read.",
  khatmComplete: () => "The khatm is complete.",
  khatmNote: (done, para, s, a) => `${done}/${PARAS} juz read · Juz ${para} starts at ${surahName(s)}${a > 1 ? `, ayah ${a}` : ""}`,
  khatmMarked: (list, completes) => `Today's portion, juz ${paras(list)}, is marked as read.${completes ? " The khatm is complete." : ""}`,
  khatmAsk: (days, end, today) => `A khatm plan of ${plural(days, "day")} will start, ending on ${dateFrom(end, today)}. Is that OK?`,
  khatmAskNote: (days, replacing) => `${pace(1, days)}.${replacing ? " It takes the place of the plan you have now." : ""}`,
  khatmYes: () => "Yes, start it",
  khatmStarted: (list) => `The khatm plan has started. Today: juz ${paras(list)}.`,
  khatmBadDays: () => "I couldn't tell in how many days. Please say it again, for example “start a khatm in 30 days”.",
  khatmTooLong: (max) => `A plan can be at most ${max} days long.`,

  qadaOff: () => "The qada count isn't turned on. It can be turned on on the Amal page; opening it.",
  qadaUnchanged: (kind) => `${capital(qadaName(kind))}: nothing was changed.`,
  qadaNoneLeftNote: (kind) => `Nothing is written as left in the ${qadaName(kind)} count.`,
  qadaMadeUp: (kind) => (kind === "fast" ? "One qada fast is marked made up." : `One ${PRAYER[kind]} qada is marked made up.`),
  qadaLeftNote: (kind, left) => `${capital(qadaName(kind))} left: ${left}`,

  pauseHowLong: () => "For how many days?",
  pauseAsk: (scope, until) => `${scopeWords(scope)} will be off until ${dayMonth(until)}. Is that OK?`,
  pauseSpan: (days, until, back) =>
    `${plural(days, "day")}: ${days === 1 ? "today only" : days === 2 ? "today and tomorrow" : days === 3 ? "today, tomorrow and the day after" : `today to ${dayMonth(until)}`}. They come back on by themselves on ${dayMonth(back)}.`,
  pauseLimit: (max) => `They can be off for at most ${max} days.`,
  pauseReplaces: (p) => `A pause until ${dayMonth(p.until)} is on now; this one takes its place.`,
  pauseSehriAlarm: () => "The sehri alarm stays on. To pause it too, say “pause all reminders”.",
  pauseYes: () => "Yes, pause them",
  pauseDone: (scope, until) => `${scopeWords(scope)} are off until ${dayMonth(until)}.`,
  pauseAlready: (p) => `${scopeWords(p.scope)} are already off until ${dayMonth(p.until)}.`,
  resumeNone: () => "No reminders are paused right now.",
  resumed: () => "Reminders are back on.",
  reminderName: (o) => {
    const p = o.prayer;
    switch (o.deedId) {
      case "salah":
        return p ? PRAYER[p] : DEED.salah;
      case "jamaah":
        if (!p) return DEED.jamaah;
        return p === "dhuhr" && /^\d{4}-\d{2}-\d{2}$/.test(o.day) && weekday(parseYmd(o.day)) === 5
          ? "Jumu'ah at the mosque"
          : `${PRAYER[p]} in congregation at the mosque`;
      case "ramadan":
        if (o.occasion === "tarawih") return "Tarawih time";
        if (o.occasion === "qadr") return o.hijri ? `Night ${o.hijri.day} begins` : "An odd night of the last ten";
        return p === "fajr" ? "Sehri time" : DEED.ramadan;
      case "fasting-sunnah":
        if (o.occasion && Object.prototype.hasOwnProperty.call(FAST, o.occasion)) {
          const fast = FAST[o.occasion as FastKind];
          return o.occasion === "ashura" && o.hijri ? `${fast} (${o.hijri.day} Muharram)` : fast;
        }
        return DEED["fasting-sunnah"];
      case "adhkar":
        return p === "fajr" ? "Morning dhikr" : "Evening dhikr";
      case "tahajjud":
        return "The last third of the night";
      default:
        return DEED[o.deedId] ?? "A reminder";
    }
  },
  nextReminder: (name, c) => `Next reminder: ${name}, ${when(c)}.`,
  laterReminders: (items) => `After that: ${items.map((i) => `${i.name}, ${when(i.c)}`).join(" · ")}`,
  noDeeds: () => "No reminders are on yet. You can choose them on the Amal page; opening it.",
  noRemindersSoon: () => "There are no reminders today or tomorrow.",
  remindersPaused: (p) => `${scopeWords(p.scope)} are off until ${dayMonth(p.until)}.`,
  unknownDeed: () => "I couldn't find that reminder. Opening the Amal page so you can choose there.",
  deedAlready: (id, on) => `The “${deedName(id)}” reminder is already ${on ? "on" : "off"}.`,
  deedAsk: (id, on) => `The “${deedName(id)}” reminder will be turned ${on ? "on" : "off"}. Is that OK?`,
  // the deeds' descriptions are only in Bengali: none is made up here
  deedBlurb: () => null,
  deedYes: (on) => (on ? "Yes, turn it on" : "Yes, turn it off"),
  deedDone: (id, on) => `The “${deedName(id)}” reminder is ${on ? "on" : "off"}.`,

  textChanged: (which, step) => `The ${which === "ar" ? "Arabic text" : "text"} is a little ${step > 0 ? "bigger" : "smaller"} now.`,
  textAtEnd: (which, step) => `The ${which === "ar" ? "Arabic text" : "text"} is already at its ${step > 0 ? "biggest" : "smallest"}.`,
  textNote: (scale) => `Now ${Math.round(scale * 100)}%`,
  themeSet: (theme) => (theme === "dark" ? "Dark colours are on." : "Light colours are on."),
  themeAlready: (theme) => (theme === "dark" ? "Dark colours are already on." : "Light colours are already on."),

  opened: (page) => PAGE_OPENED[page],
  never: () => "This isn't done by voice. Opening the page so you can do it there yourself.",
  neverShare: () => "This isn't done by voice. Tap the share button next to what you want to send.",

  choose: (n) => (n === 1 ? "Did you mean this?" : "Which did you mean?"),
  religious: () => "The app doesn't answer questions like this by itself. Here are hadith on the subject. For the ruling, please ask a scholar.",
  none: () => "Sorry, I didn't understand. Did you mean one of these?",
  help: () => "Here's what you can say.",
  cancel: () => "Okay.",
  notAsked: () => "Nothing was asked just now.",
  declined: () => "Okay, nothing was changed.",
  noButton: () => "No",
  label,
};
