import { test } from "node:test";
import assert from "node:assert/strict";
import type { PrayerName } from "@/content/deeds";
import { DEFAULT_SETTINGS, PRAYERS, type Pause, type Place } from "@/lib/settings";
import type { AppState, PausedDays, Qada, QadaState } from "@/lib/store";
import { dayTimes, timeSettings } from "@/lib/prayer";
import { parseYmd } from "@/lib/time";
import { QADA_MAX, SINCE_MIN, qadaOf } from "@/lib/qada";
import {
  OPENED_DAYS,
  openedOf,
  openedWith,
  qadaAddedDays,
  qadaAddedLine,
  qadaAfterTick,
  qadaAfterUntick,
  qadaAnswered,
  qadaAnsweredLine,
  qadaAsk,
  qadaAutoHelp,
  qadaHeadsUp,
  qadaOnFront,
  qadaPutBack,
  qadaRestored,
  qadaSwitched,
  qadaTakenBack,
  qadaUnanswered,
  settleQada,
  type QadaInput,
} from "@/lib/qada-auto";
import { pausedDaysAfter } from "@/lib/store";
import { restorePatch, settingsChange } from "@/lib/undo";
import { makeBackup, readBackup, restoredState } from "@/lib/backup";

// store.ts (pausedDaysAfter, filled, migrate) comes in: a map stands in for localStorage
const saved = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, String(v)),
    removeItem: (k: string) => void saved.delete(k),
  },
});

const dhaka: Place = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const london: Place = { lat: 51.5072, lng: -0.1276, label: "London", tz: "Europe/London" };
const MIN = 60_000;
/** The count began well before the days the tests look at (Dhaka: 20 November, 06:00). */
const SINCE = Date.parse("2026-11-20T00:00:00Z");
/** The day most tests look at: Wednesday 2 December 2026. */
const D = "2026-12-02";

type Opts = {
  place?: Place | null;
  tracks?: AppState["tracks"];
  pauses?: PausedDays[];
  pause?: Pause | null;
  qada?: Partial<Qada> | null;
  opened?: string[];
};

/** A state with the counter and its automatic count on since SINCE, everything up to 1 December settled. */
function st(o: Opts = {}): QadaInput {
  const place = o.place === undefined ? dhaka : o.place;
  return {
    settings: { ...DEFAULT_SETTINGS, deeds: ["salah"], place, pause: o.pause ?? null },
    tracks: o.tracks ?? {},
    pauses: o.pauses ?? [],
    qada:
      o.qada === null
        ? undefined
        : { on: true, left: {}, log: {}, estimate: false, auto: true, since: SINCE, settled: "2026-12-01", added: {}, pending: [], ...o.qada },
    openedDays: o.opened ?? [D],
  };
}

/** The prayer times of `day` where the state's place is, as the home shows them. */
const times = (s: QadaInput, day: string) => dayTimes(timeSettings(s.settings, s.settings.place!), parseYmd(day));
/** A minute after (or, `-1`, before) the Fajr of `day`. */
const fajr = (s: QadaInput, day: string, side: 1 | -1 = 1) => new Date(times(s, day).fajr.getTime() + side * MIN);

/** The state with what a front or settle changed. */
const apply = (s: QadaInput, change: Partial<Pick<AppState, "qada" | "openedDays">> | QadaState | null): QadaInput =>
  change === null ? s : "left" in change ? { ...s, qada: change as QadaState } : { ...s, ...change };

test("a day's unticked prayers are added once its window closes at the next Fajr, and not a minute before", () => {
  const s = st({ tracks: { [D]: ["fajr", "maghrib"] }, qada: { left: { fajr: 10 } } });
  // before Fajr yesterday's prayers can still be ticked: nothing yet
  assert.equal(settleQada(s, fajr(s, "2026-12-03", -1)), null);
  const q = settleQada(s, fajr(s, "2026-12-03"));
  assert.ok(q);
  assert.deepEqual(q.left, { fajr: 10, dhuhr: 1, asr: 1, isha: 1 }, "the typed number stays as it is");
  assert.deepEqual(q.added, { [D]: ["dhuhr", "asr", "isha"] });
  assert.equal(q.settled, D);
  assert.deepEqual(q.pending, []);
  assert.deepEqual(q.log, {}, "the pace is not touched");
});

test("ticked, unticked and mixed days", () => {
  const all = st({ tracks: { [D]: [...PRAYERS] } });
  const q1 = settleQada(all, fajr(all, "2026-12-03"));
  assert.deepEqual(q1?.left, {}, "all ticked: nothing added");
  assert.deepEqual(q1?.added, {});
  assert.equal(q1?.settled, D, "the day is settled all the same");
  const none = st();
  assert.deepEqual(settleQada(none, fajr(none, "2026-12-03"))?.left, { fajr: 1, dhuhr: 1, asr: 1, maghrib: 1, isha: 1 });
  const mixed = st({ tracks: { [D]: ["dhuhr"] } });
  assert.deepEqual(settleQada(mixed, fajr(mixed, "2026-12-03"))?.added, { [D]: ["fajr", "asr", "maghrib", "isha"] });
});

test("idempotent: settling again, from the result or from the same state on another tab, adds nothing twice", () => {
  const s0 = st({ tracks: { [D]: ["fajr"] } });
  const now = fajr(s0, "2026-12-03");
  const front = qadaOnFront(s0, now);
  assert.ok(front);
  const s1 = apply(s0, front);
  assert.deepEqual(s1.qada?.left, { dhuhr: 1, asr: 1, maghrib: 1, isha: 1 });
  assert.deepEqual(s1.openedDays, [D, "2026-12-03"], "today's prayer day noted as opened");
  // again, at once and later the same day
  assert.equal(qadaOnFront(s1, now), null);
  assert.equal(qadaOnFront(s1, new Date(now.getTime() + 9 * 3600_000)), null);
  assert.equal(settleQada(s1, now), null);
  // a second tab with the state from before: the same numbers, not one more
  assert.deepEqual(qadaOnFront(s0, now), front);
});

