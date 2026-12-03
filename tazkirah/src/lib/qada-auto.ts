/**
 * The automatic qada count, at the owner's request: the numbers the person typed stay as they are, and from
 * the moment the counter, or its switch "টিক না দেওয়া নামাজ নিজে থেকে যোগ হবে", is turned on (`since`), a
 * prayer left unticked is added to what is left of it once its prayer day is over: at the next Fajr, when the
 * home's prayer card moves on to the new day (prayer.ts prayerDayOf; until then yesterday's prayers can still
 * be ticked). Never a prayer whose time began before `since`, nothing on a day reminders were paused (either
 * scope; no reason is asked, named or implied), never above QADA_MAX, and the pace (Qada.log) is not touched.
 * A day the app was never opened on (AppState.openedDays) is not added by itself, since there was no chance
 * to tick: such days, however many, make one question, and either answer settles them for good. Each prayer
 * day is settled once (Qada.settled): running it again, on two tabs, or after a restore adds nothing twice.
 * What was added (the last QADA_ADDED_DAYS days) can be reviewed and any one taken back, and a tick given to
 * it later takes it back too. The app decides nothing about what anyone owes: it counts the unticked prayers
 * as the person chose, and the person can always correct it. Pure: the store saves (store.ts qadaFront…).
 */
import type { PrayerName } from "@/content/deeds";
import type { AppState, Qada, QadaRun, QadaState } from "./store";
import { PRAYERS, PRAYER_BN, dateKey } from "./settings";
import { dayTimes, prayerDayOf, timeSettings } from "./prayer";
import { dayMonthBn, pausedOn } from "./pause";
import { QADA_ADDED_DAYS, QADA_MAX, qadaOf } from "./qada";
import { addDays, dayIndex, parseYmd, ymdIn, ymdKey } from "./time";
import { bn } from "./bn";

/** How many prayer days the record of the days the app was in front keeps (AppState.openedDays). */
export const OPENED_DAYS = 40;

/** What the count reads from the state. */
export type QadaInput = Pick<AppState, "settings" | "tracks" | "pauses" | "qada" | "openedDays">;

const nextDay = (d: string) => ymdKey(addDays(parseYmd(d), 1));
const prevDay = (d: string) => ymdKey(addDays(parseYmd(d), -1));
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** The prayers ticked on `day`. */
function ticksOn(tracks: AppState["tracks"] | undefined, day: string): PrayerName[] {
  const list = tracks && own(tracks, day) ? tracks[day] : null;
  return Array.isArray(list) ? list : [];
}

/** Whether the automatic count runs: the counter and its switch on, with the moment it began. */
export function autoRuns(q: QadaState): boolean {
  return q.on && q.auto && q.since !== null;
}

/** The record of opened prayer days as kept: real dates, each once, in order, the last OPENED_DAYS. */
export function openedOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((d): d is string => dateKey(d) !== null))].sort().slice(-OPENED_DAYS);
}

/** The record with prayer day `day` in it; the same list when it is there already. */
export function openedWith(list: string[] | undefined, day: string): string[] {
  if (Array.isArray(list) && list.includes(day)) return list;
  return openedOf([...openedOf(list), day]);
}

/**
 * The prayers of prayer day `day` the count would add: none on a paused day; else those not ticked whose time
 * began at or after `since`. Only the days around `since` need their times (every prayer of a later day began
 * after it); `sinceDay`: the date `since` falls on where the user lives, `today`: the date it is there now.
 */
function countableOn(s: QadaInput, day: string, since: number, sinceDay: string, today: string): PrayerName[] {
  if (pausedOn(s, day, today)) return [];
  const ticked = ticksOn(s.tracks, day);
  const list = PRAYERS.filter((p) => !ticked.includes(p));
  if (!list.length || day > nextDay(sinceDay) || !s.settings.place) return list;
  const t = dayTimes(timeSettings(s.settings, s.settings.place), parseYmd(day));
  // a time that doesn't exist that day (NaN) is never at or after anything: not counted
  return list.filter((p) => t[p].getTime() >= since);
}

/** One more of each of `list` (never above QADA_MAX), noted under `day` for the review list. */
function addTo(left: Qada["left"], added: Record<string, PrayerName[]>, day: string, list: PrayerName[]) {
  const done: PrayerName[] = [];
  for (const p of list) {
    const n = left[p] ?? 0;
    if (n >= QADA_MAX) continue;
    left[p] = n + 1;
    done.push(p);
  }
  if (done.length) {
    const was = own(added, day) ? added[day] : [];
    added[day] = PRAYERS.filter((p) => done.includes(p) || was.includes(p));
  }
}

