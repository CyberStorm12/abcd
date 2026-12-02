import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// the Android app's build (lib/target.ts reads this when first imported): the store hands every change to
// the phone's reminder chain through the hook local-notify.ts sets, instead of to a server
process.env.NEXT_PUBLIC_TARGET = "android";
const saved = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, String(v)),
    removeItem: (k: string) => void saved.delete(k),
  },
  fetch: async () => {
    throw new Error("the app has no server");
  },
});

test("in the app, a pause, a mark and a prayer's tick each arrange the phone's reminders again at once", async () => {
  const { IS_APP } = await import("@/lib/target");
  assert.equal(IS_APP, true);
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const { buildPlan } = await import("@/lib/notify-plan");
  const { getAppState, markPrayed, setAppHook, setPause, toggleDone, update } = await import("@/lib/store");
  const lib = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
  const place = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
  update((s) => ({ ...s, onboarded: true, setup: 99, settings: { ...DEFAULT_SETTINGS, deeds: ["salah", "quran"], place } }));

  // what local-notify.ts does on each call: build the plan from the state as it is now
  let runs = 0;
  let last: ReturnType<typeof buildPlan> | null = null;
  const now = new Date("2026-12-01T04:00:00Z"); // 10:00 in Dhaka
  setAppHook(() => {
    runs++;
    last = buildPlan(getAppState(), lib, now);
  });
  const prayers = () => last!.reminders.filter((r) => r.deed === "পাঁচ ওয়াক্ত নামাজ" && new Date(r.at) < new Date("2026-12-03T18:00:00Z"));

  setPause({ until: "2026-12-03", scope: "salah" }, "2026-12-01");
  assert.equal(runs, 1, "the pause: at once, not after the settings' sync delay");
  assert.equal(prayers().length, 0, "no prayer reminders through the 3rd");

  await toggleDone("2026-12-01", "quran");
  assert.equal(runs, 2);
  assert.ok(!last!.reminders.some((r) => r.deed === "প্রতিদিন কুরআন তিলাওয়াত" && new Date(r.at) < new Date("2026-12-01T18:00:00Z")));

  setPause(null, "2026-12-01");
  assert.equal(runs, 3);
  assert.ok(prayers().length > 0, "the prayers come back as soon as the pause is ended");

  await markPrayed("2026-12-01", "dhuhr");
  assert.equal(runs, 4, "the phone's 'আদায় করেছি' drops the follow-up at once");
  assert.ok(!last!.reminders.some((r) => /যোহরের ওয়াক্ত শেষ হতে/.test(r.title) && new Date(r.at) < new Date("2026-12-01T18:00:00Z")));
  await markPrayed("2026-12-01", "dhuhr");
  assert.equal(runs, 4, "already ticked: nothing to change");
});
