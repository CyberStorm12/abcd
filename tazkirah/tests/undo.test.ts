import { test } from "node:test";
import assert from "node:assert/strict";
import type { AppState } from "@/lib/store";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { MERGE_MS, nextUndo, restorePatch, restored, same, settingsChange } from "@/lib/undo";

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };

const base = (over: Partial<AppState> = {}): AppState => ({
  id: "00000000-0000-4000-8000-000000000000",
  onboarded: true,
  setup: 3,
  settings: { ...DEFAULT_SETTINGS, place: dhaka, deeds: ["salah", "quran"] },
  email: null,
  emailStatus: "none",
  push: false,
  tracks: { "2026-12-02": ["fajr"] },
  bookmarks: ["q:2:255"],
  lastRead: { surah: 2, ayah: 10 },
  theme: "system",
  overlay: true,
  recite: false,
  speak: false,
  migrated: 1,
  ...over,
});

/** A change as the settings make it: updateSettings's patch. */
const withSettings = (s: AppState, patch: Partial<Settings>): AppState => ({ ...s, settings: { ...s.settings, ...patch } });

/** Applies restorePatch the way the bar does: the Settings through updateSettings, the app's own through update. */
const applyPatch = (s: AppState, p: ReturnType<typeof restorePatch>): AppState => {
  let out = p.settings ? withSettings(s, p.settings) : s;
  if (p.app) out = p.app(out);
  return out;
};

test("a change of the settings is seen with exactly what changed, before and after", () => {
  const a = base();
  const b = withSettings(a, { deeds: ["salah"], tone: "virtue" });
  const u = settingsChange(a, b, 1000)!;
  assert.deepEqual(Object.keys(u.before).sort(), ["settings.deeds", "settings.tone"]);
  assert.deepEqual(u.before["settings.deeds"], ["salah", "quran"]);
  assert.equal(u.before["settings.tone"], DEFAULT_SETTINGS.tone);
  assert.deepEqual(u.after["settings.deeds"], ["salah"]);
  assert.equal(u.at, 1000);
});

test("ticks, 'আজ করেছি', bookmarks, the reading place and the make-up counts are no change of the settings", () => {
  const a = base({ qada: { on: true, left: { fajr: 10 }, log: {}, estimate: false } });
  const changes: AppState[] = [
    { ...a, tracks: { ...a.tracks, "2026-12-02": ["fajr", "dhuhr"] } },
    { ...a, done: { "2026-12-02": ["quran"] } },
    { ...a, bookmarks: [...a.bookmarks, "q:1:1"] },
    { ...a, lastRead: { surah: 3, ayah: 1 } },
    { ...a, qada: { on: true, left: { fajr: 9 }, log: { "2026-12-02": { salah: 1 } }, estimate: false } },
    { ...a, email: "a@b.c", emailStatus: "pending", push: true, makerOpened: true },
  ];
  for (const b of changes) assert.equal(settingsChange(a, b), null);
});

test("restoring writes back the previous values only, and keeps whatever else changed since", () => {
  const a = base();
  const b = withSettings(a, { place: { ...dhaka, label: "সিলেট", lat: 24.89, lng: 91.87 }, method: "mwl", hijriAdjust: 1 });
  const u = settingsChange(a, b)!;
  // a tick and a bookmark after the change stay as they are
  const later: AppState = { ...b, tracks: { "2026-12-02": ["fajr", "asr"] }, bookmarks: ["q:2:255", "q:3:1"] };
  const back = restored(later, u);
  assert.deepEqual(back.settings, a.settings);
  assert.deepEqual(back.tracks, later.tracks);
  assert.deepEqual(back.bookmarks, later.bookmarks);
  // the same through the store's two paths
  assert.deepEqual(applyPatch(later, restorePatch(u)), back);
  const p = restorePatch(u);
  assert.deepEqual(p.settings, { place: dhaka, method: DEFAULT_SETTINGS.method, hijriAdjust: DEFAULT_SETTINGS.hijriAdjust });
  assert.equal(p.app, null);
});

test("the app's own choices go back through the state, the Settings through their patch", () => {
  const a = base();
  // the full-screen choice moves its older switch with it (store.ts setScreen); a sound setting; the alarm
  const b: AppState = {
    ...a,
    screen: "off",
    overlay: false,
    recite: true,
    sayTitle: "first",
    alarm: { fajr: { on: true, base: "fajr", offset: 0 }, sehri: { on: false } },
    settings: { ...a.settings, bnScale: 1.3 },
  };
  const u = settingsChange(a, b)!;
  assert.deepEqual(Object.keys(u.before).sort(), ["alarm", "recite", "sayTitle", "screen", "settings.bnScale"]);
  const p = restorePatch(u);
  assert.deepEqual(p.settings, { bnScale: 1 });
  const back = applyPatch(b, p);
  assert.equal(back.screen, undefined);
  assert.equal(back.overlay, true);
  assert.equal(back.recite, false);
  assert.equal(back.sayTitle, undefined);
  assert.equal(back.alarm, undefined);
  assert.equal(back.settings.bnScale, 1);
  assert.equal(settingsChange(a, back), null);
});

test("a pause goes back with its paused days, and the make-up switches without their counts", () => {
  const a = base({ qada: { on: false, left: { isha: 4 }, log: {}, estimate: false } });
  const b: AppState = {
    ...withSettings(a, { pause: { until: "2026-12-05", scope: "all" } }),
    pauses: [{ from: "2026-12-02", until: "2026-12-05" }],
    qada: { on: true, left: { isha: 4 }, log: {}, estimate: true },
  };
  const u = settingsChange(a, b)!;
  assert.deepEqual(Object.keys(u.before).sort(), ["pauses", "qadaOn", "settings.pause"]);
  // a count changed since the switch: it stays
  const later: AppState = { ...b, qada: { ...b.qada!, left: { isha: 3 } } };
  const back = applyPatch(later, restorePatch(u));
  assert.equal(back.settings.pause, null);
  assert.equal(back.pauses, undefined);
  assert.equal(back.qada?.on, false);
  assert.equal(back.qada?.estimate, false);
  assert.deepEqual(back.qada?.left, { isha: 3 });
});

test("one bar at a time: a new change replaces it, a quick run of the same one is undone together", () => {
  const a = base();
  const b = withSettings(a, { arScale: 1.1 });
  const c = withSettings(b, { arScale: 1.2 });
  const d = withSettings(c, { tone: "virtue" });
  const first = settingsChange(a, b, 10_000)!;
  // the slider dragged on: back to before the drag
  const drag = nextUndo(first, settingsChange(b, c, 10_400)!);
  assert.equal(drag.before["settings.arScale"], 1);
  assert.equal(drag.after["settings.arScale"], 1.2);
  // another setting: it replaces the bar
  const other = nextUndo(drag, settingsChange(c, d, 10_600)!);
  assert.deepEqual(Object.keys(other.before), ["settings.tone"]);
  // the same setting again, but later: a change of its own
  const again = nextUndo(first, settingsChange(b, c, 10_000 + MERGE_MS + 1)!);
  assert.equal(again.before["settings.arScale"], 1.1);
});

test("values compare as data", () => {
  assert.ok(same({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }));
  assert.ok(same({ a: 1, b: undefined }, { a: 1 }));
  assert.ok(same(null, undefined));
  assert.ok(!same([1, 2], [2, 1]));
  assert.ok(!same({ a: 1 }, { a: "1" }));
  assert.ok(!same({}, []));
});
