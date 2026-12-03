/**
 * Spoken replies to the sheet's own question (src/lib/voice/replies.ts): the choices it shows can be said ("তিন
 * দিন" to how many days, "আঠারো" or "প্রথমটা" or "কাহফ" to আল-কাহফ or ক্বাফ, "হ্যাঁ" to the one thing offered),
 * and a question about a change can be answered with the change's own way ("বন্ধ রাখো" to a pause is a yes,
 * "চালু রাখো" a no). Anything more is left to understand(), and a হ্যাঁ said with the other way does nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { intentLabel } from "@/lib/voice/plan";
import { answerSaid, choiceSaid, wayOf, type Way } from "@/lib/voice/replies";
import type { Choice, Effect, HeardAlt, Intent, UnderstandContext } from "@/lib/voice/types";

const ctx: UnderstandContext = { lang: "bn", page: "home", surah: null, pending: false };
const once = (text: string): HeardAlt[] => [{ text, confidence: null }];
const offered = (...intents: Intent[]): Choice[] => intents.map((intent) => ({ label: intentLabel(intent, "bn"), intent }));
const pause = (days: number, scope: "salah" | "all" = "salah"): Intent => ({ id: "reminders.pause", days, scope });
const listen = (surah: number): Intent => ({ id: "quran.listen", surah, ayah: null });

/** The days the voice offers for a pause (plan.ts PAUSE_DAYS). */
const DAYS = offered(...[1, 3, 5, 7, 10].map((d) => pause(d)));
/** "সূরা কাফ শোনাও": আল-কাহফ or ক্বাফ. */
const KAHF_OR_QAF = offered(listen(18), listen(50));

test("how many days, said: a count, a week, the place among them, or a count not offered (then asked about)", () => {
  const cases: [string, Intent | null][] = [
    ["তিন দিন", pause(3)],
    ["৩ দিন", pause(3)],
    ["তিন", pause(3)],
    ["হ্যাঁ তিন দিন", pause(3)],
    ["তিন দিন বন্ধ রাখো", pause(3)],
    ["এক সপ্তাহ", pause(7)],
    ["সাত দিনের জন্য", pause(7)],
    ["আজকের জন্য", pause(1)],
    ["দ্বিতীয়টা", pause(3)],
    ["দুই দিন", pause(2)],
    ["3 days", pause(3)],
    ["for three days", pause(3)],
    // more than a count of days: understood afresh ("সব" changes what is paused)
    ["তিন দিন সব রিমাইন্ডার বন্ধ রাখো", null],
    ["আসর কখন", null],
  ];
  for (const [said, want] of cases) assert.deepEqual(choiceSaid(once(said), DAYS, ctx), want, said);
  // the question's own scope is kept
  assert.deepEqual(choiceSaid(once("পাঁচ দিন"), offered(...[1, 3, 5].map((d) => pause(d, "all"))), ctx), pause(5, "all"));
});

test("one of close surahs, said: its number, its place, or its name said clearly", () => {
  const cases: [string, Intent | null][] = [
    ["আঠারো", listen(18)],
    ["১৮", listen(18)],
    ["সূরা আঠারো", listen(18)],
    ["পঞ্চাশ", listen(50)],
    ["প্রথমটা", listen(18)],
    ["দ্বিতীয়টা", listen(50)],
    ["শেষেরটা", listen(50)],
    ["the first one", listen(18)],
    ["কাহফ", listen(18)],
    ["সূরা কাহফ", listen(18)],
    // the name heard the same way again fits both: still asked
    ["ক্বাফ", null],
    ["আঠারো না", null],
    // a number that is neither
    ["উনিশ", null],
  ];
  for (const [said, want] of cases) assert.deepEqual(choiceSaid(once(said), KAHF_OR_QAF, ctx), want, said);
});

