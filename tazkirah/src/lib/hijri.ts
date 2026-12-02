import { bn } from "./bn";
import { addDays, zoneFormat, zonedTime, type YMD } from "./time";

export const HIJRI_MONTHS_BN = [
  "মুহাররম", "সফর", "রবিউল আউয়াল", "রবিউস সানি", "জমাদিউল আউয়াল", "জমাদিউস সানি",
  "রজব", "শাবান", "রমজান", "শাওয়াল", "জিলকদ", "জিলহজ",
];
const BN_MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];

export type Hijri = { day: number; month: number; year: number };

/** Umm al-Qura calendar via Intl, shifted by the user's moon-sighting adjustment (days). */
export function hijriOf(date: Date, tz: string, adjust = 0): Hijri {
  const shifted = new Date(date.getTime() + adjust * 86_400_000);
  const parts = zoneFormat("en-u-ca-islamic-umalqura-nu-latn", tz, {
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts(shifted);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { day: get("day"), month: get("month"), year: get("year") || get("relatedYear") };
}

/** The Hijri date of a local calendar day, read at noon (clear of midnight and DST changes). */
export function hijriOfDay(ymd: YMD, tz: string, adjust = 0): Hijri {
  return hijriOf(zonedTime(ymd, "12:00", tz), tz, adjust);
}

/**
 * The Hijri date of the night that begins at sunset on the local calendar day `ymd`: the next day's
 * (a Hijri day begins at sunset). Read at noon, an evening would miss Ramadan's first night and fall
 * on the night before Eid.
 */
export function hijriOfNight(ymd: YMD, tz: string, adjust = 0): Hijri {
  return hijriOfDay(addDays(ymd, 1), tz, adjust);
}

/** The Ramadan night (1–30) that begins at sunset on the local calendar day `ymd`, or null when that night isn't in Ramadan. */
export function ramadanNightOf(ymd: YMD, tz: string, adjust = 0): number | null {
  const h = hijriOfNight(ymd, tz, adjust);
  return h.month === 9 ? h.day : null;
}

/**
 * The Hijri date of `ymd` when it is the given month and day, else null. Day 30 of a month that has
 * only 29 days falls on its last day, the 29th.
 */
export function onHijriDate(ymd: YMD, tz: string, adjust: number, date: { month: number; day: number }): Hijri | null {
  const h = hijriOfDay(ymd, tz, adjust);
  if (h.month !== date.month) return null;
  if (h.day === date.day) return h;
  return date.day === 30 && h.day === 29 && hijriOfDay(addDays(ymd, 1), tz, adjust).month !== h.month ? h : null;
}

/** The first local calendar day from `from` (itself included) that is the Hijri `date` (as onHijriDate), within a year and a month. */
export function nextHijriDay(date: { month: number; day: number }, tz: string, adjust: number, from: YMD): YMD | null {
  for (let i = 0; i < 400; i++) {
    const d = addDays(from, i);
    if (onHijriDate(d, tz, adjust, date)) return d;
  }
  return null;
}

export function hijriLabel(h: Hijri) {
  return `${bn(h.day)} ${HIJRI_MONTHS_BN[h.month - 1]} ${bn(h.year)} হিজরি`;
}

export function gregorianLabel(date: Date, tz: string) {
  const parts = zoneFormat("en-CA", tz, { day: "numeric", month: "numeric", year: "numeric" })
    .formatToParts(date)
    .reduce<Record<string, string>>((a, p) => ((a[p.type] = p.value), a), {});
  // en-CA pads the day ("02"); the Hijri line above it doesn't
  return `${bn(Number(parts.day))} ${BN_MONTHS[Number(parts.month) - 1]} ${bn(parts.year)}`;
}
