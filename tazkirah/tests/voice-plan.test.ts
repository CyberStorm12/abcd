import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { banglaDate, banglaLabel } from "@/lib/bangla-date";
import { bn, pad2 } from "@/lib/bn";
import { HIJRI_MONTHS_BN, hijriLabel, hijriOf } from "@/lib/hijri";
import { durationBn, nextReminders, sunMoments } from "@/lib/home";
import { hadithHref, quranHref } from "@/lib/hrefs";
import { KHATM_HREF, endAfter, khatmDay, newKhatm, ordinalBn, type Khatm } from "@/lib/khatm";
import { PAUSE_DAYS, dayMonthBn, pauseUntil } from "@/lib/pause";
import { dayTimes, timeSettings } from "@/lib/prayer";
import { QADA_KINDS } from "@/lib/qada";
import { degreesBn, directionWords, qiblaBearing } from "@/lib/qibla";
import { ramadanStart } from "@/lib/ramadan";
import { RECITER_IDS, RECITERS } from "@/lib/recitation";
import { DEFAULT_SETTINGS, PRAYERS, PRAYER_BN, type Place, type Settings } from "@/lib/settings";
import { hasArabic } from "@/lib/speech";
import { filled, type AppState } from "@/lib/store";
import { dayIndex, hhmmIn, ymdKey } from "@/lib/time";
import { intentLabel, planFor } from "@/lib/voice/plan";
import {
  ADHKAR_HREF,
  AREA_HREF,
  BACKUP_HREF,
  BOOKMARKS_HREF,
  COUNTER_HREF,
  DEEDS_HREF,
  DUA_ANCHOR,
  KURSI_HREF,
  PAGE_HREF,
  QADA_HREF,
  QIBLA_HREF,
  QUL_HREF,
  QURAN_HREF,
  SEARCH_HREF,
  VOICE_HELP_HREF,
  duaHref,
  searchHref,
} from "@/lib/voice/plan-hrefs";
import {
  DUA_OCCASIONS,
  INTENT_CLASS,
  VOICE_PAGES,
  type Intent,
  type IntentId,
  type NeverByVoice,
  type Plan,
  type PlanContext,
  type Understood,
  type VoiceLang,
} from "@/lib/voice/types";

/* ───────────────────────────── the seeded user: Dhaka, 3 December 2026 (a Thursday) ───────────────────────────── */

const TZ = "Asia/Dhaka";
const DHAKA: Place = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: TZ };
const SETTINGS: Settings = { ...DEFAULT_SETTINGS, place: DHAKA, method: "karachi", madhab: "hanafi", hijriAdjust: -1 };
const TODAY = "2026-12-03";
const DAY = { y: 2026, m: 12, d: 3 };

/** Moments of the day in Dhaka (UTC+6). */
const AT = {
  beforeFajr: new Date("2026-12-02T21:00:00Z"), // 3:00 am
  morning: new Date("2026-12-03T03:10:00Z"), // 9:10 am
  afternoon: new Date("2026-12-03T08:55:00Z"), // 2:55 pm, before Asr
  afterAsr: new Date("2026-12-03T09:40:00Z"), // 3:40 pm
  night: new Date("2026-12-03T15:00:00Z"), // 9:00 pm
};

const TS = timeSettings(SETTINGS, DHAKA);
const T = dayTimes(TS, DAY);

function state(over: Partial<AppState> = {}, settings: Partial<Settings> = {}): AppState {
  return filled({ onboarded: true, ...over, settings: { ...SETTINGS, ...settings } });
}

function ctx(over: Partial<PlanContext> = {}): PlanContext {
  return { lang: "bn", now: AT.afternoon, app: state(), page: "home", reader: null, listening: null, pending: null, ...over };
}

const plan = (intent: Intent, c: Partial<PlanContext> = {}) => planFor({ kind: "intent", intent, heard: "" }, ctx(c));

/** "৩টা ৩৫": a time of the day as the lines say it without its part of the day. */
function bare(d: Date): string {
  const [h, m] = hhmmIn(d, TZ).split(":").map(Number);
  return `${bn(h % 12 || 12)}টা${m ? ` ${bn(pad2(m))}` : ""}`;
}

/** Every line that may be said aloud. */
const saidLines = (p: Plan) => [p.say, p.ask?.question, p.ask?.done].filter((x): x is string => typeof x === "string");

/** A digit after the word কাযা/qada: a count said aloud. */
const QADA_COUNT = /(কাযা|qada)\D{0,3}[0-9০-৯]/i;

/* ───────────────────────────── the example lines ───────────────────────────── */

test("the app's own times are the ones the example lines name", () => {
  assert.equal(hhmmIn(T.fajr, TZ), "05:06");
  assert.equal(hhmmIn(T.dhuhr, TZ), "11:50");
  assert.equal(hhmmIn(T.asr, TZ), "15:35");
  assert.equal(hhmmIn(T.maghrib, TZ), "17:11");
  assert.equal(hhmmIn(T.iftar, TZ), "17:11");
  assert.equal(hhmmIn(T.isha, TZ), "18:31");
  assert.equal(directionWords(qiblaBearing(DHAKA.lat, DHAKA.lng)), "পশ্চিমে, একটু উত্তর ঘেঁষে");
});

test("the next prayer: «আসর, বিকেল ৩টা ৩৫। আর ৪০ মিনিট বাকি।», and in English", () => {
  const app = state({ tracks: { [TODAY]: ["fajr", "dhuhr"] } });
  const p = plan({ id: "prayer.next" }, { app });
  assert.equal(p.say, "আসর, বিকেল ৩টা ৩৫। আর ৪০ মিনিট বাকি।");
  assert.equal(p.say, `${PRAYER_BN.asr}, বিকেল ${bare(T.asr)}। আর ${durationBn(T.asr.getTime() - AT.afternoon.getTime(), "up")} বাকি।`);
  assert.equal(p.note, undefined, "Dhuhr is ticked: nothing due is named");
  assert.equal(p.effect, undefined);
  assert.equal(plan({ id: "prayer.next" }, { app, lang: "en" }).say, "Asr, 3:35 pm. 40 minutes left.");

  // Dhuhr still unticked: what is left of its time is shown, as the home's card leads with it
  const due = plan({ id: "prayer.next" }, { app: state({ tracks: {} }) });
  assert.equal(due.say, "আসর, বিকেল ৩টা ৩৫। আর ৪০ মিনিট বাকি।");
  assert.equal(due.note, `এখন যোহরের ওয়াক্ত চলছে, শেষ হতে আর ${durationBn(T.ends.dhuhr.getTime() - AT.afternoon.getTime(), "down")}।`);

  // reminders paused (their reason never asked): no prayer named as due, no wait counted
  const paused = plan({ id: "prayer.next" }, { app: state({}, { pause: { until: "2026-12-05", scope: "salah" } }) });
  assert.equal(paused.say, "আসর, বিকেল ৩টা ৩৫।");
  assert.equal(paused.note, undefined);
});

test("today's times, the forbidden moments and Jumu'ah", () => {
  const today = plan({ id: "prayer.today" });
  assert.equal(today.say, "ফজর ৫টা ০৬, যোহর ১১টা ৫০, আসর ৩টা ৩৫, মাগরিব ৫টা ১১, এশা ৬টা ৩১।");
  assert.equal(today.say, `${PRAYERS.map((p) => `${PRAYER_BN[p]} ${bare(T[p])}`).join(", ")}।`);
  assert.equal(today.note, "এলাকা: ঢাকা");

  const sun = sunMoments(TS, DAY);
  const forbidden = plan({ id: "prayer.forbidden" });
  assert.equal(forbidden.say, `আজকের নিষিদ্ধ সময়গুলো দেখাচ্ছি। সূর্যোদয় ${bare(sun.sunrise)}, ঠিক দুপুর ${bare(sun.noon)}, সূর্যাস্ত ${bare(sun.sunset)}।`);
  assert.ok(forbidden.say.startsWith("আজকের নিষিদ্ধ সময়গুলো দেখাচ্ছি।"));
  assert.equal(forbidden.note, "সূত্র: সহীহ মুসলিম ৮৩১");

  // Thursday: tomorrow's; on Friday morning, today's, with the mosque's jamaat when it is set
  assert.ok(plan({ id: "prayer.jumuah" }).say.startsWith("কাল জুমা, ৪ ডিসেম্বর। যোহরের ওয়াক্ত শুরু হবে দুপুর ১১টা"));
  const friday = plan({ id: "prayer.jumuah" }, { now: new Date("2026-12-04T03:00:00Z"), app: state({}, { jamaat: { jumuah: "13:15" } }) });
  assert.ok(friday.say.startsWith("আজ জুমা। যোহরের ওয়াক্ত শুরু হবে দুপুর ১১টা"), friday.say);
  assert.ok(friday.say.endsWith("আপনার দেওয়া জামাতের সময় দুপুর ১টা ১৫।"), friday.say);
  // after Friday's Dhuhr time ends: the next Friday
  assert.ok(plan({ id: "prayer.jumuah" }, { now: new Date("2026-12-04T11:00:00Z") }).say.startsWith("পরের জুমা ১১ ডিসেম্বর।"));
  assert.equal(plan({ id: "prayer.jumuah" }, { lang: "en" }).say.startsWith("Jumu'ah is tomorrow, 4 December. Dhuhr time begins at 11:5"), true);
});

