/**
 * The automatic qada count, at the owner's request: the numbers the person typed stay as they are, and from
 * the moment the counter, or its switch "টিক না দেওয়া নামাজ নিজে থেকে যোগ হবে", is turned on (`since`), a
 * prayer left unticked is added to what is left of it once its prayer day is over: at the next Fajr, when the
 * home's prayer card moves on to the new day (prayer.ts prayerDayOf; until then yesterday's prayers can still
 * be ticked). Never a prayer whose time began before `since`, nothing on a day with a reminder pause in it
 * (either scope, however short; no reason is asked, named or implied: store.ts pausedDaysAfter), never above
 * QADA_MAX, and the pace (Qada.log) is not touched. A day the app was never opened on (AppState.openedDays) is
 * not added by itself, since there was no chance to tick: such days, however many, make one question, and
 * either answer settles them for good (while the page is open it can be taken back). Each prayer day is
 * settled once (Qada.settled): running it again, on two tabs, or after a restore adds nothing twice. The
 * clock is trusted only forward: while it reads earlier than `since`, or up to CLOCK_HOLD_DAYS prayer days
 * before the last day settled, the count waits (neither is ever moved back); a reading further back is taken
 * as a clock that was ahead and is right now, so the days not over yet are let go (qadaOnFront). What was
 * added (the last QADA_ADDED_DAYS days) can be reviewed and any one taken back, and a tick given to it later
 * takes it back too. The app decides nothing about what anyone owes: it counts the unticked prayers as the
 * person chose, and the person can always correct it. Pure: the store saves (store.ts qadaFront…).
 */
import type { PrayerName } from "@/content/deeds";
import type { AppState, Qada, QadaRun, QadaState } from "./store";
import { PRAYERS, PRAYER_BN, dateKey, type Settings } from "./settings";
import { dayTimes, prayerDayOf, timeSettings } from "./prayer";
import { dayMonthBn, pausedOn } from "./pause";
import { QADA_ADDED_DAYS, QADA_MAX, SINCE_MIN, qadaOf } from "./qada";
import { addDays, dayIndex, parseYmd, ymdIn, ymdKey } from "./time";
import { bn } from "./bn";

/** How many prayer days the record of the days the app was in front keeps (AppState.openedDays). */
export const OPENED_DAYS = 40;
/**
 * A clock reading up to this many prayer days before the last day settled (set back by mistake, or put right
 * after running a few days ahead: the two can't be told apart) is waited out; one further back is taken as a
 * clock that was ahead and is right now (qadaOnFront).
 */
export const CLOCK_HOLD_DAYS = 7;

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

/**
 * Whether the count goes at `now`: it runs, and the clock doesn't read earlier than the moment it began (one
 * set back or reset to a default date, or one that was ahead when the count began). Until it does, the count
 * waits: nothing is noted, settled or said to come, and its moment is never moved back.
 */
export function qadaRunsAt(q: QadaState, now: Date): boolean {
  return autoRuns(q) && now.getTime() >= q.since!;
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

/** One more of each of `list` (never above QADA_MAX), noted under `day` for the review list; the ones added. */
function addTo(left: Qada["left"], added: Record<string, PrayerName[]>, day: string, list: PrayerName[]): PrayerName[] {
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
  return done;
}

/** `left` with one less of `prayer` (never below none). */
function less(left: Qada["left"], prayer: PrayerName): Qada["left"] {
  const out = { ...left };
  const n = Math.max(0, (out[prayer] ?? 0) - 1);
  if (n) out[prayer] = n;
  else delete out[prayer];
  return out;
}

/** `day` and its prayers added to the pending runs: onto the last run when it is the day after, with the same prayers. */
function pendingAdd(runs: QadaRun[], day: string, list: PrayerName[]) {
  const all = list.length === PRAYERS.length;
  const last = runs[runs.length - 1];
  const same = last && (all ? !last.prayers : Boolean(last.prayers) && last.prayers!.join() === list.join());
  if (last && same && nextDay(last.until) === day) runs[runs.length - 1] = { ...last, until: day };
  else runs.push(all ? { from: day, until: day } : { from: day, until: day, prayers: list });
}

/** The first day the review list keeps, to `current` (the prayer day it is now): the last QADA_ADDED_DAYS. */
const firstKept = (current: string) => ymdKey(addDays(parseYmd(current), -QADA_ADDED_DAYS));

/** The review list without the days before the last QADA_ADDED_DAYS prayer days to `current`. */
function recent(added: Record<string, PrayerName[]>, current: string): Record<string, PrayerName[]> {
  const from = firstKept(current);
  const out: Record<string, PrayerName[]> = {};
  for (const d of Object.keys(added).sort()) if (d >= from) out[d] = added[d];
  return out;
}

/** The pending runs with no day after `last`. */
function runsTo(runs: QadaRun[], last: string): QadaRun[] {
  return runs.flatMap((r) => (r.from > last ? [] : [r.until > last ? { ...r, until: last } : r]));
}

/**
 * The counter with every prayer day over since the last one settled now settled, each exactly once: a day
 * the app was opened on adds its countable prayers (countableOn), a day it wasn't goes to the question
 * (`pending`), and `settled` moves to the last day over (the day before the prayer day of `now`). A day still
 * on the review list was settled before (a clock that was ahead, put right since): never again. Only while
 * the count goes (qadaRunsAt) and a place is set (no prayer times without one). null: nothing changes.
 */
export function settleQada(s: QadaInput, now: Date): QadaState | null {
  const place = s.settings.place;
  if (!s.qada || !place) return null;
  const q = qadaOf(s.qada, now.getTime());
  if (!qadaRunsAt(q, now)) return null;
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
    if (own(added, d)) continue;
    const list = countableOn(s, d, since, sinceDay, today);
    if (!list.length) continue;
    if (opened.has(d)) addTo(left, added, d, list);
    else pendingAdd(pending, d, list);
  }
  return { ...q, left, added: recent(added, current), pending, settled: last };
}

