/**
 * The facts a voice answer is made of, worked out by the app's own code the way its pages work them out: the
 * prayer day, its times and the prayer running now as the home's prayer card has them (components/today.tsx),
 * a moment as a clock time with its part of the day, the next Jumu'ah, the next voluntary fast, Ramadan, and
 * where the Quran is open or playing. Pure: nothing here writes, listens or fetches.
 */
import type { FastKind, PrayerName } from "@/content/deeds";
import { AYAH_COUNTS } from "@/content/surah-names";
import type { AppState } from "@/lib/store";
import { dayTimes, prayerDayOf, timeSettings, type DayTimes, type TimeSettings } from "@/lib/prayer";
import { runningPrayer } from "@/lib/home";
import { activePause } from "@/lib/pause";
import { deedOf, fastOn } from "@/lib/schedule";
import { hijriOfDay } from "@/lib/hijri";
import { ramadanStart } from "@/lib/ramadan";
import { PRAYERS, type Place, type Settings } from "@/lib/settings";
import { addDays, dayIndex, hhmmIn, weekday, ymdIn, ymdKey, zonedTime, type YMD } from "@/lib/time";
import type { Clock, Period } from "./plan-words";
import type { PlanContext } from "./types";

/** The phone's own zone (the home's deviceZone), for a user who has chosen no place. */
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The zone the user lives in: their place's, else the phone's. */
export const zoneOf = (s: Pick<Settings, "place">) => s.place?.tz ?? deviceZone();

/** A real moment (a far-north day can lack one of the times). */
export const valid = (d: Date | null | undefined): d is Date => d instanceof Date && Number.isFinite(d.getTime());

/* ───────────────────────────── a moment, as it is said ───────────────────────────── */

/** bn.ts's parts of the day by the clock (bnClock), which the sun's own moments then refine. */
const HOUR_PERIODS: [number, Period][] = [
  [4, "night"],
  [6, "dawn"],
  [12, "morning"],
  [15, "noon"],
  [18, "afternoon"],
  [20, "evening"],
  [24, "night"],
];

/** How long before Fajr a moment is still "ভোর" (sehri ends a minute or so before it, whatever the hour). */
const DAWN_BEFORE_FAJR = 60 * 60_000;

/**
 * The part of the day a moment is said with. By the hour as bn.ts has it, and, where the user's place gives the
 * day's times, by the sun as people say it: from an hour before Fajr until sunrise "ভোর" (sehri at 3:44 is
 * "ভোর ৩টা ৪৪"), Dhuhr before noon "দুপুর" ("দুপুর ১১টা ৫০"), and Maghrib until 8 pm "সন্ধ্যা" (iftar at 5:11 is
 * "সন্ধ্যা ৫টা ১১", not "বিকেল").
 */
function periodOf(d: Date, hour: number, ymd: YMD, ts: TimeSettings | null): Period {
  const byHour = HOUR_PERIODS.find(([limit]) => hour < limit)?.[1] ?? "night";
  if (!ts) return byHour;
  const t = dayTimes(ts, ymd);
  const at = d.getTime();
  if (at >= t.fajr.getTime() - DAWN_BEFORE_FAJR && at < t.sunrise.getTime()) return "dawn";
  if (hour < 12 && at >= t.dhuhr.getTime()) return "noon";
  if (hour >= 12 && hour < 20 && at >= t.maghrib.getTime()) return "evening";
  return byHour;
}

/**
 * `d` as an answer says it, where the user lives (`tz`): its hour and minute, its part of the day, and how many
 * calendar days it is after `today` (−1 yesterday, 0 today, 1 tomorrow). `ts`: the place's prayer-time
 * settings, null without a place (the part of the day then goes by the hour alone).
 */
export function clockOf(d: Date, tz: string, ts: TimeSettings | null, today: YMD): Clock {
  const [h, m] = hhmmIn(d, tz).split(":").map(Number);
  const ymd = ymdIn(d, tz);
  return { h, m, period: periodOf(d, h, ymd, ts), day: dayIndex(ymd) - dayIndex(today) };
}

/* ───────────────────────────── the prayers ───────────────────────────── */