test("asking when a prayer is: running, ahead, or tomorrow's", () => {
  const asr = plan({ id: "prayer.when", prayer: "asr" }, { now: AT.afterAsr });
  assert.equal(asr.say, `আসরের ওয়াক্ত চলছে, শুরু হয়েছে বিকেল ৩টা ৩৫-এ। শেষ হতে আর ${durationBn(T.ends.asr.getTime() - AT.afterAsr.getTime(), "down")}।`);
  // Isha's end is never named: only the middle of the night, while it is ahead
  const isha = plan({ id: "prayer.when", prayer: "isha" }, { now: AT.night });
  assert.equal(isha.say, "এশার ওয়াক্ত চলছে, শুরু হয়েছে সন্ধ্যা ৬টা ৩১-এ।");
  assert.equal(isha.note, `মধ্যরাত ${bare(T.middleOfNight)}`);
  assert.equal(plan({ id: "prayer.when", prayer: "isha" }, { now: AT.beforeFajr }).say, "এশার ওয়াক্ত চলছে, শুরু হয়েছে গতকাল সন্ধ্যা ৬টা ৩১-এ।");
  assert.ok(plan({ id: "prayer.when", prayer: "fajr" }, { now: AT.morning }).say.startsWith("ফজর, কাল ভোর ৫টা"));
  assert.equal(plan({ id: "prayer.when", prayer: "maghrib" }, { now: AT.morning }).say.startsWith("মাগরিব, সন্ধ্যা ৫টা ১১।"), true);
  assert.ok(plan({ id: "prayer.when", prayer: "asr" }, { now: AT.night, lang: "en" }).say.startsWith("Asr, 3:35 pm tomorrow."));
});

test("asking when a prayer ends: its start and its end, never the start alone with what is left", () => {
  const end = (prayer: (typeof PRAYERS)[number]): Intent => ({ id: "prayer.when", prayer, end: true });
  assert.equal(hhmmIn(T.ends.asr, TZ), "17:10");
  // "আসর কখন শেষ" at 2:55 pm, before Asr: when it begins, and when it ends
  const asr = plan(end("asr"));
  assert.equal(asr.say, "আসরের ওয়াক্ত শুরু হবে বিকেল ৩টা ৩৫-এ, শেষ হবে বিকেল ৫টা ১০-এ।");
  assert.ok(!asr.say.includes("বাকি"), "no wait is counted, so the start is never taken for the end");
  assert.equal(asr.effect, undefined);
  assert.equal(plan(end("asr"), { lang: "en" }).say, "Asr begins at 3:35 pm and ends at 5:10 pm.");
  // "মাগরিবের ওয়াক্ত কতক্ষণ থাকে": the same for Maghrib
  assert.equal(plan(end("maghrib")).say, `মাগরিবের ওয়াক্ত শুরু হবে সন্ধ্যা ৫টা ১১-তে, শেষ হবে সন্ধ্যা ${bare(T.ends.maghrib)}-এ।`);
  // Fajr asked about in the afternoon: tomorrow's
  assert.ok(plan(end("fajr")).say.startsWith("ফজরের ওয়াক্ত শুরু হবে কাল ভোর ৫টা"), plan(end("fajr")).say);
  assert.ok(plan(end("fajr")).say.includes(", শেষ হবে কাল সকাল ৬টা"), plan(end("fajr")).say);
  // while it runs: what is left of it, as before
  const running = plan(end("asr"), { now: AT.afterAsr });
  assert.equal(running.say, `আসরের ওয়াক্ত চলছে, শুরু হয়েছে বিকেল ৩টা ৩৫-এ। শেষ হতে আর ${durationBn(T.ends.asr.getTime() - AT.afterAsr.getTime(), "down")}।`);
  // reminders paused: its end, with no wait counted
  const paused = plan(end("asr"), { now: AT.afterAsr, app: state({}, { pause: { until: "2026-12-05", scope: "salah" } }) });
  assert.equal(paused.say, "আসরের ওয়াক্ত শেষ হবে বিকেল ৫টা ১০-এ।");
  // Isha's end is never named: when it begins, and the middle of the night as the note
  const isha = plan(end("isha"));
  assert.equal(isha.say, "এশার ওয়াক্ত শুরু হবে সন্ধ্যা ৬টা ৩১-এ।");
  assert.equal(isha.note, `মধ্যরাত ${bare(T.middleOfNight)}`);
  assert.equal(plan(end("isha"), { lang: "en" }).say, "Isha begins at 6:31 pm.");
});

test("ticking a prayer: «যোহরে টিক দেওয়া হলো।» on the prayer day, never before its time or twice", () => {
  const p = plan({ id: "prayer.tick", prayer: "dhuhr" });
  assert.equal(p.say, "যোহরে টিক দেওয়া হলো।");
  assert.deepEqual(p.effect, { kind: "tick", day: TODAY, prayer: "dhuhr", on: true });
  assert.equal(plan({ id: "prayer.tick", prayer: "dhuhr" }, { lang: "en" }).say, "Dhuhr is ticked.");

  const twice = plan({ id: "prayer.tick", prayer: "dhuhr" }, { app: state({ tracks: { [TODAY]: ["dhuhr"] } }) });
  assert.equal(twice.say, "যোহরে আগেই টিক দেওয়া আছে।");
  assert.equal(twice.effect, undefined);

  const early = plan({ id: "prayer.tick", prayer: "asr" });
  assert.equal(early.say, "আসরের সময় এখনো হয়নি। শুরু হবে বিকেল ৩টা ৩৫-এ।");
  assert.equal(early.effect, undefined);

  // after midnight, before Fajr: the prayer day is yesterday's (prayerDayOf)
  const late = plan({ id: "prayer.tick", prayer: "isha" }, { now: AT.beforeFajr });
  assert.equal(late.say, "গতকালের এশায় টিক দেওয়া হলো।");
  assert.deepEqual(late.effect, { kind: "tick", day: "2026-12-02", prayer: "isha", on: true });
  // and "ফজর" then is the one ahead, not yesterday's
  const fajr = plan({ id: "prayer.tick", prayer: "fajr" }, { now: AT.beforeFajr });
  assert.equal(fajr.say, "ফজরের সময় এখনো হয়নি। শুরু হবে ভোর ৫টা ০৬-এ।");
  assert.equal(fajr.effect, undefined);

  const untick = plan({ id: "prayer.untick", prayer: "dhuhr" }, { app: state({ tracks: { [TODAY]: ["dhuhr"] } }) });
  assert.equal(untick.say, "যোহরের টিক তুলে দেওয়া হলো।");
  assert.deepEqual(untick.effect, { kind: "tick", day: TODAY, prayer: "dhuhr", on: false });
  const none = plan({ id: "prayer.untick", prayer: "asr" });
  assert.equal(none.say, "আসরে কোনো টিক দেওয়া নেই।");
  assert.equal(none.effect, undefined);
});

