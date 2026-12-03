import { test } from "node:test";
import assert from "node:assert/strict";
import type { Qada } from "@/lib/store";
import {
  QADA_MAX,
  QADA_PACE_DAYS,
  aboutDuration,
  madeUp,
  parseCount,
  qadaDaysLeft,
  qadaEstimateLine,
  qadaLine,
  qadaOf,
  qadaPace,
} from "@/lib/qada";

const q = (left: Qada["left"], log: Qada["log"] = {}, more: Partial<Qada> = {}): Qada => ({ on: true, left, log, estimate: false, ...more });

test("the counter as kept: off and empty unless the user turned it on and typed numbers", () => {
  // the automatic count's parts (qada-auto.ts): its switch on unless turned off (it counts only with the
  // counter on), no moment while the counter is off, nothing settled, added or asked
  const none = { auto: true, since: null, settled: null, added: {}, pending: [] };
  assert.deepEqual(qadaOf(undefined), { on: false, left: {}, log: {}, estimate: false, ...none });
  assert.deepEqual(qadaOf({ on: "yes", left: { fajr: -3, dhuhr: 2.5, asr: "7", witr: 4, fast: 30, isha: 0 } }), {
    on: false,
    left: { fast: 30 },
    log: {},
    estimate: false,
    ...none,
  });
  assert.equal(qadaOf({ left: { fajr: 10 ** 9 } }).left.fajr, QADA_MAX);
  assert.deepEqual(qadaOf({ on: true, log: { "2026-12-01": { salah: 3, fast: -1 }, bad: { salah: 1 }, "2026-12-02": { salah: 0 } } }).log, {
    "2026-12-01": { salah: 3 },
  });
});

test("a count can be typed in Bengali or Latin digits", () => {
  assert.equal(parseCount("১২০"), 120);
  assert.equal(parseCount("120"), 120);
  assert.equal(parseCount(" ১,২০০ "), 1200);
  assert.equal(parseCount(""), 0, "cleared: none left");
  assert.equal(parseCount("12a"), null);
  assert.equal(parseCount("-5"), null);
  assert.equal(parseCount("9999999"), null);
});

test("+১ আদায় করেছি takes one off what is left, never below none; the tap can be taken back", () => {
  const start = q({ fajr: 2, fast: 1 });
  const one = madeUp(start, "fajr", "2026-12-01", 1);
  assert.equal(one.left.fajr, 1);
  assert.deepEqual(one.log, { "2026-12-01": { salah: 1 } });
  const two = madeUp(madeUp(one, "fajr", "2026-12-01", 1), "fajr", "2026-12-01", 1);
  assert.equal(two.left.fajr, 0, "a tap with nothing left does nothing");
  assert.deepEqual(two.log, { "2026-12-01": { salah: 2 } });
  const fast = madeUp(two, "fast", "2026-12-01", 1);
  assert.deepEqual(fast.log, { "2026-12-01": { salah: 2, fast: 1 } });
  // taken back
  const back = madeUp(fast, "fajr", "2026-12-01", -1);
  assert.equal(back.left.fajr, 1);
  assert.deepEqual(back.log, { "2026-12-01": { salah: 1, fast: 1 } });
  // nothing else changes it: the other counts stay as typed
  assert.equal(back.left.dhuhr, undefined);
  assert.equal(back.on, true);
});

test("the log keeps only the days the pace is taken over", () => {
  const old = q({ fajr: 10 }, { "2026-10-01": { salah: 5 }, "2026-11-20": { salah: 2 } });
  assert.deepEqual(madeUp(old, "fajr", "2026-12-01", 1).log, { "2026-11-20": { salah: 2 }, "2026-12-01": { salah: 1 } });
});

test("the pace and the estimate, from the user's own taps only", () => {
  const log = { "2026-11-25": { salah: 4 }, "2026-11-28": { salah: 6, fast: 1 }, "2026-12-01": { salah: 4 } };
  // 14 prayers over the 7 days from the 25th to the 1st
  assert.equal(qadaPace(log, "2026-12-01", "salah"), 2);
  assert.equal(qadaPace(log, "2026-12-01", "fast"), 1 / 4);
  assert.equal(qadaPace({}, "2026-12-01", "salah"), 0);
  // a day further back than the window doesn't count
  assert.equal(qadaPace({ "2026-10-01": { salah: 50 } }, "2026-12-01", "salah"), 0);
  assert.ok(QADA_PACE_DAYS >= 7);
  const counter = q({ fajr: 100, dhuhr: 100, fast: 30 }, log, { estimate: true });
  assert.equal(qadaDaysLeft(counter, "2026-12-01", "salah"), 100);
  assert.equal(qadaDaysLeft(counter, "2026-12-01", "fast"), 120);
  assert.equal(qadaEstimateLine(counter, "2026-12-01"), "এই হারে শেষ হতে: নামাজ প্রায় ৩ মাস · রোজা প্রায় ৪ মাস");
  assert.equal(qadaEstimateLine(q({ fajr: 100 }), "2026-12-01"), null, "no pace yet: nothing is guessed");
  assert.equal(qadaDaysLeft(q({}, log), "2026-12-01", "salah"), null, "nothing left");
  assert.equal(aboutDuration(1), "প্রায় ১ দিন");
  assert.equal(aboutDuration(20), "প্রায় ৩ সপ্তাহ");
  assert.equal(aboutDuration(400), "প্রায় ১৩ মাস");
  assert.equal(aboutDuration(1000), "প্রায় ৩ বছর");
});

test("the home's line names only what is left, in the prayers' order, fasts last", () => {
  assert.equal(qadaLine(q({ dhuhr: 118, fajr: 120, fast: 30 })), "কাযা বাকি: ফজর ১২০ · যোহর ১১৮ · রোজা ৩০");
  assert.equal(qadaLine(q({ fajr: 0 })), null);
});