/**
 * The app is in front at `now`: its prayer day noted as one the app was opened on, and the days over settled
 * (settleQada); a moment the count began that qadaOf had to fill in is kept from here on. Without a place
 * there are no prayer times: the count waits, and once a place is set begins again from then (nothing from
 * before is added, nor asked about as unopened). While the clock reads earlier than that moment, nothing.
 * The prayer day more than a day before the last one settled (further than a change of place moves it): up
 * to CLOCK_HOLD_DAYS before it, nothing is noted or settled until the clock reads past it again, and only a
 * question about days not over by this reading is let go; further back, the clock was ahead and is right
 * now, so the days after the one just over are not over yet: they are let go, neither waiting for the
 * question nor noted as opened, and settled when they are over (what was added stays on the review list, and
 * no day on it is settled twice). null: nothing changes.
 */
export function qadaOnFront(s: QadaInput, now: Date): Pick<AppState, "qada" | "openedDays"> | null {
  if (!s.qada) return null;
  const q = qadaOf(s.qada, now.getTime());
  if (!qadaRunsAt(q, now)) return null;
  if (!s.settings.place) return typeof s.qada.since === "number" ? { qada: { ...q, since: null }, openedDays: s.openedDays } : null;
  const current = ymdKey(prayerDayOf(s.settings, now));
  const behind = q.settled !== null && q.settled > nextDay(current) ? dayIndex(parseYmd(q.settled)) - dayIndex(parseYmd(current)) : 0;
  if (behind && behind <= CLOCK_HOLD_DAYS) {
    const pending = runsTo(q.pending, prevDay(current));
    if (pending.length === q.pending.length && pending.every((r, i) => r === q.pending[i]) && q.since === s.qada.since) return null;
    return { qada: { ...q, pending }, openedDays: s.openedDays };
  }
  const ahead = behind > 0;
  const base: QadaState = ahead ? { ...q, settled: prevDay(current), pending: runsTo(q.pending, prevDay(current)) } : q;
  const openedDays = openedWith(ahead ? openedOf(s.openedDays).filter((d) => d <= current) : s.openedDays, current);
  const settled = settleQada({ ...s, qada: base, openedDays }, now);
  if (!settled && !ahead && q.since === s.qada.since && openedDays === s.openedDays) return null;
  return { qada: settled ?? base, openedDays };
}

/**
 * The counter (`on`) or its automatic count (`auto`) turned on or off at `now`. The switch is on unless the
 * person turned it off (the owner's choice), and stays as they left it when the counter is turned off and on
 * again. Once both are on, from not, the count begins at `now`: nothing before it is ever added or asked
 * about, and the prayer day of `now` is noted as opened (with a clock before any moment the count could begin
 * at, one reset to a default date, it begins once the clock is right: qadaOnFront). Turning either off only
 * stops it: what was added stays, and "আগের মতো করুন" (undo.ts) puts the switches back with the count's moment
 * as it was.
 */
