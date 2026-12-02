/**
 * Ramadan on the home card and the timetable page: the days of the Ramadan in progress or coming, by the
 * user's Hijri calendar (with their moon-sighting adjustment), and each day's sehri end and iftar as
 * prayer.ts gives them (the method, the time source and the user's own minutes; no minutes of the app's).
 */
import { dayTimes, timeSettings } from "./prayer";
import { hijriOfDay, ramadanNightOf, type Hijri } from "./hijri";
import { ODD_NIGHTS } from "./schedule";
import { addDays, ymdIn, ymdKey, type YMD } from "./time";
import type { Settings } from "./settings";

export type RamadanDay = {
  /** 1–30. */
  n: number;
  ymd: YMD;
  /** The day's Hijri date by the user's calendar. */
  hijri: Hijri;
  sehri: Date;
  iftar: Date;
  /** The 30th day when the user's calendar gives the month 29 days: it is Ramadan only if the month has 30. */
  ifThirty?: boolean;
};

/** The local date of 1 Ramadan: of the Ramadan `today` is in, else the next one. */
export function ramadanStart(today: YMD, tz: string, adjust = 0): YMD {
  const h = hijriOfDay(today, tz, adjust);
  if (h.month === 9) return addDays(today, 1 - h.day);
  // the months to go at a lunar month's average length, then the exact day near it
  const guess = Math.round(((9 - h.month + 12) % 12) * 29.53 - (h.day - 1));
  for (const k of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
    const d = addDays(today, guess + k);
    const x = hijriOfDay(d, tz, adjust);
    if (x.month === 9 && x.day === 1) return d;
  }
  for (let i = 1; i <= 400; i++) {
    const d = addDays(today, i);
    if (hijriOfDay(d, tz, adjust).month === 9 && hijriOfDay(addDays(d, -1), tz, adjust).month !== 9) return d;
  }
  return today;
}

/**
 * Ramadan's 30 days for the user's place from 1 Ramadan (ramadanStart), each with its sehri end and
 * iftar. Empty without a place.
 */
export function ramadanDays(settings: Settings, today: YMD): RamadanDay[] {
  const place = settings.place;
  if (!place) return [];
  const ts = timeSettings(settings, place);
  const start = ramadanStart(today, place.tz, settings.hijriAdjust);
  return Array.from({ length: 30 }, (_, i) => {
    const ymd = addDays(start, i);
    const hijri = hijriOfDay(ymd, place.tz, settings.hijriAdjust);
    const t = dayTimes(ts, ymd);
    return { n: i + 1, ymd, hijri, sehri: t.sehri, iftar: t.iftar, ...(hijri.month === 9 ? {} : { ifThirty: true }) };
  });
}

/** How many days before 1 Ramadan the home card appears. */
export const CARD_DAYS_BEFORE = 3;

export type RamadanCard = {
  /** The Ramadan day the times are for (1–30) and its date. */
  day: number;
  ymd: YMD;
  /** The times are for tomorrow (shown after today's iftar, or on the evening before Ramadan begins). */
  tomorrow: boolean;
  /** Days until 1 Ramadan (1…CARD_DAYS_BEFORE) before it begins, 0 once it has. */
  before: number;
  sehri: Date;
  iftar: Date;
  /** What comes next, for the countdown; null before Ramadan's eve (no countdown then). */
  next: { what: "sehri" | "iftar"; at: Date } | null;
  /** The odd night of the last ten that it is now (from Maghrib to Fajr), else null. */
  oddNight: number | null;
  /**
   * The card is for the 30th, on the night before it (the 29th's evening, until Fajr): the moon decides
   * whether that day is Ramadan or Eid, so the card offers to change the date.
   */
  moon: boolean;
};

/**
 * What the home's Ramadan card shows at `now`: during Ramadan today's sehri end and iftar, after iftar the
 * next day's; from CARD_DAYS_BEFORE days before, the first day's. null at other times, and after the last
 * iftar.
 */
export function ramadanCard(settings: Settings, now: Date): RamadanCard | null {
  const place = settings.place;
  if (!place) return null;
  const tz = place.tz;
  const adjust = settings.hijriAdjust;
  const ts = timeSettings(settings, place);
  const today = ymdIn(now, tz);
  const tomorrowYmd = addDays(today, 1);
  const h = hijriOfDay(today, tz, adjust);
  const t = dayTimes(ts, today);
  const evening = now >= t.maghrib;

  // the night it is now: from Maghrib, the one that began this evening; before Fajr, last evening's
  const nightOf = evening ? ramadanNightOf(today, tz, adjust) : now < t.fajr ? ramadanNightOf(addDays(today, -1), tz, adjust) : null;
  const oddNight = nightOf !== null && ODD_NIGHTS.includes(nightOf) ? nightOf : null;

  const card = (ymd: YMD, day: number, tomorrow: boolean, before: number, countdown: boolean): RamadanCard => {
    const d = ymdKey(ymd) === ymdKey(today) ? t : dayTimes(ts, ymd);
    const next = !countdown ? null : now < d.sehri ? { what: "sehri" as const, at: d.sehri } : { what: "iftar" as const, at: d.iftar };
    const moon = day === 30 && now < d.fajr;
    return { day, ymd, tomorrow, before, sehri: d.sehri, iftar: d.iftar, next, oddNight, moon };
  };

  if (h.month === 9) {
    if (now < t.iftar) return card(today, h.day, false, 0, true);
    const next = hijriOfDay(tomorrowYmd, tz, adjust);
    return next.month === 9 ? card(tomorrowYmd, next.day, true, 0, true) : null;
  }
  for (let k = 1; k <= CARD_DAYS_BEFORE; k++) {
    const d = addDays(today, k);
    const x = hijriOfDay(d, tz, adjust);
    if (x.month === 9 && x.day === 1) return card(d, 1, k === 1, k, k === 1 && evening);
  }
  return null;
}

/**
 * From the last iftar of the calendar's Ramadan until the next Fajr: the day the calendar makes Eid, which
 * the moon may not (then the date wants changing, and the 30th fast has its sehri). Else null.
 */
export function eidAhead(settings: Settings, now: Date): YMD | null {
  const place = settings.place;
  if (!place) return null;
  const tz = place.tz;
  const adjust = settings.hijriAdjust;
  const today = ymdIn(now, tz);
  const h = hijriOfDay(today, tz, adjust);
  if (h.month !== 9 && !(h.month === 10 && h.day === 1)) return null;
  const t = dayTimes(timeSettings(settings, place), today);
  if (h.month === 10) return now < t.fajr ? today : null;
  const tomorrow = addDays(today, 1);
  return now >= t.iftar && hijriOfDay(tomorrow, tz, adjust).month === 10 ? tomorrow : null;
}
