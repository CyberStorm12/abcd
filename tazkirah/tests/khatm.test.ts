import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { AppState } from "@/lib/store";
import { PARAS, PARA_START, endAfter, khatmDay, khatmLine, khatmOf, markPara, newKhatm, ordinalBn, paceBn, parasBn, planDays, type Khatm } from "@/lib/khatm";
import { makeBackup, readBackup, restoredState } from "@/lib/backup";
import { addDays, parseYmd, ymdKey } from "@/lib/time";
import { listJuz } from "@/server/corpus";

// store.ts reads localStorage when the state is first asked for: a map stands in for it
const saved = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, String(v)),
    removeItem: (k: string) => void saved.delete(k),
  },
});

const TODAY = "2026-12-03";
const day = (n: number) => ymdKey(addDays(parseYmd(TODAY), n));
/** Each day's share of a plan read exactly as it says, from its first day to its last. */
function shares(k: Khatm): number[][] {
  const out: number[][] = [];
  let plan = k;
  for (let n = 0; !khatmDay(plan, day(n)).complete && n < 400; n++) {
    const today = khatmDay(plan, day(n)).today;
    out.push(today);
    for (const p of today) plan = markPara(plan, p, true, day(n));
  }
  return out;
}

test("each para begins where the corpus's juz table says", () => {
  const juz = listJuz();
  assert.equal(juz.length, PARAS);
  assert.deepEqual(
    PARA_START.map(([surah, ayah]) => [surah, ayah]),
    juz.map((j) => [j.start_surah, j.start_ayah]),
  );
});

test("30 days from para 1: a para a day, today's start, and the reading place of each", () => {
  const k = newKhatm(TODAY, endAfter(TODAY, 30));
  assert.deepEqual(k, { start: TODAY, end: "2027-01-01", from: 1, read: {} });
  const d = khatmDay(k, TODAY);
  assert.deepEqual(d, { done: 0, complete: false, today: [1], left: [1], next: 1, ends: "2027-01-01" });
  assert.equal(khatmLine(k, TODAY), "খতম: ০/৩০ পারা · আজ ১ম পারা");
  const all = shares(k);
  assert.equal(all.length, 30);
  assert.ok(all.every((t, i) => t.length === 1 && t[0] === i + 1));
});

test("60 days: a para over two days; one read in a day moves the next to the next day, not to today", () => {
  const k = newKhatm(TODAY, endAfter(TODAY, 60));
  assert.equal(planDays(k.start, k.end), 60);
  assert.equal(paceBn(1, 60), "এক পারা ২ দিনে");
  assert.deepEqual(khatmDay(k, day(1)).today, [1], "the second day goes on with the first para");
  const read = markPara(k, 1, true, TODAY);
  const now = khatmDay(read, TODAY);
  assert.deepEqual([now.today, now.left, now.next], [[1], [], 2], "today's para is read; the next waits");
  assert.equal(khatmLine(read, TODAY), "খতম: ১/৩০ পারা · আজকের অংশ পড়া হয়েছে");
  assert.deepEqual(khatmDay(read, day(1)).today, [2]);
  // half a para a day, each marked as it is finished: every para over two days, done on the 60th
  let half = k;
  for (let n = 0; n < 60; n++) {
    assert.deepEqual(khatmDay(half, day(n)).today, [Math.floor(n / 2) + 1], `day ${n + 1}`);
    if (n % 2) half = markPara(half, Math.floor(n / 2) + 1, true, day(n));
  }
  assert.ok(khatmDay(half, day(59)).complete);
  // whoever reads the whole para shown each day is done in 30
  assert.equal(shares(k).length, 30);
});

test("by a date: the plan's paras spread evenly over its days, whole paras, finishing on its last day", () => {
  // 30 paras in 20 days: one and two in turn
  const k = newKhatm(TODAY, day(19));
  assert.equal(paceBn(1, 20), "প্রতিদিন ১ বা ২ পারা");
  const all = shares(k);
  assert.equal(all.length, 20);
  assert.deepEqual(all.slice(0, 4), [[1], [2, 3], [4], [5, 6]]);
  assert.equal(all.flat().length, 30);
  assert.equal(khatmLine(k, TODAY), "খতম: ০/৩০ পারা · আজ ১ম পারা");
  assert.equal(khatmLine(k, day(1)), "খতম: ০/৩০ পারা · আজ ১ম ও ২য় পারা", "nothing read on the first day: no more today than the plan's share");
  // 30 in 10: three a day
  const quick = newKhatm(TODAY, day(9));
  assert.equal(paceBn(1, 10), "প্রতিদিন ৩ পারা");
  assert.equal(khatmLine(quick, TODAY), "খতম: ০/৩০ পারা · আজ ১ম থেকে ৩য় পারা");
  assert.deepEqual(shares(quick).map((t) => t.length), Array(10).fill(3));
  // all of it today
  assert.deepEqual(khatmDay(newKhatm(TODAY, TODAY), TODAY).today.length, 30);
  assert.equal(paceBn(1, 1), "প্রতিদিন ৩০ পারা");
});

