/**
 * The Bangla (বঙ্গাব্দ) date by Bangladesh's revised calendar (2019): 1 Boishakh is 14 April; Boishakh to
 * Ashwin have 31 days; Kartik to Magh, and Chaitra, have 30; Falgun has 29, or 30 when its February is a
 * Gregorian leap year's; the year is the Gregorian year − 593 from 1 Boishakh on (− 594 before it). Not West
 * Bengal's calendar, which differs. A civil date: it changes at midnight with the English one.
 */
import { bn } from "./bn";
import type { YMD } from "./time";

export const BANGLA_MONTHS = [
  "বৈশাখ", "জ্যৈষ্ঠ", "আষাঢ়", "শ্রাবণ", "ভাদ্র", "আশ্বিন",
  "কার্তিক", "অগ্রহায়ণ", "পৌষ", "মাঘ", "ফাল্গুন", "চৈত্র",
].map((m) => m.normalize("NFC"));

export type BanglaDate = { day: number; month: number; year: number };

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The Bangla date of a local calendar day. */
export function banglaDate({ y, m, d }: YMD): BanglaDate {
  const fromBoishakh = m > 4 || (m === 4 && d >= 14);
  const startYear = fromBoishakh ? y : y - 1; // the Gregorian year 1 Boishakh fell in
  let n = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(startYear, 3, 14)) / 86_400_000);
  // Falgun's February is the next Gregorian year's
  const lengths = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, isLeap(startYear + 1) ? 30 : 29, 30];
  let month = 0;
  while (month < 11 && n >= lengths[month]) n -= lengths[month++];
  return { day: n + 1, month: month + 1, year: startYear - 593 };
}

/** "১৭ অগ্রহায়ণ ১৪৩৩ বঙ্গাব্দ". */
export function banglaLabel(b: BanglaDate): string {
  return `${bn(b.day)} ${BANGLA_MONTHS[b.month - 1]} ${bn(b.year)} বঙ্গাব্দ`;
}

/** Whether the Bangla date is shown with the others: for a place in Bangladesh only. */
export const showsBanglaDate = (tz: string | undefined) => tz === "Asia/Dhaka" || tz === "Asia/Dacca";