test("a prayer whose time began before the count did is never added: since in the middle of a day", () => {
  const base = st();
  const t = times(base, D);
  const s = st({ qada: { since: t.dhuhr.getTime() + MIN, settled: null } });
  const q = settleQada(s, fajr(s, "2026-12-03"));
  assert.deepEqual(q?.added, { [D]: ["asr", "maghrib", "isha"] }, "Fajr and Dhuhr had begun");
  // and nothing from the days before, though none of them was ticked
  const days = Object.keys(q?.added ?? {});
  assert.deepEqual(days, [D]);
  // since just at Asr's beginning: Asr counts
  const at = st({ qada: { since: t.asr.getTime(), settled: null } });
  assert.deepEqual(settleQada(at, fajr(at, "2026-12-03"))?.added, { [D]: ["asr", "maghrib", "isha"] });
});

test("a paused day adds nothing, whichever reminders were paused", () => {
  for (const scope of ["salah", "all"] as const) {
    const pause = { until: D, scope };
    // as the store notes it (pausedDaysAfter), from the day it was set
    const s = st({ pauses: pausedDaysAfter([], pause, "2026-12-01"), pause, qada: { settled: "2026-11-30" }, opened: ["2026-12-01", D] });
    const q = settleQada(s, fajr(s, "2026-12-03"));
    assert.deepEqual(q?.added, {}, scope);
    assert.deepEqual(q?.pending, [], `${scope}: nor asked about`);
    assert.equal(q?.settled, D);
    // and the home says nothing before Fajr either
    assert.equal(qadaHeadsUp(s, D, fajr(s, "2026-12-03", -1)), false, scope);
  }
  // a pause going on today (not yet noted as days) counts for today
  const today = st({ pause: { until: "2026-12-03", scope: "salah" } });
  assert.equal(qadaHeadsUp(today, "2026-12-03", new Date(times(today, "2026-12-03").isha.getTime() + MIN)), false);
});

test("a day the app wasn't opened on adds nothing by itself: one question, then either answer settles it for good", () => {
  const s = st({ tracks: { [D]: ["fajr"] }, opened: [], qada: { left: { asr: 3 } } });
  const now = fajr(s, "2026-12-03");
  const q = settleQada(s, now);
  assert.ok(q);
  assert.deepEqual(q.left, { asr: 3 }, "nothing added");
  assert.deepEqual(q.pending, [{ from: D, until: D, prayers: ["dhuhr", "asr", "maghrib", "isha"] }]);
  assert.equal(q.settled, D);
  const ask = qadaAsk(q, s.tracks, "2026-12-03");
  assert.deepEqual(ask, { text: "২ ডিসেম্বরের নামাজের সময়ে অ্যাপ খোলা হয়নি। সেদিনের ৪ ওয়াক্ত নামাজ কাযার হিসাবে যোগ করবেন?", count: 4 });
  // "যোগ করুন": the prayers not ticked by now (Maghrib ticked meanwhile, from a reminder)
  const tracks = { [D]: ["fajr", "maghrib"] as PrayerName[] };
  const asked: QadaInput = { ...s, qada: q, tracks };
  const yes = qadaAnswered(asked, true, now);
  assert.ok(yes);
  assert.deepEqual(yes.qada?.left, { dhuhr: 1, asr: 4, isha: 1 });
  assert.deepEqual(yes.qada?.added, { [D]: ["dhuhr", "asr", "isha"] }, "on the review list, to take back");
  assert.deepEqual(yes.qada?.pending, []);
  assert.deepEqual(yes.openedDays, [D], "its day now as one the app was opened on");
  assert.deepEqual(yes.answer, { yes: true, runs: q.pending, added: { [D]: ["dhuhr", "asr", "isha"] }, opened: [D] });
  assert.equal(qadaAsk(yes.qada as QadaState, tracks, "2026-12-03"), null);
  assert.equal(qadaAnsweredLine(yes.answer), "৩ ওয়াক্ত নামাজ কাযার হিসাবে যোগ হয়েছে।");
  // "যোগ করবেন না": nothing, for good
  const no = qadaAnswered(asked, false, now);
  assert.ok(no);
  assert.deepEqual(no.qada?.left, { asr: 3 });
  assert.deepEqual(no.qada?.pending, []);
  assert.deepEqual(no.openedDays, []);
  assert.equal(qadaAnsweredLine(no.answer), "সেদিনের নামাজ যোগ করা হয়নি।");
  for (const after of [yes, no]) assert.equal(settleQada({ ...asked, ...after }, new Date(now.getTime() + 3600_000)), null, "not asked again");
  assert.equal(qadaAnswered({ ...asked, ...yes }, true, now), null, "nothing waits: no answer");
  // every prayer of those days ticked since: nothing to ask
  assert.equal(qadaAsk(q, { [D]: [...PRAYERS] }, "2026-12-03"), null);
});

test("a long absence is one question, its days named as plainly as they can be", () => {
  const s = st({ qada: { settled: "2026-11-28" }, opened: ["2026-11-28"] });
  const q = settleQada(s, fajr(s, "2026-12-06"));
  assert.ok(q);
  assert.deepEqual(q.pending, [{ from: "2026-11-29", until: "2026-12-05" }]);
  assert.equal(qadaAsk(q, s.tracks, "2026-12-06")?.text, "২৯ নভেম্বর–৫ ডিসেম্বরের নামাজের সময়ে অ্যাপ খোলা হয়নি। সেই দিনগুলোর ৩৫ ওয়াক্ত নামাজ কাযার হিসাবে যোগ করবেন?");
  // a pause in the middle is left out, and the days around it named
  const pause = { until: "2026-12-02", scope: "all" as const };
  const p = st({ qada: { settled: "2026-11-28" }, opened: ["2026-11-28"], pauses: pausedDaysAfter([], pause, "2026-12-01") });
  const pq = settleQada(p, fajr(p, "2026-12-06"));
  assert.deepEqual(pq?.pending, [
    { from: "2026-11-29", until: "2026-11-30" },
    { from: "2026-12-03", until: "2026-12-05" },
  ]);
  assert.equal(qadaAsk(pq!, p.tracks, "2026-12-06")?.text, "২৯–৩০ নভেম্বর ও ৩–৫ ডিসেম্বরের নামাজের সময়ে অ্যাপ খোলা হয়নি। সেই দিনগুলোর ২৫ ওয়াক্ত নামাজ কাযার হিসাবে যোগ করবেন?");
  // many pieces: from the first to the last, and how many days
  const runs = [1, 3, 5, 7].map((d) => ({ from: `2026-11-0${d}`, until: `2026-11-0${d}` }));
  const many = qadaOf({ ...st().qada, pending: runs });
  assert.equal(qadaAsk(many, {}, "2026-12-06")?.text, "১ নভেম্বর থেকে ৭ নভেম্বর পর্যন্ত ৪ দিনের নামাজের সময়ে অ্যাপ খোলা হয়নি। সেই দিনগুলোর ২০ ওয়াক্ত নামাজ কাযার হিসাবে যোগ করবেন?");
  // the next morning, after a long absence of the app, the days it was opened on are added and the rest asked about
  const mixed = st({ qada: { settled: "2026-11-30" }, opened: ["2026-12-01", "2026-12-03"] });
  const mq = settleQada(mixed, fajr(mixed, "2026-12-04"));
  assert.deepEqual(Object.keys(mq?.added ?? {}), ["2026-12-01", "2026-12-03"]);
  assert.deepEqual(mq?.pending, [{ from: D, until: D }]);
});