test("from a chosen para: the ones before it count as read, and the plan is the rest", () => {
  const k = newKhatm(TODAY, endAfter(TODAY, 18), 13);
  assert.deepEqual(Object.keys(k.read).map(Number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.ok(Object.values(k.read).every((d) => d === day(-1)), "read before the plan began");
  assert.equal(paceBn(13, 18), "প্রতিদিন ১ পারা");
  const d = khatmDay(k, TODAY);
  assert.deepEqual([d.done, d.today, d.next], [12, [13], 13]);
  assert.equal(khatmLine(k, TODAY), "খতম: ১২/৩০ পারা · আজ ১৩তম পারা");
  assert.equal(shares(k).length, 18);
  // one of them unmarked: it is what comes next
  const again = markPara(k, 5, false, TODAY);
  assert.deepEqual(khatmDay(again, TODAY).today, [5]);
  // the earlier paras and a slower pace
  assert.equal(paceBn(13, 30), "এক পারা প্রায় ২ দিনে");
  assert.equal(paceBn(6, 30), "প্রতিদিন প্রায় ১ পারা");
});

test("behind or ahead: only what comes next, at the same pace, with no count of days missed", () => {
  const k = newKhatm(TODAY, endAfter(TODAY, 30));
  // nothing read for ten days: still one para, the first
  const late = khatmDay(k, day(10));
  assert.deepEqual([late.today, late.left], [[1], [1]]);
  assert.equal(khatmLine(k, day(10)), "খতম: ০/৩০ পারা · আজ ১ম পারা");
  // past the last day: the same, and the date is no longer shown
  const after = khatmDay(k, day(45));
  assert.deepEqual([after.today, after.ends], [[1], null]);
  assert.equal(khatmDay(k, day(29)).ends, "2027-01-01", "the last day itself still shows it");
  // read ahead yesterday: today's starts after it
  let ahead = markPara(k, 1, true, TODAY);
  ahead = markPara(ahead, 2, true, TODAY);
  assert.deepEqual(khatmDay(ahead, day(1)).today, [3]);
  // out of order: the first not read before today
  const skip = markPara(k, 2, true, TODAY);
  assert.deepEqual(khatmDay(skip, day(1)).today, [1]);
  assert.deepEqual(khatmDay(skip, day(1)).next, 1);
});

test("a para's mark taken back, and a khatm complete", () => {
  let k = newKhatm(TODAY, endAfter(TODAY, 30), 30);
  assert.equal(khatmDay(k, TODAY).done, 29);
  k = markPara(k, 30, true, TODAY);
  const done = khatmDay(k, TODAY);
  assert.deepEqual([done.complete, done.done, done.left, done.next], [true, 30, [], null]);
  assert.equal(khatmLine(k, TODAY), null, "the home's line is for a plan going on");
  k = markPara(k, 30, false, TODAY);
  assert.equal(khatmDay(k, TODAY).complete, false);
  assert.equal(khatmLine(k, TODAY), "খতম: ২৯/৩০ পারা · আজ ৩০তম পারা");
  // a mark again on the same para keeps its first day; one that isn't a para changes nothing
  const once = markPara(newKhatm(TODAY, day(29)), 4, true, TODAY);
  assert.equal(markPara(once, 4, true, day(3)), once);
  assert.equal(markPara(once, 31, true, TODAY), once);
  assert.equal(markPara(once, 0, true, TODAY), once);
  assert.equal(khatmLine(null, TODAY), null);
});

test("the paras named as a sentence names them", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 10, 11, 13, 30].map(ordinalBn), ["১ম", "২য়", "৩য়", "৪র্থ", "৫ম", "৬ষ্ঠ", "১০ম", "১১তম", "১৩তম", "৩০তম"]);
  assert.equal(parasBn([13]), "১৩তম");
  assert.equal(parasBn([13, 14]), "১৩তম ও ১৪তম");
  assert.equal(parasBn([13, 14, 15]), "১৩তম থেকে ১৫তম");
  assert.equal(parasBn([2, 5, 9]), "২য়, ৫ম ও ৯ম");
  assert.equal(parasBn([]), "");
});

