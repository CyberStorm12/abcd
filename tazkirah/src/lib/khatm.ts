/**
 * The khatm plan: the whole Quran by para (juz), finished in some days (30, 60, or by a date) from para 1 or from a
 * chosen para (the ones before it count as read). Each day shows that day's paras at the plan's pace and where the
 * first of them begins; a para is marked read, or the mark taken back, on its own. Nothing is ever counted against
 * the reader: a day missed adds nothing to the next, so whoever is behind sees only what comes next, at the same
 * pace. Pure; the plan lives in AppState.khatm (store.ts), on this device only, and in the backup (backup.ts).
 */
import { IS_APP } from "./target";
import { bn } from "./bn";
import { dateKey } from "./settings";
import { addDays, dayIndex, parseYmd, ymdKey } from "./time";

export const PARAS = 30;

/** Each para's first ayah [surah, ayah], as data/corpus.db's juz table has them (tests/khatm.test.ts holds them to it). */
export const PARA_START: readonly (readonly [number, number])[] = [
  [1, 1], [2, 142], [2, 253], [3, 93], [4, 24], [4, 148], [5, 82], [6, 111], [7, 88], [8, 41],
  [9, 93], [11, 6], [12, 53], [15, 1], [17, 1], [18, 75], [21, 1], [23, 1], [25, 21], [27, 56],
  [29, 46], [33, 31], [36, 28], [39, 32], [41, 47], [46, 1], [51, 31], [58, 1], [67, 1], [78, 1],
];

/** The plan's page. */
export const KHATM_HREF = IS_APP ? "/quran/khatm/" : "/quran/khatm";

/** The longest plan the page offers, in days from its first. */
export const KHATM_MAX_DAYS = 730;

export type Khatm = {
  /** The day it began, where the user lives ("2026-12-03"). */
  start: string;
  /** The day to finish by, inclusive. */
  end: string;
  /** The para it began from (1–30): the pace is that para to the last over the days. */
  from: number;
  /** Para ("13") → the day it was marked read; the ones before `from` carry the day before the start. */
  read: Record<string, string>;
};

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isPara = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= PARAS;
const days = (from: string, to: string) => dayIndex(parseYmd(to)) - dayIndex(parseYmd(from));

/** The plan as kept, or none: whatever an older, broken or hand-made state holds (store.ts, backup.ts). */
export function khatmOf(v: unknown): Khatm | null {
  if (!isRecord(v)) return null;
  const start = dateKey(v.start);
  const end = dateKey(v.end);
  if (!start || !end || end < start) return null;
  const read: Record<string, string> = {};
  if (isRecord(v.read)) {
    for (const [k, day] of Object.entries(v.read)) {
      const para = /^\d{1,2}$/.test(k) ? Number(k) : 0;
      const on = dateKey(day);
      if (isPara(para) && on) read[String(para)] = on;
    }
  }
  return { start, end, from: isPara(v.from) ? v.from : 1, read };
}

/** The last day of a plan of `n` days begun on `today` (30 days: today and the 29 after it). */
export function endAfter(today: string, n: number): string {
  return ymdKey(addDays(parseYmd(today), Math.max(1, Math.round(n)) - 1));
}

/** A new plan from `today` to `end` (inclusive; not before today), from para `from`. */
export function newKhatm(today: string, end: string, from = 1): Khatm {
  const first = isPara(from) ? from : 1;
  const before = ymdKey(addDays(parseYmd(today), -1));
  const read: Record<string, string> = {};
  for (let p = 1; p < first; p++) read[String(p)] = before;
  return { start: today, end: end < today ? today : end, from: first, read };
}

/** Para `para` marked read on `today`, or (read false) the mark taken back. */
export function markPara(k: Khatm, para: number, read: boolean, today: string): Khatm {
  if (!isPara(para) || read === Boolean(k.read[String(para)])) return k;
  const marks = { ...k.read };
  if (read) marks[String(para)] = today;
  else delete marks[String(para)];
  return { ...k, read: marks };
}

export type KhatmDay = {
  /** Paras read, of 30. */
  done: number;
  complete: boolean;
  /** Today's paras, in order: the first not read before today, as many as the plan gives today. */
  today: number[];
  /** Today's paras still to read. */
  left: number[];
  /** The first para not read yet (where reading goes on), null once all are read. */
  next: number | null;
  /** The day to finish by, while it is still ahead (or today); null once it has passed. */
  ends: string | null;
};