export type PrayerFacts = {
  place: Place;
  tz: string;
  ts: TimeSettings;
  /** The calendar day where the user lives. */
  today: YMD;
  todayKey: string;
  /** The prayer day (until today's Fajr, yesterday's: lib/prayer.ts prayerDayOf), and whether it is yesterday's. */
  prayerDay: YMD;
  dayKey: string;
  late: boolean;
  /** The prayer day's times, and the next day's (whose Fajr ends Isha's time). */
  t: DayTimes;
  next: DayTimes;
  /** The prayers ticked on the prayer day. */
  ticked: PrayerName[];
  /**
   * A pause of the reminders goes on (either scope): as on the home's card, no prayer is then named as due now
   * and no wait is counted (lib/home.ts prayerHeadline). Its reason is never asked.
   */
  paused: boolean;
  /** The prayer whose time is running now, ticked or not. */
  running: PrayerName | null;
};

/** The prayers ticked on `day` (AppState.tracks), whatever an older or broken state holds. */
export function tickedOn(app: AppState, day: string): PrayerName[] {
  const tracks = app.tracks && typeof app.tracks === "object" ? app.tracks : {};
  const list = Object.prototype.hasOwnProperty.call(tracks, day) ? tracks[day] : undefined;
  return Array.isArray(list) ? PRAYERS.filter((p) => list.includes(p)) : [];
}

/** The prayer card's facts at `now` (components/today.tsx works them out the same way); null without a place. */
export function prayerFacts(app: AppState, now: Date): PrayerFacts | null {
  const s = app.settings;
  const place = s.place;
  if (!place) return null;
  const tz = place.tz;
  const ts = timeSettings(s, place);
  const today = ymdIn(now, tz);
  const todayKey = ymdKey(today);
  const prayerDay = prayerDayOf(s, now);
  const dayKey = ymdKey(prayerDay);
  const t = dayTimes(ts, prayerDay);
  const next = dayTimes(ts, addDays(prayerDay, 1));
  return {
    place,
    tz,
    ts,
    today,
    todayKey,
    prayerDay,
    dayKey,
    late: dayKey !== todayKey,
    t,
    next,
    ticked: tickedOn(app, dayKey),
    paused: Boolean(activePause(s.pause, todayKey)),
    running: runningPrayer(t, next.fajr, now),
  };
}

/** The next prayer to begin, as the home's "পরবর্তী" names it: the prayer day's next, else the next day's Fajr. */
export function nextPrayer(f: PrayerFacts, now: Date): { prayer: PrayerName; at: Date } | null {
  const p = PRAYERS.find((x) => f.t[x] > now);
  if (p) return { prayer: p, at: f.t[p] };
  return valid(f.next.fajr) ? { prayer: "fajr", at: f.next.fajr } : null;
}

/** When `p` next begins: on the prayer day if still ahead, else on the day after. */
export function nextStart(f: PrayerFacts, p: PrayerName, now: Date): Date | null {
  if (f.t[p] > now) return f.t[p];
  return valid(f.next[p]) ? f.next[p] : null;
}

/** "HH:MM", as the settings keep the mosque's times. */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The Jumu'ah asked about: today's while Friday's Dhuhr time hasn't ended, else the next Friday's; when its Dhuhr
 * time begins, and the mosque's Jumu'ah jamaat where the user has set it (Settings.jamaat.jumuah).
 */
export function jumuahOf(f: PrayerFacts, s: Settings, now: Date): { ymd: YMD; day: number; dhuhr: Date; begun: boolean; jamaat: Date | null } {
  const wd = weekday(f.today);
  let ymd = addDays(f.today, (5 - wd + 7) % 7);
  if (wd === 5 && !(now < dayTimes(f.ts, f.today).ends.dhuhr)) ymd = addDays(f.today, 7);
  const dhuhr = dayTimes(f.ts, ymd).dhuhr;
  const hhmm = s.jamaat?.jumuah;
  return {
    ymd,
    day: dayIndex(ymd) - dayIndex(f.today),
    dhuhr,
    begun: dhuhr <= now,
    jamaat: typeof hhmm === "string" && HHMM.test(hhmm) ? zonedTime(ymd, hhmm, f.tz) : null,
  };
}

/* ───────────────────────────── fasts and Ramadan ───────────────────────────── */

/** How far ahead the next voluntary fast is looked for (a year and a month: every kind comes within it). */
export const FAST_LOOKAHEAD = 400;