test("taking one back: one less (never below none), off the list, no tick given; and putting it back", () => {
  const s = st({ tracks: { [D]: ["fajr", "maghrib", "isha"] }, qada: { left: { asr: 4 } } });
  const q = settleQada(s, fajr(s, "2026-12-03"))!;
  assert.deepEqual(q.left, { dhuhr: 1, asr: 5 });
  const back = qadaTakenBack(q, D, "asr");
  assert.deepEqual(back.left, { dhuhr: 1, asr: 4 });
  assert.deepEqual(back.added, { [D]: ["dhuhr"] });
  const both = qadaTakenBack(back, D, "dhuhr");
  assert.deepEqual(both.left, { asr: 4 });
  assert.deepEqual(both.added, {}, "a day with nothing left on the list goes");
  assert.equal(qadaTakenBack(both, D, "dhuhr"), both, "only what was added can be taken back");
  // made up to none by "+১ আদায় করেছি" in between: stays at none
  assert.deepEqual(qadaTakenBack({ ...q, left: { asr: 5 } }, D, "dhuhr").left, { asr: 5 });
  // "ফেরান"
  const again = qadaPutBack(back, D, "asr");
  assert.deepEqual(again.left, q.left);
  assert.deepEqual(again.added, q.added);
  assert.equal(qadaPutBack(again, D, "asr"), again, "not twice");
  // a tick given later (a reminder's "আদায় করেছি") takes it back too; one never added, nothing
  assert.deepEqual(qadaAfterTick(q, D, "asr", SINCE), qadaOf(back, SINCE));
  assert.equal(qadaAfterTick(q, D, "fajr", SINCE), null);
  assert.equal(qadaAfterTick(undefined, D, "asr"), null);
});

test("a tick taken away later from a settled day adds that prayer as the settle would have, and only so", () => {
  const s = st({ tracks: { [D]: ["fajr", "maghrib", "isha"] } });
  const now = fajr(s, "2026-12-03");
  const q = settleQada(s, now)!;
  const after = { ...s, qada: q, tracks: { [D]: ["fajr", "isha"] as PrayerName[] } };
  const un = qadaAfterUntick(after, D, "maghrib", now);
  assert.deepEqual(un?.left, { dhuhr: 1, asr: 1, maghrib: 1 });
  assert.deepEqual(un?.added, { [D]: ["dhuhr", "asr", "maghrib"] });
  // and its tick given again takes it back
  assert.deepEqual(qadaAfterTick(un!, D, "maghrib", now.getTime())?.left, q.left);
  // not: a day not yet settled (its own settle will look), a paused day, one the app wasn't opened on, one begun before the count
  assert.equal(qadaAfterUntick({ ...after, qada: { ...q, settled: "2026-12-01" } }, D, "maghrib", now), null);
  assert.equal(qadaAfterUntick({ ...after, pauses: [{ from: D, until: D }] }, D, "maghrib", now), null);
  assert.equal(qadaAfterUntick({ ...after, openedDays: [] }, D, "maghrib", now), null, "answered or asked as a day not opened");
  assert.equal(qadaAfterUntick({ ...after, qada: { ...q, since: times(s, D).isha.getTime() } }, D, "maghrib", now), null);
  assert.equal(qadaAfterUntick({ ...after, qada: { ...q, auto: false } }, D, "maghrib", now), null);
  // nor one already on the list
  assert.equal(qadaAfterUntick({ ...after, tracks: { [D]: ["fajr", "maghrib", "isha"] } }, D, "asr", now), null);
});

test("never above QADA_MAX", () => {
  const s = st({ qada: { left: { asr: QADA_MAX } } });
  const q = settleQada(s, fajr(s, "2026-12-03"));
  assert.equal(q?.left.asr, QADA_MAX);
  assert.deepEqual(q?.added, { [D]: ["fajr", "dhuhr", "maghrib", "isha"] }, "what wasn't added isn't on the list");
  const ans = qadaAnswered({ ...s, qada: qadaOf({ ...s.qada, pending: [{ from: D, until: D }] }) }, true, fajr(s, "2026-12-03"));
  assert.equal(ans?.qada?.left.asr, QADA_MAX);
  assert.deepEqual(ans?.answer.added, { [D]: ["fajr", "dhuhr", "maghrib", "isha"] }, "what wasn't added isn't on what ফেরান takes back");
  assert.equal(qadaPutBack(qadaOf({ ...s.qada }), D, "asr").left.asr, QADA_MAX);
});

test("the counter or its switch off: nothing is added, noted or asked; without a place, nothing either", () => {
  for (const qada of [{ on: false }, { auto: false }]) {
    const s = st({ qada, opened: [] });
    const now = fajr(s, "2026-12-05");
    assert.equal(settleQada(s, now), null);
    assert.equal(qadaOnFront(s, now), null, "no day noted");
    assert.equal(qadaHeadsUp(s, D, fajr(s, "2026-12-03", -1)), false);
    assert.equal(qadaAsk(qadaOf({ ...s.qada, pending: [{ from: D, until: D }] }), {}, "2026-12-05"), null);
  }
  assert.equal(settleQada(st({ qada: null }), new Date()), null);
  // no place: no prayer times; the count waits, then begins again once one is set
  const none = st({ place: null });
  const t = Date.parse("2026-12-05T06:00:00Z");
  const waits = qadaOnFront(none, new Date(t));
  assert.equal(waits?.qada?.since, null);
  assert.equal(qadaOnFront(apply(none, waits), new Date(t + MIN)), null, "written once");
  const placed = { ...apply(none, waits), settings: { ...none.settings, place: dhaka } };
  const later = new Date(t + 2 * MIN);
  const begun = qadaOnFront(placed, later);
  assert.equal(begun?.qada?.since, later.getTime(), "from the moment there is a place");
  assert.deepEqual(begun?.qada?.pending, [], "the days without one are not asked about");
  assert.deepEqual(begun?.qada?.left, {});
});