/** `day` and its prayers added to the pending runs: onto the last run when it is the day after, with the same prayers. */
function pendingAdd(runs: QadaRun[], day: string, list: PrayerName[]) {
  const all = list.length === PRAYERS.length;
  const last = runs[runs.length - 1];
  const same = last && (all ? !last.prayers : Boolean(last.prayers) && last.prayers!.join() === list.join());
  if (last && same && nextDay(last.until) === day) runs[runs.length - 1] = { ...last, until: day };
  else runs.push(all ? { from: day, until: day } : { from: day, until: day, prayers: list });
}

/** The review list without the days before the last QADA_ADDED_DAYS prayer days to `current`. */
function recent(added: Record<string, PrayerName[]>, current: string): Record<string, PrayerName[]> {
  const from = ymdKey(addDays(parseYmd(current), -QADA_ADDED_DAYS));
  const out: Record<string, PrayerName[]> = {};
  for (const d of Object.keys(added).sort()) if (d >= from) out[d] = added[d];
  return out;
}

/**
 * The counter with every prayer day over since the last one settled now settled, each exactly once: a day
 * the app was opened on adds its countable prayers (countableOn), a day it wasn't goes to the question
 * (`pending`), and `settled` moves to the last day over (the day before the prayer day of `now`). Only while
 * the counter and its switch are on and a place is set (no prayer times without one). null: nothing changes.
 */
export function settleQada(s: QadaInput, now: Date): QadaState | null {
  const place = s.settings.place;
  if (!s.qada || !place) return null;
  const q = qadaOf(s.qada, now.getTime());
  if (!autoRuns(q)) return null;
  const since = q.since!;
  const current = ymdKey(prayerDayOf(s.settings, now));
  const last = prevDay(current);
  const sinceDay = ymdKey(ymdIn(new Date(since), place.tz));
  // no prayer of a day before the one `since` falls on began after it (the day before that is looked at too,
  // for an Isha far north that begins after midnight)
  const first = prevDay(sinceDay);
  const from = q.settled && q.settled >= first ? nextDay(q.settled) : first;
  if (from > last) return null;
  const today = ymdKey(ymdIn(now, place.tz));
  const opened = new Set(openedOf(s.openedDays));
  const left = { ...q.left };
  const added = { ...q.added };
  const pending = q.pending.slice();
  for (let d = from; d <= last; d = nextDay(d)) {
    const list = countableOn(s, d, since, sinceDay, today);
    if (!list.length) continue;
    if (opened.has(d)) addTo(left, added, d, list);
    else pendingAdd(pending, d, list);
  }
  return { ...q, left, added: recent(added, current), pending, settled: last };
}

/**
 * The app is in front at `now`: its prayer day noted as one the app was opened on, and the days over settled
 * (settleQada). Only while the automatic count runs with a place set. null: nothing changes.
 */
export function qadaOnFront(s: QadaInput, now: Date): Pick<AppState, "qada" | "openedDays"> | null {
  if (!s.qada || !s.settings.place) return null;
  if (!autoRuns(qadaOf(s.qada, now.getTime()))) return null;
  const openedDays = openedWith(s.openedDays, ymdKey(prayerDayOf(s.settings, now)));
  const qada = settleQada({ ...s, openedDays }, now);
  if (!qada && openedDays === s.openedDays) return null;
  return { qada: qada ?? s.qada, openedDays };
}

/**
 * The counter (`on`) or its automatic count (`auto`) turned on or off at `now`. Turning the counter on turns
 * the automatic count on with it (the owner's choice: on unless turned off). Once both are on, from not, the
 * count begins at `now`: nothing before it is ever added or asked about, and the prayer day of `now` is
 * noted as opened. Turning either off only stops it: what was added stays, and "আগের মতো করুন" (undo.ts)
 * puts the switches back with the count's moment as it was.
 */