/**
 * The next voluntary fast of the kinds the user chose (Settings.fasts; schedule.ts fastOn, with the fasting
 * deed's own eves): today's while its sehri hasn't ended, else from tomorrow on. With that day's sehri end.
 */
export function nextFast(s: Settings, now: Date): { ymd: YMD; occasion: FastKind; sehri: Date } | null {
  const place = s.place;
  if (!place) return null;
  const ts = timeSettings(s, place);
  const today = ymdIn(now, place.tz);
  const deed = deedOf("fasting-sunnah");
  const eves = deed?.schedule.type === "time" ? deed.schedule.days : undefined;
  const start = now < dayTimes(ts, today).sehri ? today : addDays(today, 1);
  for (let i = 0; i <= FAST_LOOKAHEAD; i++) {
    const ymd = addDays(start, i);
    const fast = fastOn(s, ymd, eves);
    if (fast) return { ymd, occasion: fast.occasion, sehri: dayTimes(ts, ymd).sehri };
  }
  return null;
}

/**
 * Ramadan by the user's Hijri calendar (with their adjustment), where they live: the day of it today, or the day
 * it begins and how many days are left until then.
 */
export function ramadanFacts(s: Settings, now: Date): { day: number } | { start: YMD; days: number } {
  const tz = zoneOf(s);
  const today = ymdIn(now, tz);
  const h = hijriOfDay(today, tz, s.hijriAdjust);
  if (h.month === 9) return { day: h.day };
  const start = ramadanStart(today, tz, s.hijriAdjust);
  return { start, days: dayIndex(start) - dayIndex(today) };
}

/* ───────────────────────────── the Quran ───────────────────────────── */

export type Ayah = { surah: number; ayah: number };

export const isSurah = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 114;

/** A real ayah (components/quran-index.tsx isAyah): old or damaged saved data never makes a broken link. */
export function isAyah(p: unknown): p is Ayah {
  if (!p || typeof p !== "object") return false;
  const { surah, ayah } = p as Ayah;
  return isSurah(surah) && Number.isInteger(ayah) && ayah >= 1 && ayah <= AYAH_COUNTS[surah - 1];
}

/** Where the reader stopped last (AppState.lastRead), if it is a real ayah. */
export const lastReadOf = (app: AppState): Ayah | null => (isAyah(app.lastRead) ? { surah: app.lastRead.surah, ayah: app.lastRead.ayah } : null);

/** The saved bookmarks that are real ayahs ("q:2:255"), as the Quran page lists them. */
export function bookmarkKeys(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((k): k is string => {
    const m = typeof k === "string" ? /^q:(\d{1,3}):(\d{1,3})$/.exec(k) : null;
    return Boolean(m) && isAyah({ surah: Number(m![1]), ayah: Number(m![2]) });
  });
}

/** "This ayah": the reader's (the one listened to, else the one at the top of the screen), else the one playing. */
export function ayahHere(ctx: Pick<PlanContext, "reader" | "listening">): Ayah | null {
  const r = ctx.reader;
  if (r && r.ayah !== null && isAyah({ surah: r.surah, ayah: r.ayah })) return { surah: r.surah, ayah: r.ayah };
  const l = ctx.listening;
  return l && isAyah({ surah: l.surah, ayah: l.ayah }) ? { surah: l.surah, ayah: l.ayah } : null;
}

/** "This surah" for the next and the one before: the reader's, else the one playing, else where reading stopped. */
export function surahHere(ctx: Pick<PlanContext, "reader" | "listening">, app: AppState): number | null {
  if (ctx.reader && isSurah(ctx.reader.surah)) return ctx.reader.surah;
  if (ctx.listening && isSurah(ctx.listening.surah)) return ctx.listening.surah;
  return lastReadOf(app)?.surah ?? null;
}

/** The recitation as it was when the mic was pressed: the reader's player once started, else the phone's player. */
export function playerState(ctx: Pick<PlanContext, "reader" | "listening">): "playing" | "paused" | null {
  if (ctx.reader && ctx.reader.state !== "idle") return ctx.reader.state;
  return ctx.listening ? ctx.listening.state : null;
}

/** Before noon where the user lives: the morning's amal is suggested, else the evening's. */
export const morningNow = (now: Date, tz: string) => Number(hhmmIn(now, tz).slice(0, 2)) < 12;