export function qadaSwitched(s: QadaInput, patch: { on?: boolean; auto?: boolean }, now: Date): Pick<AppState, "qada" | "openedDays"> {
  const q = qadaOf(s.qada, now.getTime());
  const on = patch.on ?? q.on;
  const auto = patch.auto ?? q.auto;
  if (!on || !auto || (q.on && q.auto)) return { qada: { ...q, on, auto }, openedDays: s.openedDays };
  const since = now.getTime() >= SINCE_MIN ? now.getTime() : null;
  const day = since !== null && s.settings.place ? ymdKey(prayerDayOf(s.settings, now)) : null;
  return { qada: { ...q, on, auto, since, settled: null, pending: [] }, openedDays: day ? openedWith(s.openedDays, day) : s.openedDays };
}

/** What an answer to the question did, for "ফেরান" (qadaUnanswered) to take back exactly that while the page is open. */
export type QadaAnswer = {
  yes: boolean;
  /** the days asked about */
  runs: QadaRun[];
  /** what "যোগ করুন" added, by day */
  added: Record<string, PrayerName[]>;
  /** the days it noted as opened that weren't */
  opened: string[];
};

/**
 * The question answered at `now`. "যোগ করুন": each pending day's prayers not ticked by now, one more each (never
 * above QADA_MAX), noted for the review list as a day settled by itself is, and those days noted as opened, so
 * that a tick taken away from one of them later adds its prayer back as on any day the count added
 * (qadaAfterUntick); "যোগ করবেন না": nothing. Either way those days are settled for good. null: nothing waits.
 */
export function qadaAnswered(s: QadaInput, yes: boolean, now: Date): (Pick<AppState, "qada" | "openedDays"> & { answer: QadaAnswer }) | null {
  const q = qadaOf(s.qada, now.getTime());
  if (!q.pending.length) return null;
  const answer: QadaAnswer = { yes, runs: q.pending, added: {}, opened: [] };
  if (!yes) return { qada: { ...q, pending: [] }, openedDays: s.openedDays, answer };
  const left = { ...q.left };
  const added = { ...q.added };
  const days: string[] = [];
  for (const run of q.pending) {
    for (let d = run.from; d <= run.until; d = nextDay(d)) {
      const ticked = ticksOn(s.tracks, d);
      const done = addTo(left, added, d, (run.prayers ?? PRAYERS).filter((p) => !ticked.includes(p)));
      if (done.length) answer.added[d] = done;
      days.push(d);
    }
  }
  const was = openedOf(s.openedDays);
  const openedDays = openedOf([...was, ...days]);
  answer.opened = openedDays.filter((d) => !was.includes(d));
  const current = ymdKey(prayerDayOf(s.settings, now));
  return { qada: { ...q, left, added: recent(added, current), pending: [] }, openedDays, answer };
}

/**
 * "ফেরান" after an answer, while the page is open: what it added taken back (one less each, never below none,
 * and off the review list; one taken back or ticked since stays as it is), its days waiting for the question
 * again, and no longer noted as opened.
 */
export function qadaUnanswered(s: QadaInput, answer: QadaAnswer, now: Date): Pick<AppState, "qada" | "openedDays"> {
  let q = qadaOf(s.qada, now.getTime());
  // a day before the review list's: off the list already, so only its count
  const kept = firstKept(ymdKey(prayerDayOf(s.settings, now)));
  for (const [d, list] of Object.entries(answer.added)) {
    for (const p of list) q = d >= kept ? qadaTakenBack(q, d, p) : { ...q, left: less(q.left, p) };
  }
  const runs: QadaRun[] = [];
  for (const r of [...answer.runs, ...q.pending].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))) {
    if (!runs.length || r.from > runs[runs.length - 1].until) runs.push(r);
  }
  return { qada: { ...q, pending: runs }, openedDays: openedOf(s.openedDays).filter((d) => !answer.opened.includes(d)) };
}

/** One added by itself taken back ("বাদ দিন", or a tick given to it later): its count one less (never below none), and off the list. */
export function qadaTakenBack(q: QadaState, day: string, prayer: PrayerName): QadaState {
  const list = own(q.added, day) ? q.added[day] : [];
  if (!list.includes(prayer)) return q;
  const added = { ...q.added };
  const rest = list.filter((p) => p !== prayer);
  if (rest.length) added[day] = rest;
  else delete added[day];
  return { ...q, left: less(q.left, prayer), added };
}

/**
 * A take back undone ("ফেরান"): back on the list, and its count one more again if the take back made it one
 * less (`lowered`; a count already at none stayed so, and so it stays; never above QADA_MAX).
 */