test("the prayer day across the change of the clocks in March: London and Dhaka, no day skipped or counted twice", () => {
  for (const place of [london, dhaka]) {
    const s = st({ place, qada: { since: Date.parse("2027-03-20T12:00:00Z"), settled: "2027-03-26" }, opened: ["2027-03-27", "2027-03-28", "2027-03-29"] });
    // the Sunday the clocks go forward in London: until its Fajr, Saturday is still the prayer day
    assert.equal(settleQada(s, fajr(s, "2027-03-28", -1)), null, place.tz);
    const sat = settleQada(s, fajr(s, "2027-03-28"));
    assert.equal(sat?.settled, "2027-03-27", place.tz);
    assert.deepEqual(sat?.added, { "2027-03-27": PRAYERS }, place.tz);
    const s1 = { ...s, qada: sat! };
    assert.equal(settleQada(s1, fajr(s, "2027-03-29", -1)), null, `${place.tz}: Sunday not over before Monday's Fajr`);
    const sun = settleQada(s1, fajr(s, "2027-03-29"));
    assert.equal(sun?.settled, "2027-03-28", place.tz);
    const s2 = { ...s, qada: sun! };
    const mon = settleQada(s2, fajr(s, "2027-03-30"));
    assert.deepEqual(Object.keys(mon?.added ?? {}), ["2027-03-27", "2027-03-28", "2027-03-29"], place.tz);
    assert.deepEqual(mon?.left, { fajr: 3, dhuhr: 3, asr: 3, maghrib: 3, isha: 3 }, place.tz);
    // all at once, the same
    assert.deepEqual(settleQada(s, fajr(s, "2027-03-30"))?.left, mon?.left, place.tz);
    // the count begun in the middle of that Sunday
    const mid = st({ place, qada: { since: times(s, "2027-03-28").dhuhr.getTime() + MIN, settled: null }, opened: ["2027-03-28"] });
    assert.deepEqual(settleQada(mid, fajr(mid, "2027-03-29"))?.added, { "2027-03-28": ["asr", "maghrib", "isha"] }, place.tz);
  }
});

test("the home: a word before Fajr while some would be added, and the line once they are", () => {
  const s = st({ tracks: { [D]: ["fajr", "dhuhr", "maghrib"] } });
  const late = fajr(s, "2026-12-03", -1);
  assert.equal(qadaHeadsUp(s, D, late), true);
  assert.equal(qadaHeadsUp(st({ tracks: { [D]: [...PRAYERS] } }), D, late), false, "all ticked");
  assert.equal(qadaHeadsUp(st({ place: null }), D, late), false);
  // before the count began: nothing would be added
  assert.equal(qadaHeadsUp(st({ qada: { since: late.getTime() } }), D, late), false);
  const q = settleQada(s, fajr(s, "2026-12-03"))!;
  assert.equal(qadaAddedLine(q, "2026-12-03", "2026-12-03"), "গতকালের আসর ও এশা কাযার হিসাবে যোগ হয়েছে");
  assert.equal(qadaAddedLine(q, "2026-12-04", "2026-12-04"), null, "only the day just over");
  const five = settleQada(st(), fajr(s, "2026-12-03"))!;
  assert.equal(qadaAddedLine(five, "2026-12-03", "2026-12-03"), "গতকালের ৫ ওয়াক্ত কাযার হিসাবে যোগ হয়েছে");
  assert.equal(qadaAddedLine(qadaTakenBack(qadaTakenBack(q, D, "asr"), D, "isha"), "2026-12-03", "2026-12-03"), null, "all taken back");
  // the review list, newest first
  const more = qadaOf({ ...q, added: { "2026-11-30": ["fajr"], [D]: ["asr", "isha"], "2026-12-01": ["dhuhr", "maghrib"] } });
  assert.deepEqual(qadaAddedDays(more), [
    [D, ["asr", "isha"]],
    ["2026-12-01", ["dhuhr", "maghrib"]],
    ["2026-11-30", ["fajr"]],
  ]);
});

test("the switch's line says from when, and what a paused day does", () => {
  const q = qadaOf(st().qada);
  assert.equal(qadaAutoHelp(q, dhaka, "2026-12-03"), "২০ নভেম্বর থেকে, যে ওয়াক্তে টিক নেই, পরদিন ফজরের পর সেটি এখানে যোগ হয়। যেদিন রিমাইন্ডার বিরতি ছিল, সেদিনের নামাজ যোগ হয় না।");
  assert.equal(qadaAutoHelp({ ...q, auto: false }, dhaka, "2026-12-03"), "চালু করলে তখন থেকে, যে ওয়াক্তে টিক নেই, পরদিন ফজরের পর সেটি এখানে যোগ হবে।");
  assert.equal(qadaAutoHelp(q, null, "2026-12-03"), "এলাকা দেওয়া হলে তখন থেকে, যে ওয়াক্তে টিক নেই, পরদিন ফজরের পর সেটি এখানে যোগ হবে।");
  assert.match(qadaAutoHelp(q, dhaka, "2027-01-03"), /^২০ নভেম্বর ২০২৬ থেকে/, "another year: with the year");
});