test("the Quran: «সূরা ইয়াসীন শুরু হচ্ছে।», «সূরা আল-বাকারা, আয়াত ২৫৫।», «সূরা আল-কাহফ, আয়াত ৪৫ থেকে।»", () => {
  const listen = plan({ id: "quran.listen", surah: 36, ayah: null });
  assert.equal(listen.say, "সূরা ইয়াসীন শুরু হচ্ছে।");
  assert.equal(listen.href, quranHref(36));
  assert.deepEqual(listen.effect, { kind: "play", surah: 36, ayah: 1 });
  assert.equal(listen.note, `ক্বারী: ${RECITERS.alafasy.name}`);
  const from = plan({ id: "quran.listen", surah: 18, ayah: 10 });
  assert.equal(from.say, "সূরা আল-কাহফ, আয়াত ১০ থেকে শুরু হচ্ছে।");
  assert.deepEqual(from.effect, { kind: "play", surah: 18, ayah: 10 });
  assert.equal(from.href, quranHref(18, 10));
  // an ayah the surah doesn't have: nothing is played from a guess
  const missing = plan({ id: "quran.listen", surah: 36, ayah: 90 });
  assert.equal(missing.effect, undefined);
  assert.equal(missing.say, "সূরা ইয়াসীন, এতে আয়াত ৮৩টি। পুরো সূরাটা খুলে দিচ্ছি।");

  const open = plan({ id: "quran.open", surah: 2, ayah: 255 });
  assert.equal(open.say, "সূরা আল-বাকারা, আয়াত ২৫৫।");
  assert.equal(open.href, quranHref(2, 255));
  assert.equal(plan({ id: "quran.open", surah: 18, ayah: null }).say, "সূরা আল-কাহফ খোলা হলো।");
  assert.equal(plan({ id: "quran.open", surah: 0, ayah: null }).say, "এই নম্বরের কোনো সূরা নেই। সূরা আছে ১ থেকে ১১৪ পর্যন্ত।");

  const cont = plan({ id: "quran.continue" }, { app: state({ lastRead: { surah: 18, ayah: 45 } }) });
  assert.equal(cont.say, "সূরা আল-কাহফ, আয়াত ৪৫ থেকে।");
  assert.equal(cont.href, quranHref(18, 45));
  const never = plan({ id: "quran.continue" });
  assert.equal(never.href, QURAN_HREF);
  assert.ok(never.say.startsWith("আগে কোথায় পড়া থেমেছিল"));

  assert.equal(plan({ id: "quran.para", para: 13 }).say, "১৩তম পারা শুরু সূরা ইউসুফ, আয়াত ৫৩ থেকে।");
  assert.equal(plan({ id: "quran.para", para: 13 }).href, quranHref(12, 53));
  assert.equal(plan({ id: "quran.para", para: 30 }).href, quranHref(78));
  assert.equal(plan({ id: "quran.para", para: 31 }).href, undefined);
});

test("the next and the surah before: from the reader, else what plays, else where reading stopped", () => {
  const reader = { surah: 36, ayah: 12, state: "idle" as const };
  assert.equal(plan({ id: "quran.nextSurah" }, { reader }).href, quranHref(37));
  assert.equal(plan({ id: "quran.prevSurah" }, { reader }).say, `সূরা ${SURAH_NAMES_BN[34]} খোলা হলো।`);
  assert.equal(plan({ id: "quran.nextSurah" }, { listening: { surah: 18, ayah: 3, state: "playing" } }).href, quranHref(19));
  assert.equal(plan({ id: "quran.nextSurah" }, { app: state({ lastRead: { surah: 2, ayah: 1 } }) }).href, quranHref(3));
  assert.equal(plan({ id: "quran.nextSurah" }, { reader: { surah: 114, ayah: null, state: "idle" } }).say, "এটাই শেষ সূরা, সূরা আন-নাস।");
  assert.equal(plan({ id: "quran.prevSurah" }, { reader: { surah: 1, ayah: null, state: "idle" } }).say, "এটাই প্রথম সূরা, সূরা আল-ফাতিহা।");
  const nowhere = plan({ id: "quran.nextSurah" });
  assert.equal(nowhere.href, QURAN_HREF);
  assert.equal(nowhere.effect, undefined);
});

test("the player: pause, resume, stop act on what plays; nothing playing is said so", () => {
  const playing = { surah: 36, ayah: 4, state: "playing" as const };
  const paused = { surah: 36, ayah: 4, state: "paused" as const };
  for (const id of ["quran.pause", "quran.resume", "quran.stop"] as const) {
    const p = plan({ id });
    assert.equal(p.say, "এখন কোনো তিলাওয়াত চলছে না।");
    assert.equal(p.effect, undefined);
  }
  assert.deepEqual(plan({ id: "quran.pause" }, { listening: playing }).effect, { kind: "listen", action: "pause" });
  // "থামো" says nothing (the spec: "কিছু বলবে না, শুধু থামবে"): its line is only shown
  const pause = plan({ id: "quran.pause" }, { listening: playing });
  assert.equal(pause.say, "", "nothing is said as the recitation stops");
  assert.equal(pause.note, "তিলাওয়াত থামানো হলো।");
  assert.equal(plan({ id: "quran.pause" }, { listening: playing, lang: "en" }).say, "");
  assert.deepEqual(plan({ id: "quran.pause" }, { reader: { ...playing, ayah: 4 } }).effect, { kind: "listen", action: "pause" });
  assert.equal(plan({ id: "quran.pause" }, { listening: paused }).effect, undefined);
  const resume = plan({ id: "quran.resume" }, { listening: paused });
  assert.deepEqual(resume.effect, { kind: "listen", action: "resume" });
  assert.equal(resume.say, "", "nothing is said over the recitation going on");
  assert.equal(resume.note, "তিলাওয়াত আবার চলছে।");
  assert.deepEqual(plan({ id: "quran.stop" }, { listening: paused }).effect, { kind: "listen", action: "stop" });
  assert.equal(plan({ id: "quran.stop" }, { listening: playing }).say, "তিলাওয়াত বন্ধ করা হলো।");
  // the reader open with nothing started: "আবার চালাও" plays it from its ayah
  assert.deepEqual(plan({ id: "quran.resume" }, { reader: { surah: 67, ayah: 5, state: "idle" } }).effect, { kind: "play", surah: 67, ayah: 5 });
});

test("the meaning, the reciter and the meaning's speed", () => {
  const meaning = plan({ id: "quran.meaning" }, { reader: { surah: 2, ayah: 255, state: "idle" } });
  assert.deepEqual(meaning.effect, { kind: "speakMeaning", surah: 2, ayah: 255 });
  assert.equal(meaning.say, "");
  assert.equal(meaning.note, "সূরা আল-বাকারা, আয়াত ২৫৫-এর অর্থ পড়া হচ্ছে।");
  assert.deepEqual(plan({ id: "quran.meaning" }, { listening: { surah: 1, ayah: 3, state: "paused" } }).effect, { kind: "speakMeaning", surah: 1, ayah: 3 });
  const nowhere = plan({ id: "quran.meaning" }, { reader: { surah: 2, ayah: null, state: "idle" } });
  assert.equal(nowhere.effect, undefined);
  assert.ok(nowhere.say.includes("আবার বলুন"));

  // each "ক্বারী বদলাও" moves to the next of RECITER_IDS, round
  RECITER_IDS.forEach((id, i) => {
    const next = RECITER_IDS[(i + 1) % RECITER_IDS.length];
    const p = plan({ id: "quran.reciter" }, { app: state({ reciter: id }) });
    assert.deepEqual(p.effect, { kind: "reciter", id: next });
    assert.equal(p.say, `ক্বারী বদলানো হলো। এখন ${RECITERS[next].name}।`);
  });
  // a reciter named ("মিনশাবির কণ্ঠে") is that one, from whichever reciter is current; the current one, no change
  for (const from of RECITER_IDS) {
    for (const to of RECITER_IDS) {
      const p = plan({ id: "quran.reciter", reciter: to }, { app: state({ reciter: from }) });
      if (from === to) {
        assert.equal(p.effect, undefined, `${from} → ${to}`);
        assert.equal(p.say, `ক্বারী আগে থেকেই ${RECITERS[to].name}।`);
      } else {
        assert.deepEqual(p.effect, { kind: "reciter", id: to }, `${from} → ${to}`);
        assert.equal(p.say, `ক্বারী বদলানো হলো। এখন ${RECITERS[to].name}।`);
      }
    }
  }
  assert.equal(plan({ id: "quran.reciter", reciter: "husary_muallim" }, { app: state({ reciter: "husary_muallim" }), lang: "en" }).say, "Mahmoud Khalil Al-Husary is already the reciter.");

  assert.deepEqual(plan({ id: "quran.slower" }).effect, { kind: "listenRate", rate: 0.8 });
  assert.equal(plan({ id: "quran.slower" }, { app: state({ listen: { rate: 0.8 } }) }).effect, undefined);
  assert.deepEqual(plan({ id: "quran.normalSpeed" }, { app: state({ listen: { rate: 0.8 } }) }).effect, { kind: "listenRate", rate: 1 });
  assert.equal(plan({ id: "quran.normalSpeed" }).effect, undefined);
});