export function qadaPutBack(q: QadaState, day: string, prayer: PrayerName, lowered = true): QadaState {
  const list = own(q.added, day) ? q.added[day] : [];
  const n = q.left[prayer] ?? 0;
  if (list.includes(prayer) || (lowered && n >= QADA_MAX)) return q;
  return {
    ...q,
    left: lowered ? { ...q.left, [prayer]: n + 1 } : q.left,
    added: { ...q.added, [day]: PRAYERS.filter((p) => p === prayer || list.includes(p)) },
  };
}

/**
 * The counter after a backup is restored at `now`, on this phone or a new one (backup.ts restoredState): the
 * file's, except that its automatic count, if it runs, begins again at `now`. The ticks it brings may lack
 * the ones given after it was made, so no day before the restore is counted from them, nor asked about (a
 * question waiting in the file goes with it), and no day already settled, here (`device`) or in the file,
 * is looked at again: the later of the two settled days is kept. A clock before any moment the count could
 * begin at: it begins once the clock is right (qadaOnFront).
 */
export function qadaRestored(device: Qada | undefined, restored: Qada, now: Date): QadaState {
  const q = qadaOf(restored, now.getTime());
  const here = device === undefined ? null : qadaOf(device, now.getTime()).settled;
  const settled = here !== null && (q.settled === null || here > q.settled) ? here : q.settled;
  const t = now.getTime();
  return { ...q, settled, pending: [], since: autoRuns(q) ? (t >= SINCE_MIN ? Math.max(q.since!, t) : null) : q.since };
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

/** "৩ ডিসেম্বর", with the year when it isn't this one ("৩ ডিসেম্বর ২০২৫"): a prayer day as the screens name it. */
export function qadaDayBn(day: string, today: string): string {
  return day.slice(0, 4) === today.slice(0, 4) ? dayMonthBn(day) : `${dayMonthBn(day)} ${bn(day.slice(0, 4))}`;
}

/** "৩–৫ ডিসেম্বর", "৩০ নভেম্বর–২ ডিসেম্বর", "৩ ডিসেম্বর". */
function spanBn([from, until]: [string, string], today: string): string {
  if (from === until) return qadaDayBn(from, today);
  if (from.slice(0, 7) === until.slice(0, 7)) return `${bn(Number(from.slice(8)))}–${qadaDayBn(until, today)}`;
  return `${qadaDayBn(from, today)}–${qadaDayBn(until, today)}`;
}

/** "ক ও খ", "ক, খ ও গ". */
function andList(parts: string[]): string {
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ও ${parts[parts.length - 1]}`;
}

/** "৩ ডিসেম্বরের", "৩ জানুয়ারির", "৩ মে-র", "৩ জুলাইয়ের", "৩ ডিসেম্বর ২০২৫-এর": a date's words, "of" it. */
function of(words: string): string {
  if (/[০-৯]$/.test(words)) return `${words}-এর`;
  if (/ই$/.test(words)) return `${words}য়ের`;
  if (/ে$/.test(words)) return `${words}-র`;
  if (/[িী]$/.test(words)) return `${words}র`;
  return `${words}ের`;
}

/** The question, when one waits: its words, and how many prayers "যোগ করুন" would add now (ticks given since are left out). */
export type QadaAsk = { text: string; count: number };

/**
 * "৩–৫ ডিসেম্বরের নামাজের সময়ে অ্যাপ খোলা হয়নি। সেই দিনগুলোর ১৫ ওয়াক্ত নামাজ কাযার হিসাবে যোগ করবেন?"; null
 * while the count doesn't run, nothing waits, or every prayer of those days has been ticked since. Says what
 * the app knows, never more: that it wasn't opened in those days' prayer times (a prayer day runs from its
 * Fajr to the next, so the app opened after midnight before Fajr was opened on the day before).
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
      ? of(andList(list.map((sp) => spanBn(sp, today))))
      : `${qadaDayBn(list[0][0], today)} থেকে ${qadaDayBn(list[list.length - 1][1], today)} পর্যন্ত ${bn(days)} দিনের`;
  return { text: `${when} নামাজের সময়ে অ্যাপ খোলা হয়নি। ${days === 1 ? "সেদিনের" : "সেই দিনগুলোর"} ${bn(count)} ওয়াক্ত নামাজ কাযার হিসাবে যোগ করবেন?`, count };
}

/** The line in the question's place once it is answered, while "ফেরান" can still take the answer back. */
export function qadaAnsweredLine(a: QadaAnswer): string {
  const n = Object.values(a.added).reduce((t, l) => t + l.length, 0);
  if (a.yes && n) return `${bn(n)} ওয়াক্ত নামাজ কাযার হিসাবে যোগ হয়েছে।`;
  const one = a.runs.length === 1 && a.runs[0].from === a.runs[0].until;
  return `${one ? "সেদিনের" : "সেই দিনগুলোর"} নামাজ যোগ করা হয়নি।`;
}

/**
 * The line under the switch: from when the count adds (the date its moment falls on where the user lives),
 * and that a paused day adds nothing; or, while it is off or there is no place yet, what it would do.
 */
export function qadaAutoHelp(q: QadaState, place: Settings["place"], today: string): string {
  const what = "যে ওয়াক্তে টিক নেই, পরদিন ফজরের পর সেটি এখানে যোগ";
  if (!q.auto) return `চালু করলে তখন থেকে, ${what} হবে।`;
  if (!place) return `এলাকা দেওয়া হলে তখন থেকে, ${what} হবে।`;
  // a clock before any moment the count could begin at (qadaOf): it begins once the date is right
  if (q.since === null) return `তারিখ ঠিক হলে তখন থেকে, ${what} হবে।`;
  const from = ymdKey(ymdIn(new Date(q.since), place.tz));
  return `${qadaDayBn(from, today)} থেকে, ${what} হয়। যেদিন রিমাইন্ডার বিরতি ছিল, সেদিনের নামাজ যোগ হয় না।`;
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
  return day === prevDay(today) ? "গতকালের" : `${qadaDayBn(day, today)} তারিখের`;
}

/**
 * The home's line once the day just over added prayers: "গতকালের যোহর ও আসর কাযার হিসাবে যোগ হয়েছে" (all five:
 * "৫ ওয়াক্ত"; what they were added to said, as the question and the line before Fajr say it);
 * null when it added none, or they were taken back. `current`: the prayer day it is now; `today`: the date.
 */
export function qadaAddedLine(q: QadaState, current: string, today: string): string | null {
  const day = prevDay(current);
  const list = own(q.added, day) ? q.added[day] : [];
  if (!list.length) return null;
  const what = list.length === PRAYERS.length ? `${bn(list.length)} ওয়াক্ত` : andList(list.map((p) => PRAYER_BN[p]));
  return `${dayWords(day, today)} ${what} কাযার হিসাবে যোগ হয়েছে`;
}

/**
 * Whether the home's section for yesterday's prayers, before Fajr, says the unticked ones will be added after
 * it: while the count runs and a place is set, on a day not paused and not settled already (a clock set back),
 * with a prayer begun after `since` unticked.
 */
export function qadaHeadsUp(s: QadaInput, day: string, now: Date): boolean {
  const place = s.settings.place;
  if (!s.qada || !place) return false;
  const q = qadaOf(s.qada, now.getTime());
  if (!qadaRunsAt(q, now) || (q.settled !== null && day <= q.settled)) return false;
  const since = q.since!;
  return countableOn(s, day, since, ymdKey(ymdIn(new Date(since), place.tz)), ymdKey(ymdIn(now, place.tz))).length > 0;
}

/**
 * A tick taken away (the week strip) from a prayer of a day already settled, `s` being the state without it:
 * that prayer is unticked now, so it is added as the settle would have added it (the app opened that day, or
 * its question answered "যোগ করুন"; not paused; begun at or after `since`), while the day is still on the
 * review list's days and the prayer not on it already. null: nothing to add.
 */
export function qadaAfterUntick(s: QadaInput, day: string, prayer: PrayerName, now: Date): QadaState | null {
  const place = s.settings.place;
  if (!s.qada || !place) return null;
  const q = qadaOf(s.qada, now.getTime());
  if (!qadaRunsAt(q, now) || q.settled === null || day > q.settled) return null;
  const current = ymdKey(prayerDayOf(s.settings, now));
  if (day < firstKept(current) || !openedOf(s.openedDays).includes(day)) return null;
  if ((own(q.added, day) ? q.added[day] : []).includes(prayer)) return null;
  const since = q.since!;
  const countable = countableOn(s, day, since, ymdKey(ymdIn(new Date(since), place.tz)), ymdKey(ymdIn(now, place.tz)));
  if (!countable.includes(prayer)) return null;
  const left = { ...q.left };
  const added = { ...q.added };
  addTo(left, added, day, [prayer]);
  return left[prayer] === q.left[prayer] ? null : { ...q, left, added };
}

/** A tick given to a prayer of `day` that was added by itself takes it back (qadaTakenBack); null: nothing to take back. */
export function qadaAfterTick(qada: Qada | undefined, day: string, prayer: PrayerName, now: number = Date.now()): QadaState | null {
  if (!qada) return null;
  const q = qadaOf(qada, now);
  const next = qadaTakenBack(q, day, prayer);
  return next === q ? null : next;
}