test("a plan as kept is read back as it is; anything else is no plan, or loses what isn't one", () => {
  const k = markPara(newKhatm(TODAY, endAfter(TODAY, 30), 3), 3, true, TODAY);
  assert.deepEqual(khatmOf(JSON.parse(JSON.stringify(k))), k);
  for (const bad of [null, undefined, 3, "x", [], {}, { start: TODAY }, { start: TODAY, end: "2026-12-02" }, { start: "2026-02-30", end: TODAY }]) {
    assert.equal(khatmOf(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(
    khatmOf({ start: TODAY, end: TODAY, from: 99, read: { "1": TODAY, "07": TODAY, "31": TODAY, "0": TODAY, x: TODAY, "2": "yesterday", "3": 5 } }),
    { start: TODAY, end: TODAY, from: 1, read: { "1": TODAY, "7": TODAY } },
  );
  assert.deepEqual(khatmOf({ start: TODAY, end: TODAY, read: [1, 2] }), { start: TODAY, end: TODAY, from: 1, read: {} });
  // a new plan never ends before it begins
  assert.equal(newKhatm(TODAY, "2026-11-01").end, TODAY);
});

test("the store: none in a new or older state, started, marked, taken back and ended, kept on the device", async () => {
  const older: AppState = {
    id: "00000000-0000-4000-8000-000000000000",
    onboarded: true,
    setup: 2,
    settings: { ...DEFAULT_SETTINGS, deeds: ["salah"] },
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
    migrated: 1,
  };
  saved.set("tazkirah:v1", JSON.stringify(older));
  const { getAppState, startKhatm, markKhatm, endKhatm, migrate, filled } = await import("@/lib/store");
  assert.equal(getAppState().khatm, null, "load fills in no plan");
  assert.equal(filled({}).khatm, null, "a new state has none");
  assert.equal(migrate(getAppState()), getAppState(), "nothing to migrate");

  startKhatm(newKhatm(TODAY, endAfter(TODAY, 30), 13));
  markKhatm(13, true, TODAY);
  assert.equal(khatmLine(khatmOf(getAppState().khatm), TODAY), "খতম: ১৩/৩০ পারা · আজকের অংশ পড়া হয়েছে");
  assert.equal(khatmOf(JSON.parse(saved.get("tazkirah:v1")!).khatm)?.read["13"], TODAY, "saved");
  markKhatm(13, false, TODAY);
  assert.equal(khatmOf(getAppState().khatm)?.read["13"], undefined);
  endKhatm();
  assert.equal(getAppState().khatm, null);
  // with no plan, a mark changes nothing
  markKhatm(5, true, TODAY);
  assert.equal(getAppState().khatm, null);
});

test("the backup keeps the plan and its marks, and reads a broken one as none", async () => {
  const { getAppState, startKhatm, markKhatm } = await import("@/lib/store");
  startKhatm(newKhatm(TODAY, endAfter(TODAY, 60)));
  markKhatm(1, true, TODAY);
  const s = getAppState();
  const r = readBackup(makeBackup(s, new Date("2026-12-03T10:00:00Z")));
  assert.ok(r.ok);
  assert.deepEqual(r.backup.state.khatm, s.khatm);
  const here: AppState = { ...s, khatm: null };
  assert.deepEqual(restoredState(here, r.backup).khatm, s.khatm, "restored on another phone");

  const file = (khatm: unknown) =>
    JSON.stringify({ app: "tazkirah", format: 1, date: "2026-12-03T10:00:00.000Z", state: { settings: { deeds: ["salah"] }, khatm } });
  const broken = readBackup(file({ start: "someday", end: TODAY, read: {} }));
  assert.ok(broken.ok);
  assert.equal(broken.backup.state.khatm, null);
  const trimmed = readBackup(file({ start: TODAY, end: day(29), from: 1, read: { "2": TODAY, "40": TODAY } }));
  assert.ok(trimmed.ok);
  assert.deepEqual(trimmed.backup.state.khatm, { start: TODAY, end: day(29), from: 1, read: { "2": TODAY } });
  // a backup from before the plan existed: the restored state has none, as a new one
  const none = readBackup(JSON.stringify({ app: "tazkirah", format: 1, date: "2026-12-03T10:00:00.000Z", state: { settings: { deeds: ["salah"] } } }));
  assert.ok(none.ok);
  assert.equal(restoredState(s, none.backup).khatm, null);
});