test("duas and dhikr open their own sections; the counter only opens", () => {
  assert.equal(plan({ id: "dua.adhkar", time: "morning" }).say, "সকাল-সন্ধ্যার আমল খোলা হলো।");
  assert.equal(plan({ id: "dua.adhkar", time: "evening" }).href, ADHKAR_HREF);
  assert.equal(plan({ id: "dua.occasion", occasion: "travel" }).say, "সফরের দোয়াগুলো দেখাচ্ছি।");
  assert.equal(plan({ id: "dua.afterSalah" }).href, duaHref("salah"));
  assert.equal(plan({ id: "dua.kursi" }).href, KURSI_HREF);
  assert.equal(plan({ id: "dua.qul" }).href, QUL_HREF);
  const counter = plan({ id: "dua.counter" });
  assert.equal(counter.say, "গোনার পর্দা খোলা হলো।");
  assert.equal(counter.href, COUNTER_HREF);
  assert.ok(counter.href?.includes("?count=1"));
  assert.equal(counter.effect, undefined);

  // every anchor is a real section or dua of the pages
  const occasions = readFileSync("src/content/duas/occasions.ts", "utf8");
  const adhkar = readFileSync("src/content/duas/adhkar.ts", "utf8");
  for (const o of DUA_OCCASIONS) {
    assert.ok(occasions.includes(`id: "${DUA_ANCHOR[o]}"`), `${o} → #${DUA_ANCHOR[o]}`);
    assert.equal(plan({ id: "dua.occasion", occasion: o }).href, `${PAGE_HREF.dua}#${DUA_ANCHOR[o]}`);
  }
  for (const id of ["kursi", "qul", "morning-evening"]) assert.ok(adhkar.includes(`id: "${id}"`), id);
});

test("search, hadith numbers and bookmarks", () => {
  const search = plan({ id: "search", query: "ধৈর্য" });
  assert.equal(search.say, "“ধৈর্য” খুঁজে দেখাচ্ছি।");
  assert.equal(search.href, searchHref("ধৈর্য"));
  assert.equal(search.href, `${SEARCH_HREF}?q=${encodeURIComponent("ধৈর্য")}`);
  // Arabic is never said: only shown
  const arabic = plan({ id: "search", query: "الصبر" });
  assert.equal(hasArabic(arabic.say), false);
  assert.equal(arabic.note, "খোঁজা হচ্ছে: الصبر");
  assert.equal(arabic.href, searchHref("الصبر"));
  assert.equal(plan({ id: "search", query: "  " }).href, SEARCH_HREF);

  const book = plan({ id: "hadith.number", query: "বুখারী আধুনিক ৬৯৫" });
  assert.equal(book.say, "সহীহ বুখারী, আধুনিক প্রকাশনী ৬৯৫।");
  assert.equal(book.href, searchHref("বুখারী আধুনিক ৬৯৫"));
  const jump = plan({ id: "hadith.number", query: "বুখারী ১" });
  assert.equal(jump.say, "সহীহ বুখারী ১।");
  assert.equal(jump.href, hadithHref("bukhari", "1"));
  const words = plan({ id: "hadith.number", query: "ধৈর্যের হাদিস" });
  assert.equal(words.href, searchHref("ধৈর্যের হাদিস"));

  const marks = plan({ id: "bookmarks" }, { app: state({ bookmarks: ["q:2:255", "q:18:10", "bad", "q:2:999"] }) });
  assert.equal(marks.say, "আপনার বুকমার্কগুলো।");
  assert.equal(marks.note, "মোট ২টি বুকমার্ক");
  assert.equal(marks.href, BOOKMARKS_HREF);
  assert.equal(plan({ id: "bookmarks" }).href, QURAN_HREF);

  const reader = { surah: 2, ayah: 255, state: "idle" as const };
  const mark = plan({ id: "bookmark.this" }, { reader });
  assert.deepEqual(mark.effect, { kind: "bookmark", key: "q:2:255", on: true });
  assert.equal(mark.say, "সূরা আল-বাকারা, আয়াত ২৫৫ বুকমার্ক করা হলো।");
  const again = plan({ id: "bookmark.this" }, { reader, app: state({ bookmarks: ["q:2:255"] }) });
  assert.equal(again.effect, undefined);
  assert.equal(again.say, "সূরা আল-বাকারা, আয়াত ২৫৫ আগেই বুকমার্ক করা আছে।");
  assert.equal(plan({ id: "bookmark.this" }).effect, undefined);
});

test("the qibla, near the Kaaba too", () => {
  const p = plan({ id: "qibla" });
  assert.equal(p.say, "পশ্চিমে, একটু উত্তর ঘেঁষে। ফোন সমান করে ধরুন।");
  assert.equal(p.href, QIBLA_HREF);
  assert.equal(p.note, `${degreesBn(qiblaBearing(DHAKA.lat, DHAKA.lng))}, উত্তর থেকে ঘড়ির কাঁটার দিকে মেপে`);
  assert.equal(plan({ id: "qibla" }, { lang: "en" }).say, "To the west, a little toward the north. Hold the phone flat.");
  const makkah = state({}, { place: { lat: 21.4225, lng: 39.8262, label: "মক্কা", tz: "Asia/Riyadh" } });
  const near = plan({ id: "qibla" }, { app: makkah });
  assert.ok(near.say.includes("কাবার খুব কাছে"));
  assert.equal(near.note, undefined);
});

test("dates: today's, the Hijri date as the home has it, and the Bengali date only for Bangladesh", () => {
  const h = hijriOf(AT.afternoon, TZ, -1);
  const today = plan({ id: "date.today" });
  assert.equal(today.say, "আজ বৃহস্পতিবার, ৩ ডিসেম্বর ২০২৬।");
  assert.equal(today.note, `${hijriLabel(h)} · ${banglaLabel(banglaDate(DAY))}`);
  const hijri = plan({ id: "date.hijri" });
  assert.equal(hijri.say, `আজ ${bn(h.day)} ${HIJRI_MONTHS_BN[h.month - 1]}, ${bn(h.year)} হিজরি।`);
  assert.match(hijri.say, /^আজ [০-৯]+ জমাদিউস সানি, ১৪৪৮ হিজরি।$/);
  // without the Bangladesh adjustment, the proposal's own example
  assert.equal(plan({ id: "date.hijri" }, { app: state({}, { hijriAdjust: 0 }) }).say, "আজ ২৩ জমাদিউস সানি, ১৪৪৮ হিজরি।");
  assert.equal(plan({ id: "date.bangla" }).say, "আজ ১৮ অগ্রহায়ণ, ১৪৩৩ বঙ্গাব্দ।");
  const kolkata = state({}, { place: { lat: 22.5726, lng: 88.3639, label: "কলকাতা", tz: "Asia/Kolkata" } });
  assert.equal(plan({ id: "date.bangla" }, { app: kolkata }).say, "বাংলা তারিখ দেখানো হয় শুধু বাংলাদেশের এলাকার জন্য।");
  assert.equal(plan({ id: "date.today" }, { lang: "en" }).say, "Today is Thursday, 3 December 2026.");
});

test("sehri, iftar, the next voluntary fast and Ramadan", () => {
  const iftar = plan({ id: "fast.iftar" }, { now: AT.morning });
  assert.equal(iftar.say, "আজ ইফতার সন্ধ্যা ৫টা ১১-তে।");
  assert.equal(iftar.note, `যিনি রোজা রাখছেন, তাঁর জন্য: সাহরি শেষ ভোর ${bare(T.sehri)}, ইফতার সন্ধ্যা ${bare(T.iftar)}।`);
  assert.equal(plan({ id: "fast.iftar" }, { now: AT.night }).say.startsWith("কাল ইফতার সন্ধ্যা"), true);
  assert.equal(plan({ id: "fast.sehri" }, { now: AT.beforeFajr }).say, `আজ সাহরির শেষ সময় ভোর ${bare(T.sehri)}।`);
  assert.ok(plan({ id: "fast.sehri" }, { now: AT.morning }).say.startsWith("কাল সাহরির শেষ সময় ভোর"));

  // the Monday and Thursday fast (the default): Thursday's sehri is over at 9 am, so Monday
  assert.equal(plan({ id: "fast.next" }, { now: AT.morning }).say, "পরের নফল রোজা সোমবার, ৭ ডিসেম্বর।");
  assert.ok(plan({ id: "fast.next" }, { now: AT.morning }).note?.startsWith("সোম ও বৃহস্পতিবারের রোজা · সাহরি শেষ ভোর"));
  assert.equal(plan({ id: "fast.next" }, { now: AT.beforeFajr }).say, "পরের নফল রোজা আজ, ৩ ডিসেম্বর।");
  assert.equal(plan({ id: "fast.next" }, { now: AT.morning, lang: "en" }).say, "The next voluntary fast is on Monday, 7 December.");

  const start = ramadanStart(DAY, TZ, -1);
  const days = dayIndex(start) - dayIndex(DAY);
  const left = plan({ id: "ramadan.left" });
  assert.equal(left.say, `রমজান শুরু হতে আর ${bn(days)} দিন বাকি। প্রথম রোজা ${dayMonthBn(ymdKey(start))}।`);
  // during Ramadan: which day of it
  const inRamadan = new Date(Date.UTC(start.y, start.m - 1, start.d + 9, 6));
  assert.equal(plan({ id: "ramadan.left" }, { now: inRamadan }).say, `আজ রমজানের ${ordinalBn(10)} দিন।`);
});

