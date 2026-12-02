import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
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

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const london = { lat: 51.5072, lng: -0.1276, label: "London", tz: "Europe/London" };

/** A state as version 1.0.9 saved it: no `migrated`. */
function old(settings: Partial<Settings>): AppState {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    onboarded: true,
    setup: 2,
    settings: { ...DEFAULT_SETTINGS, deeds: ["salah"], ...settings },
    email: null,
    emailStatus: "none",
    push: true,
    tracks: {},
    bookmarks: [],
    lastRead: null,
    theme: "system",
    overlay: true,
    recite: false,
    speak: false,
  };
}

test("a saved state in Bangladesh still on the default Hijri date moves a day back, once", async () => {
  const { migrate } = await import("@/lib/store");
  const s = migrate({ ...old({ place: dhaka, hijriAdjust: 0 }), migrated: 0 });
  assert.equal(s.settings.hijriAdjust, -1);
  assert.equal(s.migrated, 1);
  // done once: a later choice of 0 stays
  const again = { ...s, settings: { ...s.settings, hijriAdjust: 0 } };
  assert.equal(migrate(again), again);
});

test("other saved states keep their Hijri date", async () => {
  const { migrate } = await import("@/lib/store");
  for (const [settings, adjust] of [
    [{ place: dhaka, hijriAdjust: 1 }, 1],
    [{ place: dhaka, hijriAdjust: -1 }, -1],
    [{ place: london, hijriAdjust: 0 }, 0],
    [{ place: null, hijriAdjust: 0 }, 0],
  ] as const) {
    const before = { ...old(settings), migrated: 0 };
    const s = migrate(before);
    assert.equal(s.settings.hijriAdjust, adjust);
    assert.equal(s.settings, before.settings, "the settings object is kept, so nothing is synced");
    assert.equal(s.migrated, 1);
  }
});

test("loading a 1.0.9 state applies the migration and saves it", async () => {
  saved.set("tazkirah:v1", JSON.stringify(old({ place: dhaka, hijriAdjust: 0 })));
  const { getAppState } = await import("@/lib/store");
  const s = getAppState();
  assert.equal(s.settings.hijriAdjust, -1);
  assert.equal(s.migrated, 1);
  assert.equal(s.onboarded, true);
  assert.deepEqual(s.settings.deeds, ["salah"]);
  const stored = JSON.parse(saved.get("tazkirah:v1") ?? "{}") as AppState;
  assert.equal(stored.settings.hijriAdjust, -1);
  assert.equal(stored.migrated, 1);
});