export function qadaSwitched(s: QadaInput, patch: { on?: boolean; auto?: boolean }, now: Date): Pick<AppState, "qada" | "openedDays"> {
  const q = qadaOf(s.qada, now.getTime());
  const on = patch.on ?? q.on;
  const auto = patch.on === true && !q.on ? true : (patch.auto ?? q.auto);
  const starts = on && auto && !(q.on && q.auto);
  const qada: QadaState = starts ? { ...q, on, auto, since: now.getTime(), settled: null, pending: [] } : { ...q, on, auto };
  const day = starts && s.settings.place ? ymdKey(prayerDayOf(s.settings, now)) : null;
  return { qada, openedDays: day ? openedWith(s.openedDays, day) : s.openedDays };
}

/**
 * The question answered. "যোগ করুন": each pending day's prayers not ticked by now, one more each (never above
 * QADA_MAX), noted for the review list as a day settled by itself is; "যোগ করবেন না": nothing. Either way
 * those days are settled for good. `current`: the prayer day it is now (the review list's window).
 */
export function qadaAnswered(q: QadaState, yes: boolean, tracks: AppState["tracks"], current: string): QadaState {
  if (!q.pending.length) return q;
  if (!yes) return { ...q, pending: [] };
  const left = { ...q.left };
  const added = { ...q.added };
  for (const run of q.pending) {
    for (let d = run.from; d <= run.until; d = nextDay(d)) {
      const ticked = ticksOn(tracks, d);
      addTo(left, added, d, (run.prayers ?? PRAYERS).filter((p) => !ticked.includes(p)));
    }
  }
  return { ...q, left, added: recent(added, current), pending: [] };
}

/** One added by itself taken back ("বাদ দিন", or a tick given to it later): its count one less (never below none), and off the list. */
export function qadaTakenBack(q: QadaState, day: string, prayer: PrayerName): QadaState {
  const list = own(q.added, day) ? q.added[day] : [];
  if (!list.includes(prayer)) return q;
  const added = { ...q.added };
  const rest = list.filter((p) => p !== prayer);
  if (rest.length) added[day] = rest;
  else delete added[day];
  return { ...q, left: { ...q.left, [prayer]: Math.max(0, (q.left[prayer] ?? 0) - 1) }, added };
}

/** A take back undone ("ফেরান"): the count one more again (never above QADA_MAX) and back on the list. */
export function qadaPutBack(q: QadaState, day: string, prayer: PrayerName): QadaState {
  const list = own(q.added, day) ? q.added[day] : [];
  if (list.includes(prayer) || (q.left[prayer] ?? 0) >= QADA_MAX) return q;
  return {
    ...q,
    left: { ...q.left, [prayer]: (q.left[prayer] ?? 0) + 1 },
    added: { ...q.added, [day]: PRAYERS.filter((p) => p === prayer || list.includes(p)) },
  };
}

/**
 * The counter after a backup is restored at `now`, on this phone or a new one (backup.ts restoredState): the
 * file's, except that its automatic count, if it runs, begins again at `now`. The ticks it brings may lack
 * the ones given after it was made, so no day before the restore is counted from them, and no day already
 * settled, here (`device`) or in the file, is looked at again: the later of the two settled days is kept.
 * The file's question, if one waits, stays.
 */
export function qadaRestored(device: Qada | undefined, restored: Qada, now: Date): QadaState {
  const q = qadaOf(restored, now.getTime());
  const here = device === undefined ? null : qadaOf(device, now.getTime()).settled;
  const settled = here !== null && (q.settled === null || here > q.settled) ? here : q.settled;
  return { ...q, settled, since: autoRuns(q) ? Math.max(q.since!, now.getTime()) : q.since };
}

/* ───────────── what the screens say ───────────── */

/** The days a pending run list covers, consecutive runs joined: [from, until] each. */
function spans(runs: QadaRun[]): [string, string][] {
  const out: [string, string][] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && nextDay(last[1]) === r.from) last[1] = r.until;
    else out.push([r.from, r.until]);
  }
  return out;
}

/** "৩ ডিসেম্বর", with the year when it isn't this one ("৩ ডিসেম্বর ২০২৫"). */
function dateBn(day: string, today: string): string {
  return day.slice(0, 4) === today.slice(0, 4) ? dayMonthBn(day) : `${dayMonthBn(day)} ${bn(day.slice(0, 4))}`;
}

/** "৩–৫ ডিসেম্বর", "৩০ নভেম্বর–২ ডিসেম্বর", "৩ ডিসেম্বর". */
function spanBn([from, until]: [string, string], today: string): string {
  if (from === until) return dateBn(from, today);
  if (from.slice(0, 7) === until.slice(0, 7)) return `${bn(Number(from.slice(8)))}–${dateBn(until, today)}`;
  return `${dateBn(from, today)}–${dateBn(until, today)}`;
}