test("khatm: «আজ ১৩তম পারা।», marking today's part, and starting one only when asked", () => {
  const k: Khatm = newKhatm(TODAY, endAfter(TODAY, 18), 13);
  const app = state({ khatm: k });
  const today = plan({ id: "khatm.today" }, { app });
  assert.equal(today.say, "আজ ১৩তম পারা।");
  assert.equal(today.effect, undefined);
  const done = plan({ id: "khatm.done" }, { app });
  assert.deepEqual(done.effect, { kind: "khatmMark", para: 13, read: true, today: TODAY });
  // two paras a day: both marked, as one change taken back at once
  const fast = newKhatm(TODAY, endAfter(TODAY, 15), 1);
  const two = plan({ id: "khatm.done" }, { app: state({ khatm: fast }) });
  assert.equal(two.effect?.kind, "khatmStart");
  if (two.effect?.kind === "khatmStart") assert.deepEqual(khatmDay(two.effect.plan, TODAY).left, []);
  assert.equal(two.say, "আজকের অংশ, ১ম ও ২য় পারা, পড়া হয়েছে বলে চিহ্ন দেওয়া হলো।");

  const none = plan({ id: "khatm.today" });
  assert.equal(none.href, KHATM_HREF);
  assert.ok(none.say.includes("৩০ দিনে খতম শুরু করো"));
  assert.equal(plan({ id: "khatm.done" }).effect, undefined);

  const start = plan({ id: "khatm.start", days: null });
  assert.ok(start.ask);
  assert.equal(start.say, start.ask?.question);
  assert.equal(start.ask?.question, "৩০ দিনে খতমের পরিকল্পনা শুরু হবে, শেষ হবে ১ জানুয়ারি ২০২৭। ঠিক আছে?");
  assert.deepEqual(start.ask?.effect, { kind: "khatmStart", plan: newKhatm(TODAY, endAfter(TODAY, 30), 1) });
  assert.equal(start.ask?.done, "খতমের পরিকল্পনা শুরু হলো। আজ ১ম পারা।");
  assert.equal(start.effect, undefined, "nothing is done before হ্যাঁ");
  assert.equal(plan({ id: "khatm.start", days: 0 }).ask, undefined);
  assert.equal(plan({ id: "khatm.start", days: 800 }).ask, undefined);
});

test("qada: «ফজরের কাযা থেকে একটা কমানো হলো।», never a count said, whatever is left", () => {
  const on = (left: number) => state({ qada: { on: true, left: { fajr: left } } as AppState["qada"] });
  for (const lang of ["bn", "en"] as const) {
    const lines = new Set<string>();
    for (const left of [1, 2, 7, 99, 1500]) {
      const p = plan({ id: "qada.madeUp", kind: "fajr" }, { app: on(left), lang });
      assert.deepEqual(p.effect, { kind: "qadaMadeUp", what: "fajr", today: TODAY });
      assert.doesNotMatch(p.say, /[0-9০-৯]/);
      assert.doesNotMatch(p.say, QADA_COUNT);
      lines.add(p.say);
    }
    assert.equal(lines.size, 1, "the same line whatever is left");
  }
  const p = plan({ id: "qada.madeUp", kind: "fajr" }, { app: on(3) });
  assert.equal(p.say, "ফজরের কাযা থেকে একটা কমানো হলো।");
  assert.equal(p.note, "ফজরের কাযা বাকি: ২", "the screen may show it");
  const fast = plan({ id: "qada.madeUp", kind: "fast" }, { app: on(3) });
  assert.equal(fast.say, "রোজার কাযা: কিছু বদলানো হয়নি।");
  assert.equal(fast.effect, undefined);
  assert.ok(fast.note);
  const off = plan({ id: "qada.madeUp", kind: "fajr" });
  assert.equal(off.href, QADA_HREF);
  assert.equal(off.effect, undefined);
});

test("pausing reminders: asked first, never why; «রিমাইন্ডার আবার চালু হলো।»", () => {
  const p = plan({ id: "reminders.pause", days: 3, scope: "salah" });
  assert.equal(p.say, "শুধু নামাজের রিমাইন্ডার ৫ ডিসেম্বর পর্যন্ত বন্ধ থাকবে। ঠিক আছে?");
  assert.ok(p.ask);
  assert.equal(p.ask?.question, p.say);
  assert.equal(p.ask?.note, "৩ দিন: আজ, কাল আর পরশু। ৬ ডিসেম্বর থেকে নিজেই আবার চালু হবে।");
  assert.equal(p.ask?.yes, "হ্যাঁ, বন্ধ রাখুন");
  assert.equal(p.ask?.no, "না");
  assert.deepEqual(p.ask?.effect, { kind: "pause", pause: { until: pauseUntil(TODAY, 3), scope: "salah" }, today: TODAY, day: TODAY });
  assert.equal(p.effect, undefined);
  assert.doesNotMatch(`${p.say} ${p.ask?.note}`, /কেন|কারণ|why|reason/i);

  // "হ্যাঁ" then does it, and "না" changes nothing
  const yes = planFor({ kind: "intent", intent: { id: "yes" }, heard: "হ্যাঁ" }, ctx({ pending: p.ask ?? null }));
  assert.deepEqual(yes, { say: "শুধু নামাজের রিমাইন্ডার ৫ ডিসেম্বর পর্যন্ত বন্ধ রাখা হলো।", effect: p.ask?.effect });
  const no = planFor({ kind: "intent", intent: { id: "no" }, heard: "না" }, ctx({ pending: p.ask ?? null }));
  assert.deepEqual(no, { say: "ঠিক আছে, কিছু বদলানো হলো না।" });

  // how long, when it wasn't said: 1, 3, 5, 7 or 10 days
  const how = plan({ id: "reminders.pause", days: null, scope: "all" });
  assert.equal(how.say, "কত দিনের জন্য বন্ধ রাখবেন?");
  assert.equal(how.ask, undefined);
  assert.deepEqual(how.choices?.map((c) => c.intent), PAUSE_DAYS.map((days) => ({ id: "reminders.pause", days, scope: "all" })));
  assert.deepEqual(how.choices?.map((c) => c.label), ["১ দিন", "৩ দিন", "৫ দিন", "৭ দিন", "১০ দিন"]);
  assert.equal(intentLabel({ id: "reminders.pause", days: 3, scope: "salah" }, "bn"), "৩ দিন");

  // longer than the phone arranges: at most 60 days
  const long = plan({ id: "reminders.pause", days: 90, scope: "all" });
  assert.deepEqual(long.ask?.effect, { kind: "pause", pause: { until: pauseUntil(TODAY, 60), scope: "all" }, today: TODAY, day: TODAY });
  assert.ok(long.ask?.note?.startsWith("সবচেয়ে বেশি ৬০ দিন বন্ধ রাখা যায়।"));
  // the same pause already on
  const same = plan({ id: "reminders.pause", days: 3, scope: "salah" }, { app: state({}, { pause: { until: "2026-12-05", scope: "salah" } }) });
  assert.equal(same.ask, undefined);
  // before Fajr the prayer day is yesterday's (store.ts pausedDaysAfter takes it)
  const night = plan({ id: "reminders.pause", days: 1, scope: "all" }, { now: AT.beforeFajr });
  assert.deepEqual(night.ask?.effect, { kind: "pause", pause: { until: TODAY, scope: "all" }, today: TODAY, day: "2026-12-02" });

  const resume = plan({ id: "reminders.resume" }, { app: state({}, { pause: { until: "2026-12-05", scope: "all" } }) });
  assert.equal(resume.say, "রিমাইন্ডার আবার চালু হলো।");
  assert.deepEqual(resume.effect, { kind: "pause", pause: null, today: TODAY, day: TODAY });
  const nothing = plan({ id: "reminders.resume" });
  assert.equal(nothing.say, "এখন কোনো রিমাইন্ডার বন্ধ নেই।");
  assert.equal(nothing.effect, undefined);
});