test("turning it on begins the count then; off only stops it; the undo bar puts the switches back as they were", () => {
  // a counter never turned on: its switch on (on unless the person turns it off)
  const off = st({ qada: { on: false, auto: undefined, since: null, settled: null }, opened: [] });
  const now = new Date(Date.parse("2026-12-03T08:00:00Z"));
  assert.equal(qadaOf(off.qada).auto, true);
  const on = qadaSwitched(off, { on: true }, now);
  assert.equal(on.qada?.auto, true);
  assert.equal(on.qada?.since, now.getTime());
  assert.deepEqual(on.openedDays, ["2026-12-03"]);
  // the switch turned off, then the counter off and on again: the switch stays as the person left it
  const offAgain = qadaSwitched({ ...off, ...qadaSwitched({ ...off, ...on }, { auto: false }, now) }, { on: false }, now);
  const onAgain = qadaSwitched({ ...off, ...offAgain }, { on: true }, now);
  assert.equal(onAgain.qada?.auto, false, "not turned on by the counter");
  assert.equal(settleQada({ ...off, ...onAgain }, fajr(off, "2026-12-05")), null, "nothing counted");
  assert.equal(qadaAsk(qadaOf({ ...onAgain.qada, pending: [{ from: D, until: D }] }), {}, "2026-12-05"), null);
  const running = st({ tracks: { [D]: ["fajr"] }, opened: [D], qada: { pending: [{ from: "2026-11-25", until: "2026-11-25" }] } });
  const stopped = qadaSwitched(running, { auto: false }, now);
  assert.equal(stopped.qada?.since, SINCE, "the moment kept");
  assert.equal(settleQada({ ...running, ...stopped }, fajr(running, "2026-12-03")), null);
  assert.equal(qadaAsk(stopped.qada as QadaState, {}, "2026-12-03"), null, "no question while off");
  // on again: from now, nothing from before (nor the question)
  const again = qadaSwitched({ ...running, ...stopped }, { auto: true }, now);
  assert.equal(again.qada?.since, now.getTime());
  assert.deepEqual(again.qada?.pending, []);
  assert.deepEqual(again.openedDays, [D, "2026-12-03"]);
  const next = settleQada({ ...running, ...again }, fajr(running, "2026-12-04"));
  const day = times(running, "2026-12-03");
  assert.deepEqual(next?.added, { "2026-12-03": PRAYERS.filter((p) => day[p] >= now) }, "2 December began before");
  assert.deepEqual(next?.pending, []);
  // the counter off keeps the switch as it is
  assert.equal(qadaSwitched(running, { on: false }, now).qada?.auto, true);
  // "আগের মতো করুন" right after turning it off: the switch back on, its moment as it was
  const before = { ...(running as AppState), qada: qadaOf(running.qada) };
  const after = { ...before, ...stopped } as AppState;
  const undo = settingsChange(before, after);
  assert.ok(undo);
  assert.deepEqual(Object.keys(undo.before), ["qadaOn"]);
  const back = restorePatch(undo).app!(after);
  assert.equal(back.qada?.auto, true);
  assert.equal(back.qada?.since, SINCE);
});

test("the record of opened days: real dates, each once, the last OPENED_DAYS", () => {
  assert.deepEqual(openedOf(["2026-12-02", "x", 5, "2026-12-01", "2026-12-02", "2026-02-30"]), ["2026-12-01", "2026-12-02"]);
  const long = Array.from({ length: 60 }, (_, i) => `2026-10-${String((i % 31) + 1).padStart(2, "0")}`);
  assert.ok(openedOf(long).length <= OPENED_DAYS);
  const list = ["2026-12-01"];
  assert.equal(openedWith(list, "2026-12-01"), list, "the same list when the day is there");
  assert.deepEqual(openedWith(list, D), ["2026-12-01", D]);
  assert.deepEqual(openedWith(undefined, D), [D]);
});

test("an older state: the count begins at this version's first run, nothing from before it", () => {
  // as a state saved before the automatic count holds the counter (migrate step 2 reads it so)
  const t = fajr(st(), "2026-12-03").getTime() + 2 * 3600_000;
  const q = qadaOf({ on: true, left: { fajr: 3 }, log: {}, estimate: false }, t);
  assert.equal(q.auto, true);
  assert.equal(q.since, t);
  assert.equal(q.settled, null);
  // days before it, unticked, are never added; the day it began on, from then
  const s = { ...st({ opened: ["2026-12-01", D, "2026-12-03"] }), qada: q };
  const next = settleQada(s, fajr(s, "2026-12-04"));
  const day = times(s, "2026-12-03");
  const expect = PRAYERS.filter((p) => day[p].getTime() >= t);
  assert.deepEqual(next?.added, expect.length ? { "2026-12-03": expect } : {});
  assert.equal(next?.left.fajr, 3);
  // a counter that was off: its switch on, counting nothing until the counter is turned on
  const offq = qadaOf({ on: false, left: { fajr: 3 } }, t);
  assert.deepEqual([offq.auto, offq.since], [true, null]);
  // a moment kept is never moved, even one still to come (a clock that was ahead): the count waits for it
  assert.equal(qadaOf({ on: true, auto: true, since: t + 86_400_000 }, t).since, t + 86_400_000);
  // a moment before the version that brought the count is none (filled in as now); a clock reading before it fills in none
  assert.equal(qadaOf({ on: true, auto: true, since: Date.UTC(2025, 0, 1) }, t).since, t);
  assert.equal(SINCE_MIN, Date.UTC(2026, 10, 1));
  assert.equal(qadaOf({ on: true, auto: true }, Date.UTC(2020, 0, 1)).since, null);
});

