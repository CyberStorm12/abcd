import { bn } from "./bn";

export const HIJRI_MONTHS_BN = [
  "মুহাররম", "সফর", "রবিউল আউয়াল", "রবিউস সানি", "জমাদিউল আউয়াল", "জমাদিউস সানি",
  "রজব", "শাবান", "রমজান", "শাওয়াল", "জিলকদ", "জিলহজ",
];
const BN_MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];

export type Hijri = { day: number; month: number; year: number };

/** Umm al-Qura calendar via Intl, shifted by the user's moon-sighting adjustment (days). */
export function hijriOf(date: Date, tz: string, adjust = 0): Hijri {
  const shifted = new Date(date.getTime() + adjust * 86_400_000);
  const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
    timeZone: tz,
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts(shifted);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { day: get("day"), month: get("month"), year: get("year") || get("relatedYear") };
}

export function hijriLabel(h: Hijri) {
  return `${bn(h.day)} ${HIJRI_MONTHS_BN[h.month - 1]} ${bn(h.year)} হিজরি`;
}

export function gregorianLabel(date: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, day: "numeric", month: "numeric", year: "numeric" })
    .formatToParts(date)
    .reduce<Record<string, string>>((a, p) => ((a[p.type] = p.value), a), {});
  return `${bn(parts.day)} ${BN_MONTHS[Number(parts.month) - 1]} ${bn(parts.year)}`;
}
