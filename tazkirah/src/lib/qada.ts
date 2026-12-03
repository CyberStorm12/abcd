/**
 * The private make-up (qada) counter's arithmetic. The user types what was left of each prayer and of the
 * fasts before; "+১ আদায় করেছি" takes one off. With its switch on (on unless turned off), from the moment the
 * counter or the switch is turned on, a prayer left unticked once its day is over is added by itself
 * (qada-auto.ts): never one from before that moment, nor a day reminders were paused, nor a day the app was
 * never opened on without asking first; each one added can be taken back. The app decides nothing about what
 * anyone owes: it counts the unticked prayers as the person chose, and the person can always correct it. The
 * fasts change only by the user. It stays on the device (AppState.qada) and is never sent.
 */
import type { PrayerName } from "@/content/deeds";
import type { Qada, QadaKind, QadaRun, QadaState } from "./store";
import { PRAYERS, PRAYER_BN, dateKey } from "./settings";
import { bn } from "./bn";
import { addDays, dayIndex, parseYmd, ymdKey } from "./time";

export const QADA_KINDS: QadaKind[] = [...PRAYERS, "fast"];
export const QADA_BN: Record<QadaKind, string> = { ...PRAYER_BN, fast: "রোজা" };
/** The most one count can be. */
export const QADA_MAX = 99_999;
/** The days the pace is taken over (older days of the log are let go). */
export const QADA_PACE_DAYS = 28;

type Group = "salah" | "fast";
const groupOf = (kind: QadaKind): Group => (kind === "fast" ? "fast" : "salah");
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const whole = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? Math.min(v, QADA_MAX) : 0);
const record = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** How many prayer days of automatic additions are kept to review (Qada.added). */
export const QADA_ADDED_DAYS = 30;
/** A run of pending days is kept only this long (a few years, prayer by prayer); the runs themselves, at most this many. */
const RUN_DAYS_MAX = 3660;
const RUNS_MAX = 200;
/**
 * The automatic count came with the version of December 2026: a `since` earlier than this is no moment it
 * began, and a clock that reads earlier is wrong (one reset to a default date), so the count waits for it.
 */
export const SINCE_MIN = Date.UTC(2026, 10, 1);

/** Real prayers, each once, in the day's order; null when there are none. */
function prayersOf(v: unknown): PrayerName[] | null {
  if (!Array.isArray(v)) return null;
  const list = PRAYERS.filter((p) => v.includes(p));
  return list.length ? list : null;
}

/** The pending days as kept: real dates in order, each run with real prayers, none overlapping the one before. */
function runsOf(v: unknown): QadaRun[] {
  if (!Array.isArray(v)) return [];
  const out: QadaRun[] = [];
  for (const r of v.slice(0, RUNS_MAX)) {
    const from = dateKey(record(r).from);
    const until = dateKey(record(r).until);
    if (!from || !until || from > until || dayIndex(parseYmd(until)) - dayIndex(parseYmd(from)) >= RUN_DAYS_MAX) continue;
    const raw = record(r).prayers;
    const prayers = raw === undefined ? PRAYERS : prayersOf(raw);
    if (!prayers || (out.length && from <= out[out.length - 1].until)) continue;
    out.push(prayers.length === PRAYERS.length ? { from, until } : { from, until, prayers });
  }
  return out;
}

/** The prayers added by themselves, by real prayer day: the newest QADA_ADDED_DAYS days. */
function addedOf(v: unknown): Record<string, PrayerName[]> {
  const out: Record<string, PrayerName[]> = {};
  const days = Object.keys(record(v))
    .filter((d) => dateKey(d) !== null)
    .sort()
    .slice(-QADA_ADDED_DAYS);
  for (const d of days) {
    const list = prayersOf(record(v)[d]);
    if (list) out[d] = list;
  }
  return out;
}

/**
 * The counter as kept, or off and empty: whatever an older or broken state holds. The automatic count's parts
 * a state lacks (one saved before it) or holds broken: its switch on (the owner's choice: on unless the person
 * turned it off, which then stays off; it counts only while the counter is on too); its moment `now` (this
 * version's first run: nothing earlier is ever added) while both are on, else none until they are turned on;
 * nothing settled, added or pending. A moment kept is never moved: while the clock reads earlier (set back,
 * or one that was ahead when the count began), the count waits (qada-auto.ts).
 */