/** "ক ও খ", "ক, খ ও গ". */
function andList(parts: string[]): string {
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ও ${parts[parts.length - 1]}`;
}

/** The question, when one waits: its words, and how many prayers "যোগ করুন" would add now (ticks given since are left out). */
export type QadaAsk = { text: string; count: number };

/**
 * "৩–৫ ডিসেম্বর অ্যাপ খোলা হয়নি। সেই দিনগুলোর ১৫ ওয়াক্ত নামাজ কাযার হিসাবে যোগ করবেন?"; null while the count
 * doesn't run, nothing waits, or every prayer of those days has been ticked since. Says what the app knows,
 * never more: that it wasn't opened.
 */
export function qadaAsk(q: QadaState, tracks: AppState["tracks"], today: string): QadaAsk | null {
  if (!autoRuns(q) || !q.pending.length) return null;
  let count = 0;
  let days = 0;
  for (const run of q.pending) {
    for (let d = run.from; d <= run.until; d = nextDay(d)) {
      const ticked = ticksOn(tracks, d);
      count += (run.prayers ?? PRAYERS).filter((p) => !ticked.includes(p)).length;
      days++;
    }
  }
  if (!count) return null;
  const list = spans(q.pending);
  const when =
    list.length <= 3
      ? andList(list.map((sp) => spanBn(sp, today)))
      : `${dateBn(list[0][0], today)} থেকে ${dateBn(list[list.length - 1][1], today)} পর্যন্ত ${bn(days)} দিন`;
  return { text: `${when} অ্যাপ খোলা হয়নি। ${days === 1 ? "সেদিনের" : "সেই দিনগুলোর"} ${bn(count)} ওয়াক্ত নামাজ কাযার হিসাবে যোগ করবেন?`, count };
}

/** What was added by itself, newest day first, each with its prayers in the day's order. */
export function qadaAddedDays(q: QadaState): [string, PrayerName[]][] {
  return Object.keys(q.added)
    .sort()
    .reverse()
    .map((d) => [d, q.added[d]] as [string, PrayerName[]]);
}

/** "গতকালের" or "৩ ডিসেম্বর তারিখের": a past day as the home names it ("গতকাল" is the calendar's, as on the card). */
function dayWords(day: string, today: string): string {
  return day === prevDay(today) ? "গতকালের" : `${dateBn(day, today)} তারিখের`;
}

/**
 * The home's line once the day just over added prayers: "গতকালের যোহর ও আসর যোগ হয়েছে" (all five: "৫ ওয়াক্ত");
 * null when it added none, or they were taken back. `current`: the prayer day it is now; `today`: the date.
 */
export function qadaAddedLine(q: QadaState, current: string, today: string): string | null {
  const day = prevDay(current);
  const list = own(q.added, day) ? q.added[day] : [];
  if (!list.length) return null;
  const what = list.length === PRAYERS.length ? `${bn(list.length)} ওয়াক্ত` : andList(list.map((p) => PRAYER_BN[p]));
  return `${dayWords(day, today)} ${what} যোগ হয়েছে`;
}

/**
 * Whether the home's section for yesterday's prayers, before Fajr, says the unticked ones will be added after
 * it: while the count runs and a place is set, on a day not paused, with a prayer begun after `since` unticked.
 */
export function qadaHeadsUp(s: QadaInput, day: string, now: Date): boolean {
  const place = s.settings.place;
  if (!s.qada || !place) return false;
  const q = qadaOf(s.qada, now.getTime());
  if (!autoRuns(q)) return false;
  const since = q.since!;
  return countableOn(s, day, since, ymdKey(ymdIn(new Date(since), place.tz)), ymdKey(ymdIn(now, place.tz))).length > 0;
}

/** A tick given to a prayer of `day` that was added by itself takes it back (qadaTakenBack); null: nothing to take back. */
export function qadaAfterTick(qada: Qada | undefined, day: string, prayer: PrayerName, now: number = Date.now()): QadaState | null {
  if (!qada) return null;
  const q = qadaOf(qada, now);
  const next = qadaTakenBack(q, day, prayer);
  return next === q ? null : next;
}

/** Days between two prayer days, for the tests and the store's checks. */
export const daysBetween = (a: string, b: string) => dayIndex(parseYmd(b)) - dayIndex(parseYmd(a));