test("the next reminder, and a deed's reminder switched only when asked", () => {
  const app = state({ tracks: { [TODAY]: ["dhuhr"] } }, { deeds: ["salah"] });
  const next = plan({ id: "reminders.next" }, { app });
  assert.equal(next.say, "পরের রিমাইন্ডার আসর, বিকেল ৩টা ৩৫।");
  assert.ok(next.note?.startsWith("তারপর মাগরিব, সন্ধ্যা ৫টা ১১"));
  assert.equal(plan({ id: "reminders.next" }, { app, now: AT.night }).say.startsWith("পরের রিমাইন্ডার ফজর, কাল ভোর ৫টা"), true);
  const none = plan({ id: "reminders.next" });
  assert.equal(none.href, DEEDS_HREF);
  // the last third of the night, asked at 9 pm: tomorrow's small hours are the coming night's, never "কাল রাত"
  const night = state({}, { deeds: ["tahajjud"] });
  const third = nextReminders(night.settings, {}, DAY, AT.night, null)[0].o.at;
  const [h, m] = hhmmIn(third, TZ).split(":").map(Number);
  assert.ok(h < 4);
  const late = plan({ id: "reminders.next" }, { app: night, now: AT.night });
  assert.equal(late.say, `পরের রিমাইন্ডার রাতের শেষ তৃতীয়াংশ, রাত ${bn(h % 12 || 12)}টা ${bn(pad2(m))}।`);
  assert.equal(plan({ id: "reminders.next" }, { app: night, now: AT.night, lang: "en" }).say.endsWith(" am tomorrow."), true);

  const set = plan({ id: "reminder.set", deed: "tahajjud", on: true }, { app });
  assert.equal(set.say, "“তাহাজ্জুদ” রিমাইন্ডার চালু হবে। ঠিক আছে?");
  assert.deepEqual(set.ask?.effect, { kind: "settings", patch: { deeds: ["salah", "tahajjud"] } });
  assert.equal(set.ask?.done, "“তাহাজ্জুদ” রিমাইন্ডার চালু হলো।");
  assert.equal(set.effect, undefined);
  const off = plan({ id: "reminder.set", deed: "salah", on: false }, { app });
  assert.deepEqual(off.ask?.effect, { kind: "settings", patch: { deeds: [] } });
  const already = plan({ id: "reminder.set", deed: "salah", on: true }, { app });
  assert.equal(already.ask, undefined);
  assert.equal(already.say, "“পাঁচ ওয়াক্ত নামাজ” রিমাইন্ডার আগেই চালু আছে।");
  const unknown = plan({ id: "reminder.set", deed: "nothing", on: true }, { app });
  assert.equal(unknown.ask, undefined);
  assert.equal(unknown.href, DEEDS_HREF);
});

test("text size and colours: «লেখা একটু বড় করা হলো।», «অন্ধকার রং চালু হলো।»", () => {
  const bigger = plan({ id: "text.size", which: "bn", step: 1 });
  assert.equal(bigger.say, "লেখা একটু বড় করা হলো।");
  assert.deepEqual(bigger.effect, { kind: "settings", patch: { bnScale: 1.1 } });
  assert.deepEqual(plan({ id: "text.size", which: "ar", step: -1 }).effect, { kind: "settings", patch: { arScale: 0.9 } });
  assert.deepEqual(plan({ id: "text.size", which: "bn", step: 1 }, { app: state({}, { bnScale: 1.2000000000000002 }) }).effect, {
    kind: "settings",
    patch: { bnScale: 1.3 },
  });
  // at the end of the slider: nothing changes
  assert.equal(plan({ id: "text.size", which: "bn", step: 1 }, { app: state({}, { bnScale: 1.6 }) }).effect, undefined);
  assert.equal(plan({ id: "text.size", which: "bn", step: -1 }, { app: state({}, { bnScale: 0.9 }) }).effect, undefined);
  assert.equal(plan({ id: "text.size", which: "ar", step: -1 }, { app: state({}, { arScale: 0.8 }) }).effect, undefined);

  const dark = plan({ id: "theme", theme: "dark" });
  assert.equal(dark.say, "অন্ধকার রং চালু হলো।");
  assert.deepEqual(dark.effect, { kind: "theme", theme: "dark" });
  assert.equal(plan({ id: "theme", theme: "dark" }, { app: state({ theme: "dark" }) }).effect, undefined);
});

test("pages by name, help, and what voice never does", () => {
  for (const page of VOICE_PAGES) {
    const p = plan({ id: "open", page });
    assert.ok(p.href, page);
    assert.ok(p.say, page);
    if (page !== "bookmarks") assert.equal(p.href, PAGE_HREF[page]);
  }
  assert.equal(plan({ id: "open", page: "qada" }).href, QADA_HREF);
  assert.equal(PAGE_HREF.voiceHelp, VOICE_HELP_HREF);
  assert.equal(PAGE_HREF.khatm, KHATM_HREF);
  assert.equal(plan({ id: "open", page: "voiceHelp" }).say, "যা যা বলতে পারেন, দেখাচ্ছি।");

  const help = plan({ id: "help" });
  assert.equal(help.say, "যা যা বলতে পারেন, দেখাচ্ছি।");
  assert.equal(help.href, VOICE_HELP_HREF);
  assert.deepEqual(plan({ id: "cancel" }), { say: "ঠিক আছে।", close: true });
  assert.equal(plan({ id: "yes" }).say, "এখন কিছু জিজ্ঞেস করা হয়নি।");
  assert.equal(plan({ id: "yes" }).effect, undefined);
  assert.equal(plan({ id: "no" }).say, "এখন কিছু জিজ্ঞেস করা হয়নি।");

  const hrefs: Record<NeverByVoice, string | undefined> = {
    erase: BACKUP_HREF,
    restore: BACKUP_HREF,
    qadaTotals: QADA_HREF,
    method: AREA_HREF,
    madhab: AREA_HREF,
    share: undefined,
  };
  for (const [what, href] of Object.entries(hrefs) as [NeverByVoice, string | undefined][]) {
    const p = plan({ id: "never", what });
    assert.equal(p.href, href, what);
    assert.equal(p.effect, undefined);
    assert.equal(p.ask, undefined);
    assert.equal(p.say, what === "share" ? "এটা ভয়েসে করা হয় না। যা পাঠাতে চান, তার পাশের শেয়ার বোতাম চাপুন।" : "এটা ভয়েসে করা হয় না। পাতাটা খুলে দিচ্ছি, সেখানে নিজে করুন।");
  }
});

test("what wasn't one clear request: choose, a question of rulings, a search, nothing understood", () => {
  const options: Intent[] = [
    { id: "quran.open", surah: 18, ayah: null },
    { id: "quran.open", surah: 50, ayah: null },
    { id: "quran.open", surah: 18, ayah: null },
    { id: "quran.open", surah: 19, ayah: null },
    { id: "quran.open", surah: 20, ayah: null },
  ];
  const choose = planFor({ kind: "choose", options, heard: "কাহাফ" }, ctx());
  assert.equal(choose.say, "কোনটা বলতে চেয়েছেন?");
  // one request offered: whether it was meant
  const one = planFor({ kind: "choose", options: [{ id: "prayer.tick", prayer: "asr" }], heard: "আসর পড়েছি" }, ctx());
  assert.equal(one.say, "এটা বলতে চেয়েছেন?");
  assert.deepEqual(one.choices?.map((c) => c.label), ["আসর পড়েছি"]);
  assert.equal(one.effect, undefined);
  assert.equal(planFor({ kind: "choose", options: [{ id: "prayer.tick", prayer: "asr" }], heard: "I prayed Asr" }, ctx({ lang: "en" })).say, "Did you mean this?");
  assert.equal(choose.choices?.length, 3, "never more than three, each once");
  assert.deepEqual(choose.choices?.map((c) => c.label), ["সূরা আল-কাহফ (১৮)", "সূরা ক্বাফ (৫০)", `সূরা ${SURAH_NAMES_BN[18]} (১৯)`]);
  for (const c of choose.choices ?? []) assert.equal(c.label, intentLabel(c.intent, "bn"));
  assert.equal(choose.effect, undefined);

  const religious = planFor({ kind: "religious", topic: "ঋণ", heard: "ঋণ নেওয়া জায়েজ কি না" }, ctx());
  assert.equal(religious.say, "এমন প্রশ্নের উত্তর অ্যাপ নিজে দেয় না। এ বিষয়ের হাদিস দেখাচ্ছি। মাসআলার জন্য একজন আলেমকে জিজ্ঞেস করুন।");
  assert.equal(religious.href, searchHref("ঋণ"));
  assert.equal(religious.effect, undefined);

  const search = planFor({ kind: "search", query: "সবর", heard: "সবর" }, ctx());
  assert.equal(search.say, "“সবর” খুঁজে দেখাচ্ছি।");
  assert.equal(search.href, searchHref("সবর"));

  const none = planFor({ kind: "none", heard: "" }, ctx());
  assert.equal(none.say, "দুঃখিত, বুঝতে পারিনি। এগুলোর কোনোটা বলতে চেয়েছিলেন?");
  assert.deepEqual(none.suggestions?.map((c) => c.intent), [{ id: "prayer.next" }, { id: "dua.adhkar", time: "evening" }, { id: "qibla" }]);
  // before noon where the user lives: the morning's amal
  const morning = planFor({ kind: "none", heard: "" }, ctx({ now: AT.morning }));
  assert.deepEqual(morning.suggestions?.[1].intent, { id: "dua.adhkar", time: "morning" });
  assert.deepEqual(morning.suggestions?.map((c) => c.label), ["পরের নামাজ কখন", "সকালের আমল", "কিবলা কোন দিকে"]);
  assert.equal(planFor({ kind: "none", heard: "" }, ctx({ lang: "en" })).say, "Sorry, I didn't understand. Did you mean one of these?");
});

