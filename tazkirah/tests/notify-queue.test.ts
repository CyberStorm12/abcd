import { test } from "node:test";
import assert from "node:assert/strict";
import { serialized } from "@/lib/notify-plan";

/** A run that waits until `release` is called, counting runs and checking they never overlap. */
function gate() {
  let active = 0;
  let runs = 0;
  let overlapped = false;
  const waiting: (() => void)[] = [];
  const outcomes: (number | Error)[] = [];
  const run = () =>
    new Promise<number>((resolve, reject) => {
      active++;
      if (active > 1) overlapped = true;
      const n = ++runs;
      waiting.push(() => {
        active--;
        const outcome = outcomes[n - 1] ?? n;
        if (outcome instanceof Error) reject(outcome);
        else resolve(outcome);
      });
    });
  const release = async () => {
    await new Promise((r) => setTimeout(r, 0));
    waiting.shift()?.();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { run, release, outcomes, runs: () => runs, overlapped: () => overlapped };
}

test("calls during a run share one more run after it, never two at once", async () => {
  const g = gate();
  const done: number[] = [];
  const q = serialized(g.run, (n) => done.push(n));
  assert.equal(q.pending(), null);
  const first = q.call();
  const second = q.call();
  const third = q.call();
  assert.equal(second, third, "the waiting run is shared");
  assert.ok(q.pending());
  await g.release();
  assert.equal(await first, 1);
  await g.release();
  assert.equal(await second, 2);
  assert.equal(g.runs(), 2);
  assert.equal(g.overlapped(), false);
  assert.deepEqual(done, [1, 2], "once per run, not per call");
  assert.equal(q.pending(), null);
  // later: a fresh run
  const fourth = q.call();
  await g.release();
  assert.equal(await fourth, 3);
});

test("a failed run doesn't stop the one waiting after it", async () => {
  const g = gate();
  g.outcomes.push(new Error("library failed"));
  const done: number[] = [];
  const q = serialized(g.run, (n) => done.push(n));
  const first = assert.rejects(q.call(), /library failed/);
  const second = q.call();
  await g.release();
  await first;
  await g.release();
  assert.equal(await second, 2);
  assert.deepEqual(done, [2], "nothing reported for the failed run");
});

test("after a failed run on its own, the next call runs afresh", async () => {
  const g = gate();
  g.outcomes.push(new Error("schedule rejected"));
  const q = serialized(g.run);
  const first = assert.rejects(q.call(), /schedule rejected/);
  await g.release();
  await first;
  assert.equal(q.pending(), null);
  const second = q.call();
  await g.release();
  assert.equal(await second, 2);
});

test("a run that throws at once still rejects its call rather than throwing", async () => {
  const q = serialized(async () => {
    throw new Error("boom");
  });
  const p = q.call();
  assert.ok(p instanceof Promise);
  await assert.rejects(p, /boom/);
  assert.equal(q.pending(), null);
});

test("a listener's error is its own", async () => {
  const q = serialized(
    async () => 5,
    () => {
      throw new Error("listener");
    },
  );
  assert.equal(await q.call(), 5);
});