test("a restored backup: the count begins again at the restore; no settled day is counted again, nor the file's days from before", () => {
  const restoreAt = new Date(Date.parse("2026-12-03T04:00:00Z")); // 10:00 in Dhaka
  // the backup: made on 26 November, settled to the 25th, no ticks since, a question waiting
  const file = st({
    qada: { settled: "2026-11-25", left: { fajr: 9, asr: 2 }, added: { "2026-11-25": ["asr"] }, pending: [{ from: "2026-11-20", until: "2026-11-21" }] },
    opened: ["2026-11-25"],
  });
  const fileState = { ...(file as AppState), id: "11111111-1111-4111-8111-111111111111", onboarded: true, setup: 2, migrated: 2 } as AppState;
  const r = readBackup(makeBackup(fileState, new Date(Date.parse("2026-11-26T12:00:00Z"))));
  assert.ok(r.ok);
  // this phone: settled to 2 December, its own record of opened days
  const device = {
    ...fileState,
    id: "22222222-2222-4222-8222-222222222222",
    qada: qadaOf({ on: true, auto: true, since: SINCE, settled: "2026-12-02", left: { fajr: 5 } }),
    openedDays: ["2026-11-30", "2026-12-01", D, "2026-12-03"],
  };
  const s = restoredState(device, r.backup, restoreAt);
  assert.equal(s.qada?.since, restoreAt.getTime());
  assert.equal(s.qada?.settled, "2026-12-02", "the later of the two");
  assert.deepEqual(s.qada?.pending, [], "the file's question is about days before the restore");
  assert.deepEqual(s.qada?.left, { fajr: 9, asr: 2 }, "the file's numbers");
  assert.deepEqual(s.openedDays, device.openedDays, "the record is this phone's own");
  // the next morning: only 3 December's prayers from 10:00 on
  const next = settleQada(s, fajr(file, "2026-12-04"));
  const day = times(file, "2026-12-03");
  const expect = PRAYERS.filter((p) => day[p].getTime() >= restoreAt.getTime());
  assert.deepEqual(next?.added, { ...s.qada!.added, "2026-12-03": expect });
  assert.deepEqual(next?.pending, []);
  // restored on a new phone: none of the file's days after its settled one is counted or asked about; the
  // day of the restore is one the app is open on, so its prayers from then are added, not asked about
  const fresh = restoredState({ ...device, qada: undefined, openedDays: [] }, r.backup, restoreAt);
  assert.equal(fresh.qada?.settled, "2026-11-25");
  assert.deepEqual(fresh.openedDays, ["2026-12-03"]);
  const first = settleQada(fresh, fajr(file, "2026-12-04"));
  assert.deepEqual(first?.added, { "2026-11-25": ["asr"], "2026-12-03": expect }, "only the day of the restore, from then");
  assert.deepEqual(first?.pending, []);
  const plus: QadaState["left"] = { fajr: 9, asr: 2 };
  for (const p of expect) plus[p] = (plus[p] ?? 0) + 1;
  assert.deepEqual(first?.left, plus);
  // a phone where the count doesn't run: its record as it was
  const counterOff = { ...fileState, qada: { ...fileState.qada!, on: false } };
  const offFile = readBackup(makeBackup(counterOff, new Date(Date.parse("2026-11-26T12:00:00Z"))));
  assert.ok(offFile.ok);
  assert.deepEqual(restoredState({ ...device, openedDays: [] }, offFile.backup, restoreAt).openedDays, []);
  // the same file restored again two days later: nothing twice, nothing from before
  const later = new Date(restoreAt.getTime() + 2 * 86_400_000);
  const again = qadaRestored(next!, fileState.qada!, later);
  assert.equal(again.settled, "2026-12-03");
  const after = settleQada({ ...s, qada: again }, fajr(file, "2026-12-06"));
  assert.deepEqual(after?.left, { fajr: 9, asr: 2 });
  assert.deepEqual(after?.added, again.added);
  const day5 = times(file, "2026-12-05");
  assert.deepEqual(after?.pending, [{ from: "2026-12-05", until: "2026-12-05", prayers: PRAYERS.filter((p) => day5[p] >= later) }]);
});

test("the clock is trusted only forward: set back, the count waits and its moment stays; reset to a default date, it begins once the date is right", () => {
  const s = st({ tracks: { [D]: ["fajr"] } });
  // set back to before the count began: nothing noted, settled or said, and the moment not moved
  const back = new Date(Date.parse("2026-11-10T06:00:00Z"));
  assert.equal(qadaOnFront(s, back), null);
  assert.equal(settleQada(s, back), null);
  assert.equal(qadaHeadsUp(s, "2026-11-09", back), false);
  assert.equal(qadaOf(s.qada, back.getTime()).since, SINCE);
  assert.equal(qadaAfterUntick({ ...s, qada: { ...s.qada!, settled: D } }, D, "fajr", back), null);
  // put right: as if it had never been wrong, nothing from before the count began
  const front = qadaOnFront(s, fajr(s, "2026-12-03"));
  assert.deepEqual(front?.qada?.added, { [D]: ["dhuhr", "asr", "maghrib", "isha"] });
  assert.deepEqual(front?.qada?.pending, []);
  // turned on while the clock reads a default date: no moment yet, and the line says so; once the date is right, from then
  const off = st({ qada: { on: false, since: null, settled: null }, opened: [] });
  const reset = new Date(Date.UTC(2020, 0, 1, 6));
  const on = qadaSwitched(off, { on: true }, reset);
  assert.equal(on.qada?.since, null);
  assert.deepEqual(on.openedDays, [], "no day noted");
  assert.equal(qadaAutoHelp(qadaOf(on.qada, reset.getTime()), dhaka, "2020-01-01"), "তারিখ ঠিক হলে তখন থেকে, যে ওয়াক্তে টিক নেই, পরদিন ফজরের পর সেটি এখানে যোগ হবে।");
  assert.equal(qadaOnFront({ ...off, ...on }, reset), null);
  const right = new Date(Date.parse("2026-12-03T08:00:00Z"));
  const begun = qadaOnFront({ ...off, ...on }, right);
  assert.equal(begun?.qada?.since, right.getTime());
  assert.deepEqual(begun?.openedDays, ["2026-12-03"]);
  assert.deepEqual(begun?.qada?.pending, []);
  assert.deepEqual(begun?.qada?.added, {});
});

test("a clock a few days off, set back or put right after running ahead: the count waits, nothing settled twice nor asked about days not over", () => {
  // set back three days from 3 December, after the count began: a day taken back by hand (30 November) and
  // the question about 1 December stay as they were; nothing is noted or settled while it reads so
  const s = st({
    qada: { settled: D, left: { isha: 1 }, added: { [D]: ["isha"] }, pending: [{ from: "2026-12-01", until: "2026-12-01" }] },
    opened: ["2026-11-30", D, "2026-12-03"],
    tracks: { "2026-11-30": ["fajr", "dhuhr", "maghrib", "isha"], [D]: ["fajr", "dhuhr", "asr", "maghrib"] },
  });
  const back = new Date(Date.parse("2026-11-30T04:00:00Z"));
  const held = apply(s, qadaOnFront(s, back));
  assert.equal(held.qada?.settled, D);
  assert.deepEqual(held.qada?.left, { isha: 1 });
  assert.deepEqual(held.qada?.added, { [D]: ["isha"] });
  assert.deepEqual(held.qada?.pending, [], "no question about a day not over by this clock");
  assert.equal(held.openedDays, s.openedDays, "nothing noted");
  assert.equal(qadaOnFront(held, new Date(back.getTime() + MIN)), null, "written once");
  assert.deepEqual(apply(held, qadaOnFront(held, fajr(s, "2026-12-01"))).qada, held.qada, "its Fajr passing settles nothing twice");
  assert.equal(qadaHeadsUp(held, "2026-11-30", fajr(s, "2026-12-01", -1)), false, "nor says it will");
  // right again: as if it had never been wrong
  assert.equal(qadaOnFront(held, new Date(Date.parse("2026-12-03T04:00:00Z"))), null);
  assert.deepEqual(settleQada(held, fajr(s, "2026-12-04"))?.added["2026-12-03"], PRAYERS);
  // a few days ahead, then put right: the question about days not over yet is let go, and those days wait
  const a = st({ tracks: { [D]: ["fajr"] } });
  const wrong = apply(a, qadaOnFront(a, fajr(a, "2026-12-06")));
  assert.deepEqual(wrong.qada?.pending, [{ from: "2026-12-03", until: "2026-12-05" }]);
  const fixed = apply(wrong, qadaOnFront(wrong, new Date(Date.parse("2026-12-03T04:00:00Z"))));
  assert.deepEqual([fixed.qada?.settled, fixed.qada?.pending], ["2026-12-05", []]);
  assert.deepEqual(fixed.qada?.left, { dhuhr: 1, asr: 1, maghrib: 1, isha: 1 }, "2 December was over: it stays");
  assert.equal(qadaAsk(fixed.qada as QadaState, fixed.tracks, "2026-12-03"), null);
  // once the clock passes the days it ran ahead to, the count goes on from there
  const on = apply(fixed, qadaOnFront(fixed, new Date(Date.parse("2026-12-06T04:00:00Z"))));
  assert.deepEqual(settleQada(on, fajr(a, "2026-12-07"))?.added["2026-12-06"], PRAYERS);
});