test("without a place: the area is needed, and its settings are opened", () => {
  const app = filled({ onboarded: true, settings: { ...DEFAULT_SETTINGS, place: null } });
  const needs: Intent[] = [
    { id: "prayer.next" },
    { id: "prayer.today" },
    { id: "prayer.when", prayer: "asr" },
    { id: "prayer.tick", prayer: "asr" },
    { id: "prayer.forbidden" },
    { id: "prayer.jumuah" },
    { id: "qibla" },
    { id: "fast.sehri" },
    { id: "fast.iftar" },
    { id: "fast.next" },
    { id: "date.bangla" },
    { id: "reminders.next" },
  ];
  for (const lang of ["bn", "en"] as const) {
    for (const intent of needs) {
      const p = plan(intent, { app, lang });
      assert.equal(p.href, AREA_HREF, intent.id);
      assert.equal(p.effect, undefined, intent.id);
      assert.equal(p.say, lang === "bn" ? "এর জন্য আপনার এলাকা জানা দরকার। এলাকা বাছাই করার পাতা খুলে দিচ্ছি।" : "For this I need to know your area. Opening the page to choose it.");
    }
  }
  assert.equal(AREA_HREF, "/amal#location");
  // what needs no place still answers
  assert.ok(plan({ id: "date.today" }, { app }).say.startsWith("আজ "));
  assert.equal(plan({ id: "quran.open", surah: 18, ayah: null }, { app }).href, quranHref(18));
});

/* ───────────────────────────── every request, both languages ───────────────────────────── */

const SAMPLES: Intent[] = [
  { id: "prayer.next" },
  { id: "prayer.today" },
  ...PRAYERS.map((prayer): Intent => ({ id: "prayer.when", prayer })),
  ...PRAYERS.map((prayer): Intent => ({ id: "prayer.tick", prayer })),
  ...PRAYERS.map((prayer): Intent => ({ id: "prayer.untick", prayer })),
  { id: "prayer.forbidden" },
  { id: "prayer.jumuah" },
  { id: "quran.open", surah: 18, ayah: null },
  { id: "quran.open", surah: 2, ayah: 255 },
  { id: "quran.open", surah: 2, ayah: 300 },
  { id: "quran.open", surah: 115, ayah: null },
  { id: "quran.listen", surah: 36, ayah: null },
  { id: "quran.listen", surah: 18, ayah: 10 },
  { id: "quran.para", para: 1 },
  { id: "quran.para", para: 30 },
  { id: "quran.para", para: 0 },
  { id: "quran.pause" },
  { id: "quran.resume" },
  { id: "quran.stop" },
  { id: "quran.nextSurah" },
  { id: "quran.prevSurah" },
  { id: "quran.continue" },
  { id: "quran.meaning" },
  { id: "quran.reciter" },
  { id: "quran.slower" },
  { id: "quran.normalSpeed" },
  { id: "dua.adhkar", time: "morning" },
  { id: "dua.adhkar", time: "evening" },
  ...DUA_OCCASIONS.map((occasion): Intent => ({ id: "dua.occasion", occasion })),
  { id: "dua.afterSalah" },
  { id: "dua.kursi" },
  { id: "dua.qul" },
  { id: "dua.counter" },
  { id: "search", query: "patience" },
  { id: "search", query: "ধৈর্য" },
  { id: "search", query: "الصبر الجميل" },
  { id: "search", query: "" },
  { id: "hadith.number", query: "বুখারী ১" },
  { id: "hadith.number", query: "মুসলিম ইফা ১২২৫" },
  { id: "hadith.number", query: "bukhari 1" },
  { id: "bookmarks" },
  { id: "bookmark.this" },
  { id: "qibla" },
  { id: "date.today" },
  { id: "date.hijri" },
  { id: "date.bangla" },
  { id: "fast.sehri" },
  { id: "fast.iftar" },
  { id: "fast.next" },
  { id: "ramadan.left" },
  { id: "khatm.today" },
  { id: "khatm.done" },
  { id: "khatm.start", days: 30 },
  { id: "khatm.start", days: null },
  { id: "khatm.start", days: 0 },
  ...QADA_KINDS.map((kind): Intent => ({ id: "qada.madeUp", kind })),
  { id: "reminders.pause", days: null, scope: "salah" },
  { id: "reminders.pause", days: 3, scope: "salah" },
  { id: "reminders.pause", days: 10, scope: "all" },
  { id: "reminders.pause", days: 75, scope: "all" },
  { id: "reminders.resume" },
  { id: "reminders.next" },
  { id: "reminder.set", deed: "tahajjud", on: true },
  { id: "reminder.set", deed: "salah", on: false },
  { id: "reminder.set", deed: "fasting-sunnah", on: true },
  { id: "reminder.set", deed: "unknown", on: true },
  { id: "text.size", which: "bn", step: 1 },
  { id: "text.size", which: "ar", step: -1 },
  { id: "theme", theme: "dark" },
  { id: "theme", theme: "light" },
  ...VOICE_PAGES.map((page): Intent => ({ id: "open", page })),
  { id: "help" },
  { id: "cancel" },
  { id: "yes" },
  { id: "no" },
  ...(["erase", "restore", "qadaTotals", "method", "madhab", "share"] as const).map((what): Intent => ({ id: "never", what })),
];

/** The states and moments every request is answered in. */
function situations(): { name: string; c: Partial<PlanContext> }[] {
  const rich = state(
    {
      tracks: { [TODAY]: ["fajr", "dhuhr"], "2026-12-02": ["fajr", "dhuhr", "asr", "maghrib"] },
      lastRead: { surah: 18, ayah: 45 },
      bookmarks: ["q:2:255", "q:36:1"],
      khatm: newKhatm(TODAY, endAfter(TODAY, 15), 3),
      qada: { on: true, left: { fajr: 12, asr: 1, fast: 4 } } as AppState["qada"],
      listen: { meaning: true, rate: 0.8 },
      reciter: "minshawi_teacher",
      theme: "dark",
      alarm: { sehri: { on: true } },
    },
    { deeds: ["salah", "jamaah", "fasting-sunnah", "adhkar", "tahajjud"], fasts: ["monthu", "white"], pause: { until: "2026-12-04", scope: "salah" }, bnScale: 1.6, arScale: 0.8 },
  );
  const pending = plan({ id: "khatm.start", days: 30 }).ask ?? null;
  const noPlace = filled({ onboarded: true, settings: { ...DEFAULT_SETTINGS, place: null } });
  return [
    { name: "plain afternoon", c: {} },
    { name: "rich state before Fajr, reader playing", c: { app: rich, now: AT.beforeFajr, reader: { surah: 36, ayah: 9, state: "playing" }, page: "quran" } },
    { name: "rich state in the morning, listening paused, a question waiting", c: { app: rich, now: AT.morning, listening: { surah: 114, ayah: 2, state: "paused" }, pending } },
    { name: "after Asr began, reader idle", c: { now: AT.afterAsr, reader: { surah: 1, ayah: null, state: "idle" }, page: "quran" } },
    { name: "night, rich state", c: { app: rich, now: AT.night } },
    { name: "no place", c: { app: noPlace, now: AT.night } },
  ];
}