/**
 * Where the plan stands on `today`. Today's share is the plan's pace on its own day, whole paras: the plan's paras
 * spread evenly over its days (day n has the paras from n × pace to (n + 1) × pace), at least one. A pace under one
 * a day keeps a para over more days than one; a pace over one gives some days one more. The paras are the first
 * ones not read before today, so a day missed or read ahead changes only where today's start, never how many.
 */
export function khatmDay(k: Khatm, today: string): KhatmDay {
  const isRead = (p: number) => Boolean(k.read[String(p)]);
  // marked before today (or on a day the phone's clock has since gone back from)
  const readBefore = (p: number) => isRead(p) && k.read[String(p)] !== today;
  const all = Array.from({ length: PARAS }, (_, i) => i + 1);
  const done = all.filter(isRead).length;
  const plan = PARAS - k.from + 1;
  const span = planDays(k.start, k.end);
  const n = Math.max(0, days(k.start, today));
  const share = Math.max(1, Math.floor(((n + 1) * plan) / span) - Math.floor((n * plan) / span));
  const todays = all.filter((p) => !readBefore(p)).slice(0, share);
  return {
    done,
    complete: done === PARAS,
    today: todays,
    left: todays.filter((p) => !isRead(p)),
    next: all.find((p) => !isRead(p)) ?? null,
    ends: k.end >= today ? k.end : null,
  };
}

/** The days a plan from `start` to `end` has, both counted. */
export function planDays(start: string, end: string): number {
  return Math.max(1, days(start, end) + 1);
}

/**
 * The pace of a plan from para `from` over `span` days, in words: "প্রতিদিন ১ পারা", "প্রতিদিন ১ বা ২ পারা",
 * "এক পারা ২ দিনে", "এক পারা প্রায় ৩ দিনে", "প্রতিদিন প্রায় ১ পারা".
 */
export function paceBn(from: number, span: number): string {
  const plan = PARAS - (isPara(from) ? from : 1) + 1;
  const d = Math.max(1, Math.round(span));
  const pace = plan / d;
  if (Number.isInteger(pace)) return `প্রতিদিন ${bn(pace)} পারা`;
  if (pace > 1) return `প্রতিদিন ${bn(Math.floor(pace))} বা ${bn(Math.ceil(pace))} পারা`;
  const per = d / plan;
  if (Number.isInteger(per)) return `এক পারা ${bn(per)} দিনে`;
  return per < 1.5 ? "প্রতিদিন প্রায় ১ পারা" : `এক পারা প্রায় ${bn(Math.round(per))} দিনে`;
}

/** "১ম", "২য়", "৪র্থ", "১৩তম": a para's place in Bengali. */
export function ordinalBn(n: number): string {
  const short: Record<number, string> = { 1: "ম", 2: "য়", 3: "য়", 4: "র্থ", 5: "ম", 6: "ষ্ঠ", 7: "ম", 8: "ম", 9: "ম", 10: "ম" };
  return bn(n) + (short[n] ?? "তম");
}

/** "১৩তম", "১৩তম ও ১৪তম", "১৩তম থেকে ১৫তম", "২য়, ৫ম ও ৯ম": paras (in order) as a sentence names them. */
export function parasBn(paras: number[]): string {
  if (paras.length >= 3 && paras.every((p, i) => i === 0 || p === paras[i - 1] + 1)) {
    return `${ordinalBn(paras[0])} থেকে ${ordinalBn(paras[paras.length - 1])}`;
  }
  const names = paras.map(ordinalBn);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} ও ${names[names.length - 1]}` : (names[0] ?? "");
}

/** The home's line while a plan goes on: "খতম: ১২/৩০ পারা · আজ ১৩তম পারা"; none without a plan or once it is complete. */
export function khatmLine(k: Khatm | null, today: string): string | null {
  if (!k) return null;
  const d = khatmDay(k, today);
  if (d.complete) return null;
  const now = d.left.length ? `আজ ${parasBn(d.left)} পারা` : "আজকের অংশ পড়া হয়েছে";
  return `খতম: ${bn(d.done)}/${bn(PARAS)} পারা · ${now}`;
}
