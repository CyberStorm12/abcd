/**
 * The web reader's recitation of one ayah (src/lib/web-player.ts): one server after another until one plays,
 * and a run cancelled — a pause before the sound has started — does nothing more by itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { playFirst, type RunPlayer, type RunTimers } from "@/lib/web-player";

/** A stand-in audio element: play() records the address and waits; the test fires its events. */
function fakePlayer() {
  const plays: string[] = [];
  let reject: ((e: unknown) => void) | null = null;
  const el = {
    src: "",
    onplaying: null as (() => void) | null,
    onerror: null as (() => void) | null,
    onended: null as (() => void) | null,
    play() {
      plays.push(el.src);
      return new Promise<void>((_, rej) => {
        reject = rej;
      });
    },
  };
  return {
    el: el as unknown as RunPlayer,
    plays,
    fire: (name: "onplaying" | "onerror" | "onended") => el[name]?.(),
    refuse: (e: unknown) => reject?.(e),
  };
}

/** Timers the test moves by hand. */
function fakeTimers() {
  let now = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  let id = 0;
  const timers: RunTimers = {
    set: (fn, ms) => {
      due.set(++id, { at: now + ms, fn });
      return id;
    },
    clear: (h) => void due.delete(h as number),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [k, t] of [...due].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at <= now && due.has(k)) {
        due.delete(k);
        t.fn();
      }
    }
  };
  return { timers, advance, pending: () => due.size };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const URLS = ["https://a/1.mp3", "https://b/1.mp3", "https://c/1.mp3"];

function events() {
  const log: string[] = [];
  return { log, on: { playing: (i: number) => log.push(`playing ${i}`), ended: () => log.push("ended"), failed: () => log.push("failed") } };
}

test("a server that doesn't start in time gives way to the next; the first that sounds is the one", () => {
  const p = fakePlayer();
  const t = fakeTimers();
  const e = events();
  const run = playFirst(p.el, URLS, e.on, 12_000, t.timers);
  assert.deepEqual(p.plays, [URLS[0]]);
  t.advance(11_999);
  assert.deepEqual(p.plays, [URLS[0]]);
  t.advance(1);
  assert.deepEqual(p.plays, [URLS[0], URLS[1]]);
  assert.equal(run.started, false);
  p.fire("onplaying");
  assert.equal(run.started, true);
  assert.deepEqual(e.log, ["playing 1"]);
  // its wait is over: no third server later
  t.advance(60_000);
  assert.deepEqual(p.plays, [URLS[0], URLS[1]]);
  p.fire("onended");
  assert.deepEqual(e.log, ["playing 1", "ended"]);
});

test("an error moves on at once; none left: failed, once", () => {
  const p = fakePlayer();
  const t = fakeTimers();
  const e = events();
  playFirst(p.el, URLS, e.on, 12_000, t.timers);
  p.fire("onerror");
  p.fire("onerror");
  assert.deepEqual(p.plays, URLS.slice(0, 3));
  p.fire("onerror");
  assert.deepEqual(e.log, ["failed"]);
  t.advance(60_000);
  assert.deepEqual(p.plays, URLS.slice(0, 3));
  assert.equal(t.pending(), 0);
});

test("a play() cut short by a newer address (AbortError) is no failure; any other refusal moves on", async () => {
  const p = fakePlayer();
  const t = fakeTimers();
  playFirst(p.el, URLS, events().on, 12_000, t.timers);
  p.refuse(Object.assign(new Error("interrupted"), { name: "AbortError" }));
  await tick();
  assert.deepEqual(p.plays, [URLS[0]]);
  const q = fakePlayer();
  playFirst(q.el, URLS, events().on, 12_000, fakeTimers().timers);
  q.refuse(Object.assign(new Error("not allowed"), { name: "NotAllowedError" }));
  await tick();
  assert.deepEqual(q.plays, [URLS[0], URLS[1]]);
});

test("a pause before the recording sounds (the run cancelled): no more servers, no play() by itself, no news", async () => {
  const p = fakePlayer();
  const t = fakeTimers();
  const e = events();
  const run = playFirst(p.el, URLS, e.on, 12_000, t.timers);
  t.advance(800);
  run.cancel();
  assert.equal(t.pending(), 0);
  // the 12 seconds the first server had run out: nothing is tried
  t.advance(30_000);
  assert.deepEqual(p.plays, [URLS[0]]);
  // the element's late news reaches no one
  p.fire("onplaying");
  p.fire("onerror");
  p.fire("onended");
  p.refuse(new Error("network"));
  await tick();
  assert.deepEqual(p.plays, [URLS[0]]);
  assert.deepEqual(e.log, []);
  assert.equal(run.started, false);
  run.cancel(); // twice is harmless
});
