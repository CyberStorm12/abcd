import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { AppState } from "@/lib/store";

// store.ts reads localStorage when the state is first asked for: a map stands in for it
const saved = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, String(v)),
    removeItem: (k: string) => void saved.delete(k),
  },
});
// the website's calls to its server have nowhere to go here
const posted: unknown[] = [];
Object.assign(globalThis, {
  fetch: async (url: string, init?: { body?: string }) => {
    posted.push({ url, body: init?.body ? JSON.parse(init.body) : null });
    return new Response("{}", { status: 200 });
  },
});

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };

/** A state as version 1.0.10 saved it: no full-screen choice, no marks, no pause, no make-up counter. */
function old(overlay: boolean): AppState {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    onboarded: true,
    setup: 2,
    settings: { ...DEFAULT_SETTINGS, deeds: ["salah", "quran"], place: dhaka },
    email: null,
    emailStatus: "none",
    push: true,
    tracks: {},
    bookmarks: [],
    lastRead: null,
    theme: "system",
    overlay,
    recite: false,
    speak: false,
    migrated: 1,
  };
}

test("a saved state from before the choice: full screen on is all, off is none, and the settings gain no pause", async () => {
  const { screenChoice } = await import("@/lib/notify-plan");
  saved.set("tazkirah:v1", JSON.stringify(old(false)));
  const { getAppState } = await import("@/lib/store");
  const s = getAppState();
  assert.equal(screenChoice(s), "off");
  assert.equal(s.settings.pause, null, "load fills the new setting's default");
  assert.equal(s.screen, undefined);
  assert.equal(screenChoice(old(true)), "all");
});

test("the full-screen choice keeps `overlay` true for the prayers' and all", async () => {
  const { getAppState, setScreen } = await import("@/lib/store");
  setScreen("salah");
  assert.equal(getAppState().screen, "salah");
  assert.equal(getAppState().overlay, true);
  setScreen("off");
  assert.equal(getAppState().overlay, false);
  setScreen("all");
  assert.deepEqual([getAppState().screen, getAppState().overlay], ["all", true]);
  assert.equal((JSON.parse(saved.get("tazkirah:v1")!) as AppState).screen, "all", "saved");
});

test("a pause is set, changed and ended at once, its days noted, and the server told", async () => {
  const { getAppState, setPause } = await import("@/lib/store");
  posted.length = 0;
  setPause({ until: "2026-12-05", scope: "salah" }, "2026-12-01");
  assert.deepEqual(getAppState().settings.pause, { until: "2026-12-05", scope: "salah" });
  assert.deepEqual(getAppState().pauses, [{ from: "2026-12-01", until: "2026-12-05" }]);
  await new Promise((r) => setTimeout(r, 0));
  const sent = posted.find((p) => (p as { url: string }).url === "/api/profile") as { body: { settings: { pause: unknown } } } | undefined;
  assert.deepEqual(sent?.body.settings.pause, { until: "2026-12-05", scope: "salah" }, "synced without waiting");

  setPause({ until: "2026-12-05", scope: "all" }, "2026-12-02");
  assert.deepEqual(getAppState().pauses, [{ from: "2026-12-01", until: "2026-12-05" }]);
  setPause(null, "2026-12-03");
  assert.equal(getAppState().settings.pause, null);
  assert.deepEqual(getAppState().pauses, [{ from: "2026-12-01", until: "2026-12-03" }], "the day it was ended on had a pause in it");
  // a last day already past ends it as well
  setPause({ until: "2026-12-06", scope: "all" }, "2026-12-04");
  setPause({ until: "2026-12-03", scope: "all" }, "2026-12-05");
  assert.equal(getAppState().settings.pause, null);
});

test("আজ করেছি is marked and taken back for its day; only the last three days are kept", async () => {
  const { getAppState, toggleDone } = await import("@/lib/store");
  posted.length = 0;
  await toggleDone("2026-12-01", "quran");
  await toggleDone("2026-12-01", "adhkar:fajr");
  assert.deepEqual(getAppState().done, { "2026-12-01": ["quran", "adhkar:fajr"] });
  await toggleDone("2026-12-01", "quran");
  assert.deepEqual(getAppState().done, { "2026-12-01": ["adhkar:fajr"] });
  for (const d of ["2026-12-02", "2026-12-03", "2026-12-04"]) await toggleDone(d, "quran");
  assert.deepEqual(Object.keys(getAppState().done ?? {}).sort(), ["2026-12-02", "2026-12-03", "2026-12-04"]);
  // the website's server hears each, as it does a prayer's tick
  assert.deepEqual((posted[0] as { body: unknown }).body, { id: getAppState().id, day: "2026-12-01", item: "done:quran", done: true });
  assert.equal((posted[2] as { body: { done: boolean } }).body.done, false);
});

test("the phone's 'আদায় করেছি' only ever marks", async () => {
  const { getAppState, markPrayed } = await import("@/lib/store");
  await markPrayed("2026-12-01", "asr");
  await markPrayed("2026-12-01", "asr");
  assert.deepEqual(getAppState().tracks["2026-12-01"], ["asr"]);
});

test("the make-up counter changes only by the user's taps and edits, and is never sent", async () => {
  const { getAppState, qadaMadeUp, updateQada } = await import("@/lib/store");
  // the earlier tests' settings syncs go first (they wait 700 ms)
  await new Promise((r) => setTimeout(r, 800));
  posted.length = 0;
  updateQada((q) => ({ ...q, on: true, left: { fajr: 3, fast: 1 } }));
  qadaMadeUp("fajr", "2026-12-01");
  qadaMadeUp("fast", "2026-12-01");
  qadaMadeUp("fast", "2026-12-01");
  // the fast's second tap found none left (a count at none is kept as none)
  assert.deepEqual(getAppState().qada?.left, { fajr: 2 });
  assert.deepEqual(getAppState().qada?.log, { "2026-12-01": { salah: 1, fast: 1 } });
  qadaMadeUp("fajr", "2026-12-01", -1);
  assert.equal(getAppState().qada?.left.fajr, 3);
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(posted.length, 0, "nothing goes to the server");
});