export function qadaOf(v: unknown, now: number = Date.now()): QadaState {
  const q = record(v);
  const left: Qada["left"] = {};
  for (const k of QADA_KINDS) {
    const n = whole(record(q.left)[k]);
    if (n) left[k] = n;
  }
  const log: Qada["log"] = {};
  for (const [day, e] of Object.entries(record(q.log))) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const salah = whole(record(e).salah);
    const fast = whole(record(e).fast);
    if (salah || fast) log[day] = { ...(salah ? { salah } : {}), ...(fast ? { fast } : {}) };
  }
  const on = q.on === true;
  const auto = typeof q.auto === "boolean" ? q.auto : true;
  const given = typeof q.since === "number" && Number.isFinite(q.since) && q.since >= SINCE_MIN ? Math.floor(q.since) : null;
  const since = given ?? (on && auto && now >= SINCE_MIN ? now : null);
  return {
    on,
    left,
    log,
    estimate: q.estimate === true,
    auto,
    since,
    settled: dateKey(q.settled),
    added: addedOf(q.added),
    pending: runsOf(q.pending),
  };
}

/** A count as the user typed it, in Bengali or Latin digits; null when it is no whole number. */
export function parseCount(text: string): number | null {
  const t = text.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/[\s,]/g, "");
  if (!/^\d{1,6}$/.test(t)) return t === "" ? 0 : null;
  return Math.min(Number(t), QADA_MAX);
}

/**
 * One made up (`step` 1: "+১ আদায় করেছি") on `today`, or that tap taken back (−1): what is left goes down
 * by it (never below 0, and a tap with nothing left does nothing), and the day's count for the pace up.
 */
export function madeUp(q: Qada, kind: QadaKind, today: string, step: 1 | -1): Qada {
  const has = q.left[kind] ?? 0;
  if (step === 1 && has <= 0) return q;
  const group = groupOf(kind);
  const was = own(q.log, today) ? q.log[today] : {};
  const entry = { ...was, [group]: Math.max(0, (was[group] ?? 0) + step) };
  if (!entry[group]) delete entry[group];
  const from = ymdKey(addDays(parseYmd(today), -QADA_PACE_DAYS));
  const log: Qada["log"] = {};
  for (const [d, e] of Object.entries(q.log)) if (d > from && d !== today) log[d] = e;
  if (entry.salah || entry.fast) log[today] = entry;
  return { ...q, left: { ...q.left, [kind]: Math.min(QADA_MAX, has - step) }, log };
}

/**
 * Made up a day, of the prayers or of the fasts: over the days from the first one with any in the last
 * QADA_PACE_DAYS up to `today`. 0 without any.
 */
export function qadaPace(log: Qada["log"], today: string, group: Group): number {
  const t = dayIndex(parseYmd(today));
  let first = Infinity;
  let total = 0;
  for (const [d, e] of Object.entries(log)) {
    const n = whole(e?.[group]);
    const i = dayIndex(parseYmd(d));
    if (!n || i > t || t - i >= QADA_PACE_DAYS) continue;
    total += n;
    first = Math.min(first, i);
  }
  return total ? total / (t - first + 1) : 0;
}

/** Days until what is left of the prayers (or the fasts) would be made up at the pace so far; null without a pace or anything left. */
export function qadaDaysLeft(q: Qada, today: string, group: Group): number | null {
  const left = QADA_KINDS.filter((k) => groupOf(k) === group).reduce((n, k) => n + (q.left[k] ?? 0), 0);
  const pace = qadaPace(q.log, today, group);
  return left > 0 && pace > 0 ? Math.ceil(left / pace) : null;
}

/** "প্রায় ৫ দিন", "প্রায় ৩ সপ্তাহ", "প্রায় ৭ মাস", "প্রায় ২ বছর". */
export function aboutDuration(days: number): string {
  if (days < 14) return `প্রায় ${bn(Math.max(1, Math.round(days)))} দিন`;
  if (days < 60) return `প্রায় ${bn(Math.round(days / 7))} সপ্তাহ`;
  if (days < 730) return `প্রায় ${bn(Math.round(days / 30.44))} মাস`;
  return `প্রায় ${bn(Math.round(days / 365.25))} বছর`;
}

/** The home's line, "কাযা বাকি: ফজর ১২০ · যোহর ১১৮ · রোজা ৩০"; null when nothing is left. */
export function qadaLine(q: Qada): string | null {
  const parts = QADA_KINDS.filter((k) => (q.left[k] ?? 0) > 0).map((k) => `${QADA_BN[k]} ${bn(q.left[k]!)}`);
  return parts.length ? `কাযা বাকি: ${parts.join(" · ")}` : null;
}

/** The estimate, "এই হারে শেষ হতে: নামাজ প্রায় ৭ মাস · রোজা প্রায় ৩ সপ্তাহ"; null while there is no pace yet. */
export function qadaEstimateLine(q: Qada, today: string): string | null {
  const salah = qadaDaysLeft(q, today, "salah");
  const fast = qadaDaysLeft(q, today, "fast");
  const parts = [salah !== null ? `নামাজ ${aboutDuration(salah)}` : "", fast !== null ? `রোজা ${aboutDuration(fast)}` : ""].filter(Boolean);
  return parts.length ? `এই হারে শেষ হতে: ${parts.join(" · ")}` : null;
}