test("every request, in Bengali and English, in many situations: nothing Arabic, no symbol, no qada count is said", () => {
  const covered = new Set<IntentId>(SAMPLES.map((i) => i.id));
  for (const id of Object.keys(INTENT_CLASS) as IntentId[]) assert.ok(covered.has(id), `a sample for ${id}`);

  let count = 0;
  for (const { name, c } of situations()) {
    for (const lang of ["bn", "en"] as VoiceLang[]) {
      for (const intent of SAMPLES) {
        const where = `${name} / ${lang} / ${JSON.stringify(intent)}`;
        const p = plan(intent, { ...c, lang });
        count++;
        assert.equal(typeof p.say, "string", where);
        for (const line of saidLines(p)) {
          assert.equal(hasArabic(line), false, `${where}: Arabic in «${line}»`);
          assert.ok(!line.includes("°"), `${where}: «${line}»`);
          assert.doesNotMatch(line, QADA_COUNT, where);
          assert.doesNotMatch(line, /undefined|NaN|null|\[object/, where);
        }
        if (intent.id === "qada.madeUp") assert.doesNotMatch(p.say, /[0-9০-৯]/, where);
        // a silent answer shows its line and does something (the recitation, the meaning read)
        if (!p.say) assert.ok(p.note && p.effect, `${where}: silent without a note or effect`);
        // (the question waiting was asked in Bengali: its "done" line is said as it was asked)
        const asked = intent.id === "yes" && c.pending;
        if (lang === "en" && !asked && !/[ঀ-৿]/.test(JSON.stringify(intent))) {
          assert.doesNotMatch(saidLines(p).join(" "), /[ঀ-৿]/, `${where}: Bengali said in English`);
        }
        if (lang === "bn") assert.doesNotMatch(p.say, /[0-9]/, `${where}: Latin digits in «${p.say}»`);
        if (p.ask) {
          assert.equal(p.say, p.ask.question, where);
          assert.ok(p.ask.yes && p.ask.no && p.ask.done && p.ask.effect, where);
          assert.equal(p.effect, undefined, `${where}: asked, not done`);
          assert.equal(INTENT_CLASS[intent.id], "ask", where);
        }
        if (p.effect) assert.ok(["now", "answer", "control"].includes(INTENT_CLASS[intent.id]), `${where}: ${INTENT_CLASS[intent.id]} with an effect`);
        if (INTENT_CLASS[intent.id] === "never") assert.equal(p.effect, undefined, where);
        if (p.choices) {
          assert.ok(p.choices.length >= 1 && p.choices.length <= 5, where);
          for (const ch of p.choices) assert.ok(ch.label && !/undefined|NaN/.test(ch.label), where);
        }
        if (p.href) assert.match(p.href, /^\/[^\s]*$/, where);
        const label = intentLabel(intent, lang);
        assert.ok(label.length > 0 && !/undefined|NaN|\[object/.test(label), `${where}: label «${label}»`);
      }
    }
  }
  assert.ok(count > 1000);
});

test("every 'now' request does its change when it applies, and every 'ask' request asks", () => {
  const playing = { surah: 36, ayah: 9, state: "playing" as const };
  const now: [Intent, Partial<PlanContext>][] = [
    [{ id: "prayer.tick", prayer: "asr" }, { now: AT.afterAsr }],
    [{ id: "prayer.untick", prayer: "dhuhr" }, { app: state({ tracks: { [TODAY]: ["dhuhr"] } }) }],
    [{ id: "quran.listen", surah: 36, ayah: null }, {}],
    [{ id: "quran.pause" }, { listening: playing }],
    [{ id: "quran.resume" }, { listening: { ...playing, state: "paused" } }],
    [{ id: "quran.stop" }, { reader: playing }],
    [{ id: "quran.reciter" }, {}],
    [{ id: "quran.slower" }, {}],
    [{ id: "quran.normalSpeed" }, { app: state({ listen: { rate: 0.8 } }) }],
    [{ id: "bookmark.this" }, { reader: playing }],
    [{ id: "khatm.done" }, { app: state({ khatm: newKhatm(TODAY, endAfter(TODAY, 30), 1) }) }],
    [{ id: "qada.madeUp", kind: "asr" }, { app: state({ qada: { on: true, left: { asr: 2 } } as AppState["qada"] }) }],
    [{ id: "reminders.resume" }, { app: state({}, { pause: { until: "2026-12-09", scope: "all" } }) }],
    [{ id: "text.size", which: "ar", step: 1 }, {}],
    [{ id: "theme", theme: "light" }, {}],
  ];
  const nowIds = (Object.keys(INTENT_CLASS) as IntentId[]).filter((id) => INTENT_CLASS[id] === "now");
  assert.deepEqual([...new Set(now.map(([i]) => i.id))].sort(), [...nowIds].sort(), "every 'now' request is here");
  for (const lang of ["bn", "en"] as const) {
    for (const [intent, c] of now) {
      const p = plan(intent, { ...c, lang });
      assert.ok(p.effect, `${lang} ${intent.id}: no effect`);
      assert.equal(p.ask, undefined);
    }
  }

  const ask: [Intent, Partial<PlanContext>][] = [
    [{ id: "khatm.start", days: 40 }, {}],
    [{ id: "reminders.pause", days: 5, scope: "all" }, {}],
    [{ id: "reminder.set", deed: "adhkar", on: true }, {}],
  ];
  const askIds = (Object.keys(INTENT_CLASS) as IntentId[]).filter((id) => INTENT_CLASS[id] === "ask");
  assert.deepEqual(ask.map(([i]) => i.id).sort(), [...askIds].sort(), "every 'ask' request is here");
  for (const lang of ["bn", "en"] as const) {
    for (const [intent, c] of ask) {
      const p = plan(intent, { ...c, lang });
      assert.ok(p.ask, `${lang} ${intent.id}: not asked`);
      assert.equal(p.effect, undefined);
      assert.equal(p.say, p.ask?.question);
      // "হ্যাঁ" carries it out
      const yes = planFor({ kind: "intent", intent: { id: "yes" }, heard: "" }, ctx({ lang, pending: p.ask ?? null }));
      assert.deepEqual(yes.effect, p.ask?.effect);
      assert.equal(yes.say, p.ask?.done);
    }
  }
});

test("English lines for the examples", () => {
  const en = (intent: Intent, c: Partial<PlanContext> = {}) => plan(intent, { ...c, lang: "en" });
  assert.equal(en({ id: "prayer.tick", prayer: "dhuhr" }).say, "Dhuhr is ticked.");
  assert.equal(en({ id: "quran.listen", surah: 36, ayah: null }).say, "Starting Surah Ya-Sin.");
  assert.equal(en({ id: "quran.open", surah: 2, ayah: 255 }).say, "Surah Al-Baqarah, ayah 255.");
  assert.equal(en({ id: "fast.iftar" }, { now: AT.morning }).say, "Iftar today is at 5:11 pm.");
  assert.equal(en({ id: "khatm.today" }, { app: state({ khatm: newKhatm(TODAY, endAfter(TODAY, 18), 13) }) }).say, "Today: juz 13.");
  assert.equal(en({ id: "qada.madeUp", kind: "fajr" }, { app: state({ qada: { on: true, left: { fajr: 3 } } as AppState["qada"] }) }).say, "One Fajr qada is marked made up.");
  const pause = en({ id: "reminders.pause", days: 3, scope: "salah" });
  assert.equal(pause.say, "Only the prayer reminders will be off until 5 December. Is that OK?");
  assert.equal(pause.ask?.note, "3 days: today, tomorrow and the day after. They come back on by themselves on 6 December.");
  assert.equal(en({ id: "reminders.resume" }, { app: state({}, { pause: { until: "2026-12-05", scope: "all" } }) }).say, "Reminders are back on.");
  assert.equal(en({ id: "text.size", which: "bn", step: 1 }).say, "The text is a little bigger now.");
  assert.equal(en({ id: "theme", theme: "dark" }).say, "Dark colours are on.");
  assert.equal(en({ id: "help" }).say, "Here's what you can say.");
  assert.equal(en({ id: "cancel" }).say, "Okay.");
  assert.equal(
    planFor({ kind: "religious", topic: "loan", heard: "is a loan allowed" }, ctx({ lang: "en" })).say,
    "The app doesn't answer questions like this by itself. Here are hadith on the subject. For the ruling, please ask a scholar.",
  );
  assert.equal(intentLabel({ id: "quran.open", surah: 18, ayah: null }, "en"), "Surah Al-Kahf (18)");
  assert.equal(intentLabel({ id: "reminders.pause", days: 3, scope: "all" }, "en"), "3 days");
});

test("a planned answer is pure: the state it is given is never changed", () => {
  const app = state({ tracks: { [TODAY]: ["dhuhr"] }, khatm: newKhatm(TODAY, endAfter(TODAY, 15), 1), bookmarks: ["q:1:1"] }, { deeds: ["salah"] });
  const before = JSON.stringify(app);
  const asks: Understood[] = SAMPLES.map((intent) => ({ kind: "intent", intent, heard: "" }));
  for (const u of asks) planFor(u, ctx({ app, reader: { surah: 2, ayah: 255, state: "playing" } }));
  assert.equal(JSON.stringify(app), before);
});
