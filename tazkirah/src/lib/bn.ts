import { zoneFormat } from "./time";

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

/** 123 → ১২৩ (also converts digits inside strings like "82a"). */
export function bn(n: number | string): string {
  return String(n).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

export function fromBnDigits(s: string): string {
  return s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

export function pad2(n: number) {
  return n < 10 ? `0${n}` : String(n);
}

/** Bengali clock time, e.g. "৫:১২" — 12-hour with বিকাল/রাত handled by caller. "—" for a time that doesn't exist. */
export function bnTime(d: Date, timeZone?: string): string {
  if (Number.isNaN(d.getTime())) return "—";
  const parts = zoneFormat("en-GB", timeZone, { hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(d);
  const h = parts.find((p) => p.type === "hour")?.value ?? "";
  const m = parts.find((p) => p.type === "minute")?.value ?? "";
  return bn(`${h}:${m}`);
}

const DAY_PERIODS: [number, string][] = [
  [4, "রাত"],
  [6, "ভোর"],
  [12, "সকাল"],
  [15, "দুপুর"],
  [18, "বিকাল"],
  [20, "সন্ধ্যা"],
  [24, "রাত"],
];

/** "ভোর ৫:১২" style label. */
export function bnClock(d: Date, timeZone?: string): string {
  if (Number.isNaN(d.getTime())) return "—";
  const hour = Number(zoneFormat("en-GB", timeZone, { hour: "numeric", hour12: false }).format(d));
  const period = DAY_PERIODS.find(([limit]) => hour < limit)?.[1] ?? "";
  return `${period} ${bnTime(d, timeZone)}`;
}

export const BN_WEEKDAYS = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];
export const BN_WEEKDAYS_SHORT = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহঃ", "শুক্র", "শনি"];
