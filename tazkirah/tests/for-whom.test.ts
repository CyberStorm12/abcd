import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { AppState } from "@/lib/store";
import { PARENT_PRESET, applyForWhom, forWhomOf, presetWasOf } from "@/lib/for-whom";
import { restored, settingsChange } from "@/lib/undo";

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };

/** Someone's own phone, set up as they like it. */
function mine(): AppState {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    onboarded: false,
    setup: 0,
    settings: { ...DEFAULT_SETTINGS, place: dhaka, deeds: ["salah", "jumuah", "ramadan"], tone: "warning", bnScale: 1, arScale: 1.1 },
    email: null,
    emailStatus: "none",
    push: true,
    tracks: {},
    bookmarks: [],
    lastRead: null,
    theme: "dark",
    overlay: true,
    recite: false,
    speak: false,
    screen: "all",
    migrated: 1,
  };
}

test("মা-বাবার জন্য: larger text, the light theme, gentle reminders; in the app the prayers over the whole screen, named and recited", () => {
  const before = mine();
  const s = applyForWhom(before, "parent", true);
  assert.equal(s.forWhom, "parent");
  assert.equal(s.settings.bnScale, 1.3);
  assert.equal(s.settings.arScale, 1.3);
  assert.equal(s.settings.tone, "virtue");
  assert.equal(s.theme, "light");
  assert.equal(s.screen, "salah");
  assert.equal(s.overlay, true);
  assert.equal(s.sayTitle, "first");
  assert.equal(s.recite, true);
  // the deeds stay the person's own; nothing that changes the phone's sound comes on by itself
  assert.deepEqual(s.settings.deeds, before.settings.deeds);
  assert.equal(s.alarm, undefined);
  assert.equal(s.quiet, undefined);
  assert.equal(s.loud, undefined);
  assert.equal(s.speak, false);
  // the preset's values are within the reading sliders' range (amal.tsx: 0.9–1.6 and 0.8–1.6)
  assert.ok(PARENT_PRESET.bnScale >= 0.9 && PARENT_PRESET.bnScale <= 1.6);
  assert.ok(PARENT_PRESET.arScale > 1 && PARENT_PRESET.arScale <= 1.6);
  // what it replaced is kept, and the state given is left as it was
  assert.deepEqual(s.presetWas, { bnScale: 1, arScale: 1.1, tone: "warning", theme: "dark", screen: "all", overlay: true, sayTitle: null, recite: false });
  assert.equal(before.forWhom, undefined);
  assert.equal(before.settings.bnScale, 1);
});

test("নিজের জন্য again puts back what the preset changed", () => {
  const before = mine();
  const back = applyForWhom(applyForWhom(before, "parent", true), "self", true);
  assert.equal(back.forWhom, "self");
  assert.equal(back.presetWas, undefined);
  assert.deepEqual(back.settings, before.settings);
  assert.equal(back.theme, "dark");
  assert.equal(back.screen, "all");
  assert.equal(back.overlay, true);
  assert.equal(back.sayTitle, undefined);
  assert.equal(back.recite, false);
});

test("a part changed by hand after the preset stays when নিজের জন্য is chosen again", () => {
  const parent = applyForWhom(mine(), "parent", true);
  const changed: AppState = { ...parent, settings: { ...parent.settings, bnScale: 1.5, tone: "both" }, theme: "system", recite: false };
  const back = applyForWhom(changed, "self", true);
  assert.equal(back.settings.bnScale, 1.5);
  assert.equal(back.settings.tone, "both");
  assert.equal(back.theme, "system");
  assert.equal(back.recite, false);
  // the parts left as the preset set them go back
  assert.equal(back.settings.arScale, 1.1);
  assert.equal(back.screen, "all");
  assert.equal(back.sayTitle, undefined);
  // a slider's value read back a hair off the preset's still counts as the preset's
  const near: AppState = { ...parent, settings: { ...parent.settings, bnScale: 1.3000000000000003 } };
  assert.equal(applyForWhom(near, "self", true).settings.bnScale, 1);
});

test("on the website only the text, the theme and the tone change", () => {
  const before = mine();
  const s = applyForWhom(before, "parent", false);
  assert.equal(s.settings.bnScale, 1.3);
  assert.equal(s.theme, "light");
  assert.equal(s.screen, "all");
  assert.equal(s.sayTitle, undefined);
  assert.equal(s.recite, false);
  assert.deepEqual(s.presetWas, { bnScale: 1, arScale: 1.1, tone: "warning", theme: "dark" });
  const back = applyForWhom(s, "self", false);
  assert.deepEqual(back.settings, before.settings);
  assert.equal(back.theme, "dark");
  assert.equal(back.screen, "all");
});

test("choosing what is already chosen changes nothing", () => {
  const s = mine();
  assert.equal(applyForWhom(s, "self", true), s, "a state without the choice is নিজের জন্য");
  const parent = applyForWhom(s, "parent", true);
  assert.equal(applyForWhom(parent, "parent", true), parent);
});

test("the choice and its snapshot as saved: only what is valid", () => {
  assert.equal(forWhomOf("parent"), "parent");
  for (const v of ["self", undefined, null, "boss", 1]) assert.equal(forWhomOf(v), "self");
  assert.deepEqual(presetWasOf(null), {});
  assert.deepEqual(presetWasOf({ bnScale: 7, arScale: 0.1, tone: "loud", theme: "dark", screen: "half", overlay: "no", sayTitle: 3, recite: true }), {
    bnScale: 1.6,
    arScale: 0.8,
    theme: "dark",
    screen: null,
    sayTitle: null,
    recite: true,
  });
});

test("the undo bar takes the whole preset back in one", () => {
  const before = mine();
  const after = applyForWhom(before, "parent", true);
  const undo = settingsChange(before, after);
  assert.ok(undo);
  for (const k of ["settings.bnScale", "settings.arScale", "settings.tone", "theme", "screen", "sayTitle", "recite", "forWhom"]) assert.ok(k in undo.before, k);
  const back = restored(after, undo);
  assert.deepEqual(back.settings, before.settings);
  assert.equal(back.theme, before.theme);
  assert.equal(back.screen, before.screen);
  assert.equal(back.sayTitle, before.sayTitle);
  assert.equal(back.recite, before.recite);
  assert.equal(back.forWhom, undefined);
  assert.equal(back.presetWas, undefined);
});