test("none of them is a cancel; one thing offered takes a হ্যাঁ", () => {
  assert.deepEqual(choiceSaid(once("না"), DAYS, ctx), { id: "cancel" });
  assert.deepEqual(choiceSaid(once("কোনোটাই না"), KAHF_OR_QAF, ctx), { id: "cancel" });
  const tick = offered({ id: "prayer.tick", prayer: "asr" });
  for (const said of ["হ্যাঁ", "জি", "ঠিক আছে", "আসর পড়েছি"]) assert.deepEqual(choiceSaid(once(said), tick, ctx), { id: "prayer.tick", prayer: "asr" }, said);
  for (const said of ["আসর পড়িনি", "হ্যাঁ আসর কখন"]) assert.equal(choiceSaid(once(said), tick, ctx), null, said);
  // a হ্যাঁ picks nothing among two
  assert.equal(choiceSaid(once("হ্যাঁ"), KAHF_OR_QAF, ctx), null);
});

test("the versions heard further down can only make a spoken choice unclear", () => {
  const two: HeardAlt[] = [
    { text: "আঠারো", confidence: 0.6 },
    { text: "পঞ্চাশ", confidence: 0.3 },
  ];
  assert.equal(choiceSaid(two, KAHF_OR_QAF, ctx), null);
  const noise: HeardAlt[] = [
    { text: "আটারা", confidence: 0.5 },
    { text: "আঠারো", confidence: 0.4 },
  ];
  assert.deepEqual(choiceSaid(noise, KAHF_OR_QAF, ctx), listen(18));
  assert.equal(choiceSaid([], KAHF_OR_QAF, ctx), null);
  assert.equal(choiceSaid(once("তিন দিন"), [], ctx), null);
});

const PAUSE: Effect = { kind: "pause", pause: { until: "2026-12-05", scope: "salah" }, today: "2026-12-03", day: "2026-12-03" };
const RESUME: Effect = { kind: "pause", pause: null, today: "2026-12-03", day: "2026-12-03" };
const ON_NOW = ["salah", "adhkar"];

test("which way the change asked about goes", () => {
  assert.equal(wayOf(PAUSE, ON_NOW), "off");
  assert.equal(wayOf(RESUME, ON_NOW), "on");
  assert.equal(wayOf({ kind: "settings", patch: { deeds: [...ON_NOW, "tahajjud"] } }, ON_NOW), "on");
  assert.equal(wayOf({ kind: "settings", patch: { deeds: ["salah"] } }, ON_NOW), "off");
  assert.equal(wayOf({ kind: "settings", patch: { bnScale: 1.2 } }, ON_NOW), null);
  assert.equal(wayOf({ kind: "theme", theme: "dark" }, ON_NOW), null);
});

test("a question answered with the change's own way: the same way is a yes, the other a no", () => {
  const ask = (said: string, way: Way | null) => answerSaid(once(said), way);
  // "৫ ডিসেম্বর পর্যন্ত বন্ধ থাকবে। ঠিক আছে?"
  for (const said of ["বন্ধ রাখো", "বন্ধ করো", "বন্ধ", "একটু বন্ধ রাখো", "হ্যাঁ বন্ধ রাখুন", "turn them off"]) assert.equal(ask(said, "off"), "yes", said);
  for (const said of ["চালু রাখো", "চালু করো", "keep them on"]) assert.equal(ask(said, "off"), "no", said);
  // "তাহাজ্জুদের রিমাইন্ডার চালু করব?", "খতম শুরু করব?"
  for (const said of ["চালু করো", "চালু রাখো", "শুরু করো", "হ্যাঁ শুরু করুন"]) assert.equal(ask(said, "on"), "yes", said);
  for (const said of ["বন্ধ করো", "বন্ধ রাখো"]) assert.equal(ask(said, "on"), "no", said);
  // a হ্যাঁ with the other way: nothing is done
  assert.equal(ask("হ্যাঁ বন্ধ রাখুন", "on"), "unclear");
  // a না, more words, or no way said: understand() weighs it
  for (const said of ["বন্ধ করো না", "না বন্ধ রাখো", "সব বন্ধ রাখো", "হ্যাঁ", "আসর কখন"]) assert.equal(ask(said, "off"), null, said);
  // a change with no way (a theme): only হ্যাঁ and না answer it
  assert.equal(ask("বন্ধ রাখো", null), null);
  // the next versions heard the other way
  const torn: HeardAlt[] = [
    { text: "বন্ধ রাখো", confidence: 0.6 },
    { text: "চালু রাখো", confidence: 0.3 },
  ];
  assert.equal(answerSaid(torn, "off"), "unclear");
});