test("a clock that was far ahead, once put right: the days not over yet are let go, and no day on the review list is added again", () => {
  // a year ahead (the phone's date 5 December 2027) for one opening, then right again on 3 December 2026
  const s = st({ tracks: { [D]: ["fajr"] } });
  const wrong = apply(s, qadaOnFront(s, fajr(s, "2027-12-05")));
  assert.equal(wrong.qada?.settled, "2027-12-04");
  assert.deepEqual(wrong.qada?.pending, [{ from: "2026-12-03", until: "2027-12-04" }]);
  const right = new Date(Date.parse("2026-12-03T04:00:00Z"));
  const fixed = apply(wrong, qadaOnFront(wrong, right));
  assert.equal(fixed.qada?.settled, D);
  assert.deepEqual(fixed.qada?.pending, [], "no question about the year to come");
  assert.deepEqual(fixed.openedDays, [D, "2026-12-03"]);
  assert.deepEqual(fixed.qada?.left, { dhuhr: 1, asr: 1, maghrib: 1, isha: 1 }, "2 December was over: it stays");
  assert.equal(qadaOnFront(fixed, new Date(right.getTime() + MIN)), null, "written once");
  // 3 December settled once it is over, as any day
  assert.deepEqual(settleQada(fixed, fajr(s, "2026-12-04"))?.added["2026-12-03"], PRAYERS);
  // days the wrong clock settled and added are never added again
  const twice = st({
    qada: { settled: "2026-12-14", left: { asr: 1, isha: 1 }, added: { "2026-12-13": ["asr"], "2026-12-14": ["isha"] } },
    opened: [D, "2026-12-13", "2026-12-14", "2026-12-15"],
  });
  const t = apply(twice, qadaOnFront(twice, new Date(Date.parse("2026-12-02T04:00:00Z"))));
  assert.deepEqual([t.qada?.settled, t.openedDays], ["2026-12-01", [D]]);
  const later = settleQada(t, fajr(s, "2026-12-15"));
  assert.deepEqual(later?.pending, [{ from: "2026-12-03", until: "2026-12-12" }]);
  assert.deepEqual(later?.added, { [D]: PRAYERS, "2026-12-13": ["asr"], "2026-12-14": ["isha"] }, "13 and 14 December not again");
  assert.deepEqual(later?.left, { fajr: 1, dhuhr: 1, asr: 2, maghrib: 1, isha: 2 });
});

test("after 'যোগ করুন', a tick given and taken away again on those days adds the prayer back; after 'যোগ করবেন না', nothing", () => {
  const s = st({ tracks: { [D]: ["fajr"] }, opened: [] });
  const now = fajr(s, "2026-12-03");
  const asked = apply(s, settleQada(s, now));
  const yes = apply(asked, qadaAnswered(asked, true, now));
  assert.deepEqual(yes.qada?.left, { dhuhr: 1, asr: 1, maghrib: 1, isha: 1 });
  // Asr ticked later (the week strip): taken back; the tick taken away again: added again
  const ticked = { ...yes, qada: qadaAfterTick(yes.qada, D, "asr", now.getTime())!, tracks: { [D]: ["fajr", "asr"] as PrayerName[] } };
  assert.deepEqual(ticked.qada.left, { dhuhr: 1, maghrib: 1, isha: 1 });
  assert.deepEqual(qadaAfterUntick({ ...ticked, tracks: { [D]: ["fajr"] } }, D, "asr", now)?.left, { dhuhr: 1, asr: 1, maghrib: 1, isha: 1 });
  // Fajr, ticked before the answer, taken away now: added as on a day the app was opened on
  assert.deepEqual(qadaAfterUntick({ ...yes, tracks: { [D]: [] } }, D, "fajr", now)?.added, { [D]: PRAYERS });
  // "যোগ করবেন না": those days stay as answered
  const no = apply(asked, qadaAnswered(asked, false, now));
  assert.equal(qadaAfterUntick({ ...no, tracks: { [D]: [] } }, D, "fajr", now), null);
});

test("the question says what the app knows: those days' prayer times, the app opened after midnight before Fajr being the day before", () => {
  // opened on 3 December at 03:00, before Fajr: 2 December's prayer time, so 3 and 4 December are asked about
  const s = st({ qada: { settled: "2026-12-01" }, opened: [] });
  const night = new Date(Date.parse("2026-12-02T21:00:00Z"));
  const opened = apply(s, qadaOnFront(s, night));
  assert.deepEqual(opened.openedDays, [D]);
  const q = settleQada(opened, fajr(s, "2026-12-05"));
  assert.deepEqual(q?.pending, [{ from: "2026-12-03", until: "2026-12-04" }]);
  assert.equal(qadaAsk(q!, {}, "2026-12-05")?.text, "৩–৪ ডিসেম্বরের নামাজের সময়ে অ্যাপ খোলা হয়নি। সেই দিনগুলোর ১০ ওয়াক্ত নামাজ কাযার হিসাবে যোগ করবেন?");
  // each month's name, and another year's number, read "of" it
  const of = (from: string, until: string, today: string) =>
    qadaAsk(qadaOf({ ...st().qada, pending: [{ from, until }] }), {}, today)?.text.split(" নামাজের সময়ে")[0];
  assert.equal(of("2027-05-03", "2027-05-03", "2027-05-05"), "৩ মে-র");
  assert.equal(of("2027-07-03", "2027-07-04", "2027-07-05"), "৩–৪ জুলাইয়ের");
  assert.equal(of("2027-03-03", "2027-03-03", "2027-03-05"), "৩ মার্চের");
  assert.match(of("2027-01-03", "2027-01-03", "2027-01-05")!, /^৩ জানুয়ার[িী]র$/);
  assert.equal(of("2026-12-30", "2026-12-31", "2027-01-02"), "৩০–৩১ ডিসেম্বর ২০২৬-এর");
});

test("a pause ended early, or set and ended within a day, leaves that whole day out; its days are prayer days", () => {
  const pause = { until: "2026-12-05", scope: "salah" as const };
  // set on 1 December, ended on 3 December at 15:30 (its Dhuhr and Asr were paused): 3 December adds nothing
  const ended = pausedDaysAfter(pausedDaysAfter([], pause, "2026-12-01"), null, "2026-12-03");
  assert.deepEqual(ended, [{ from: "2026-12-01", until: "2026-12-03" }]);
  const s = st({ pauses: ended, qada: { settled: D }, opened: [D, "2026-12-03"] });
  assert.equal(qadaHeadsUp(s, "2026-12-03", fajr(s, "2026-12-04", -1)), false);
  const q = settleQada(s, fajr(s, "2026-12-04"));
  assert.deepEqual([q?.added, q?.pending, q?.settled], [{}, [], "2026-12-03"]);
  // set and ended the same day: that day is paused
  const short = pausedDaysAfter(pausedDaysAfter([], { until: "2026-12-03", scope: "all" }, "2026-12-03"), null, "2026-12-03");
  assert.deepEqual(short, [{ from: "2026-12-03", until: "2026-12-03" }]);
  assert.deepEqual(pausedDaysAfter([], null, "2026-12-03"), [], "no pause, nothing");
  // set at 02:00 on 3 December, before Fajr: from 2 December's prayer day; ended at 02:00 on the 5th: through the 4th
  const night = pausedDaysAfter([], pause, "2026-12-03", D);
  assert.deepEqual(night, [{ from: D, until: "2026-12-05" }]);
  assert.deepEqual(pausedDaysAfter(night, null, "2026-12-05", "2026-12-04"), [{ from: D, until: "2026-12-04" }]);
});

test("'বাদ দিন' at none and then 'ফেরান': back on the list, the count as it was, not one more", () => {
  const s = st({ tracks: { [D]: ["fajr", "dhuhr", "maghrib", "isha"] } });
  const q = settleQada(s, fajr(s, "2026-12-03"))!;
  assert.deepEqual(q.left, { asr: 1 });
  // made up meanwhile ("+১ আদায় করেছি"): none left, and none it stays
  const back = qadaTakenBack({ ...q, left: {} }, D, "asr");
  assert.deepEqual([back.left, back.added], [{}, {}]);
  const again = qadaPutBack(back, D, "asr", false);
  assert.deepEqual([again.left, again.added], [{}, { [D]: ["asr"] }]);
  // made one less by it: one more again
  assert.deepEqual(qadaPutBack(qadaTakenBack(q, D, "asr"), D, "asr", true).left, { asr: 1 });
});

test("'ফেরান' after an answer takes back exactly what it did, and the question is asked again", () => {
  // 1 and 2 December not opened (Fajr of the 2nd ticked); 30 November opened and settled
  const s = st({ tracks: { [D]: ["fajr"] }, qada: { settled: "2026-11-30", left: { asr: 2 } }, opened: ["2026-11-30"] });
  const now = fajr(s, "2026-12-03");
  const asked = apply(s, qadaOnFront(s, now));
  const ask = qadaAsk(asked.qada as QadaState, asked.tracks, "2026-12-03");
  assert.equal(ask?.count, 9);
  for (const yes of [true, false]) {
    const done = qadaAnswered(asked, yes, now)!;
    const after = apply(asked, done);
    const undone = apply(after, qadaUnanswered(after, done.answer, now));
    assert.deepEqual(undone.qada, asked.qada, `${yes}: as before the answer`);
    assert.deepEqual(undone.openedDays, asked.openedDays, `${yes}`);
    assert.deepEqual(qadaAsk(undone.qada as QadaState, undone.tracks, "2026-12-03"), ask, `${yes}: asked again`);
  }
  assert.equal(qadaAnsweredLine(qadaAnswered(asked, true, now)!.answer), "৯ ওয়াক্ত নামাজ কাযার হিসাবে যোগ হয়েছে।");
  assert.equal(qadaAnsweredLine(qadaAnswered(asked, false, now)!.answer), "সেই দিনগুলোর নামাজ যোগ করা হয়নি।");
  // one of them taken back by hand in between ("বাদ দিন", or a tick): not taken back twice
  const done = qadaAnswered(asked, true, now)!;
  const after = apply(asked, done);
  const one = { ...after, qada: qadaTakenBack(after.qada as QadaState, D, "asr") };
  assert.deepEqual(apply(one, qadaUnanswered(one, done.answer, now)).qada?.left, asked.qada?.left);
  // a long absence: the days before the review list's are taken back by their count alone
  const long = st({ qada: { settled: "2026-11-20", left: { fajr: 5 } }, opened: ["2026-11-20"] });
  const at = fajr(long, "2027-01-05");
  const longAsked = apply(long, qadaOnFront(long, at));
  assert.deepEqual(longAsked.qada?.pending, [{ from: "2026-11-21", until: "2027-01-04" }]);
  const longYes = qadaAnswered(longAsked, true, at)!;
  assert.equal(longYes.qada?.left.fajr, 5 + 45);
  assert.equal(Object.keys(longYes.qada!.added).length, 30, "the review list keeps its last 30 days");
  const longAfter = apply(longAsked, longYes);
  assert.deepEqual(apply(longAfter, qadaUnanswered(longAfter, longYes.answer, at)).qada, longAsked.qada);
});
