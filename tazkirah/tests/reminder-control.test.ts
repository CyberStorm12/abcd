import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { PrayerName } from "@/content/deeds";
import type { Library } from "@/content/library-types";
import { DEFAULT_SETTINGS, dateKey, sanitizeSettings, type Settings } from "@/lib/settings";
import { DONE_DEEDS, PRAYER_DEEDS, doneKey, isDone, isDoneKey, isPaused, occurrencesOn, typicalDay } from "@/lib/schedule";
import { buildPlan, coversScreen, notificationId, screenChoice, testReminder, type PlanState } from "@/lib/notify-plan";
import { parseYmd } from "@/lib/time";
import { activePause, dayMonthBn, localToday, pauseLine, pauseUntil } from "@/lib/pause";
import { pausedDaysAfter, pausedOn } from "@/lib/store";
import { doneDay, markOnOpen } from "@/components/client-bits";
import { reminderUrl } from "@/lib/message";
import { weekCount, weekDayLabel } from "@/components/today";
import { deedCostLine } from "@/components/settings-parts";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const toronto = { lat: 43.6532, lng: -79.3832, label: "Toronto", tz: "America/Toronto" };
const settings = (s: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, place: dhaka, ...s });
const state = (s: Partial<Settings>, rest: Partial<PlanState> = {}): PlanState => ({
  settings: settings(s),
  tracks: {},
  overlay: true,
  recite: false,
  speak: false,
  ...rest,
});
const dhakaDay = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(at));
/** 10:00 on Tuesday 1 December 2026 in Dhaka. */
const NOW = new Date("2026-12-01T04:00:00Z");
const D1 = { y: 2026, m: 12, d: 1 };
const deedsOn = (s: Settings, ymd = D1) => new Set(occurrencesOn(s, ymd).map((o) => o.deedId));

/* ───────────── ২. the pause ───────────── */

test("the pause is a settings field: a real last day, the prayers' or all, null by default", () => {
  assert.equal(DEFAULT_SETTINGS.pause, null);
  assert.equal(sanitizeSettings({}).pause, null);
  assert.deepEqual(sanitizeSettings({ pause: { until: "2026-12-07", scope: "salah" } }).pause, { until: "2026-12-07", scope: "salah" });
  assert.deepEqual(sanitizeSettings({ pause: { until: "2026-12-07", scope: "all" } }).pause, { until: "2026-12-07", scope: "all" });
  // anything but the prayers' is all; extra fields are dropped
  assert.deepEqual(sanitizeSettings({ pause: { until: "2026-12-07", scope: "x", why: "?" } }).pause, { until: "2026-12-07", scope: "all" });
  for (const bad of [{ until: "2027-02-30" }, { until: "0001-01-01" }, { until: "2026-12-7" }, { until: 20261207 }, { scope: "all" }, "2026-12-07", []]) {
    assert.equal(sanitizeSettings({ pause: bad }).pause, null, JSON.stringify(bad));
  }
  assert.equal(dateKey("2028-02-29"), "2028-02-29");
  assert.equal(dateKey("2027-02-29"), null);
});

test("paused deeds have no reminders through the last day, the day after they come back", () => {
  const deeds = ["salah", "jamaah", "quran", "adhkar"];
  const salah = settings({ deeds, pause: { until: "2026-12-03", scope: "salah" } });
  for (const d of [1, 2, 3]) {
    const on = deedsOn(salah, { y: 2026, m: 12, d });
    assert.ok(!on.has("salah") && !on.has("jamaah"), `the prayers' are paused on the ${d}th`);
    assert.ok(on.has("quran") && on.has("adhkar"), `the rest come on the ${d}th`);
  }
  assert.deepEqual(deedsOn(salah, { y: 2026, m: 12, d: 4 }), new Set(deeds), "back on the 4th");
  // the follow-ups go with salah
  assert.ok(!occurrencesOn(salah, D1).some((o) => o.kind === "followup"));
  assert.equal(occurrencesOn(salah, { y: 2026, m: 12, d: 4 }).filter((o) => o.kind === "followup").length, 5);

  const all = settings({ deeds, pause: { until: "2026-12-03", scope: "all" } });
  assert.deepEqual(occurrencesOn(all, { y: 2026, m: 12, d: 3 }), []);
  assert.equal(occurrencesOn(all, { y: 2026, m: 12, d: 4 }).length, occurrencesOn(settings({ deeds }), { y: 2026, m: 12, d: 4 }).length);
  // a pause whose last day is past changes nothing
  const over = settings({ deeds, pause: { until: "2026-11-30", scope: "all" } });
  assert.deepEqual(occurrencesOn(over, D1), occurrencesOn(settings({ deeds }), D1));
});

test("Jumu'ah is one of the prayers' reminders; a Friday's sadaqah is not", () => {
  const friday = { y: 2026, m: 12, d: 4 };
  const s = settings({ deeds: ["jumuah", "sadaqah"], pause: { until: "2026-12-04", scope: "salah" } });
  assert.deepEqual(deedsOn(s, friday), new Set(["sadaqah"]));
  assert.ok(PRAYER_DEEDS.has("salah") && PRAYER_DEEDS.has("jamaah") && PRAYER_DEEDS.has("jumuah") && !PRAYER_DEEDS.has("tahajjud"));
  assert.equal(isPaused({ pause: null }, "salah", "2026-12-01"), false);
  assert.equal(isPaused({}, "salah", "2026-12-01"), false, "a state saved before the pause");
});

test("a night's reminder after midnight goes with its own day: Isha's follow-up of the last paused day stays away", () => {
  const s = settings({ deeds: ["salah"], method: "isna", place: toronto, pause: { until: "2027-03-14", scope: "salah" } });
  // 14 March 2027 in Toronto: Isha's follow-up comes at 00:27 on the 15th
  assert.ok(!occurrencesOn(s, { y: 2027, m: 3, d: 14 }).some((o) => o.kind === "followup"));
  const next = occurrencesOn(s, { y: 2027, m: 3, d: 15 });
  assert.ok(next.some((o) => o.prayer === "fajr" && o.kind === "main"), "the 15th's Fajr comes");
  // the phone's plan made at 00:05 on the 15th holds nothing of the 14th, and all of the 15th
  const now = new Date("2027-03-15T04:05:00Z");
  const plan = buildPlan({ settings: s, tracks: {}, overlay: true, recite: false, speak: false }, lib, now).reminders;
  assert.ok(!plan.some((r) => r.url.includes("day=2027-03-14")));
  assert.ok(plan.some((r) => r.id === notificationId("2027-03-15|salah|fajr|main")));
});

test("the phone's plan leaves paused deeds out until the pause ends, and holds them after", () => {
  const pause = { until: pauseUntil("2026-12-01", 3), scope: "salah" as const };
  assert.equal(pause.until, "2026-12-03");
  const { reminders } = buildPlan(state({ deeds: ["salah", "quran"], pause }), lib, NOW);
  const salahDays = new Set(reminders.filter((r) => r.deed === "পাঁচ ওয়াক্ত নামাজ").map((r) => dhakaDay(r.at)));
  const quranDays = new Set(reminders.filter((r) => r.deed === "প্রতিদিন কুরআন তিলাওয়াত").map((r) => dhakaDay(r.at)));
  assert.ok(!salahDays.has("2026-12-01") && !salahDays.has("2026-12-03"));
  assert.ok(salahDays.has("2026-12-04"), "the prayers come back by themselves");
  assert.ok(quranDays.has("2026-12-01") && quranDays.has("2026-12-02"), "the other deeds go on");
  // everything paused: the plan starts after the pause, with the same end
  const all = buildPlan(state({ deeds: ["salah", "quran"], pause: { ...pause, scope: "all" } }), lib, NOW);
  assert.ok(all.reminders.every((r) => dhakaDay(r.at) >= "2026-12-04"));
  assert.equal(all.until, buildPlan(state({ deeds: ["salah", "quran"] }), lib, NOW).until);
});

test("the pause's words and days: neutral, today included", () => {
  assert.equal(pauseUntil("2026-12-01", 1), "2026-12-01", "১ দিন is today");
  assert.equal(pauseUntil("2026-12-30", 5), "2027-01-03");
  assert.equal(dayMonthBn("2026-12-07"), "৭ ডিসেম্বর");
  assert.equal(pauseLine({ until: "2026-12-07", scope: "all" }), "বিরতি চলছে — ৭ ডিসেম্বর পর্যন্ত");
  assert.equal(pauseLine({ until: "2026-12-07", scope: "salah" }), "বিরতি চলছে (শুধু নামাজের) — ৭ ডিসেম্বর পর্যন্ত");
  assert.deepEqual(activePause({ until: "2026-12-01", scope: "all" }, "2026-12-01"), { until: "2026-12-01", scope: "all" });
  assert.equal(activePause({ until: "2026-11-30", scope: "all" }, "2026-12-01"), null);
  // 23:30 on 1 December in Dhaka is still the 1st there, the 2nd nowhere near
  assert.equal(localToday(settings(), new Date("2026-12-01T17:30:00Z")), "2026-12-01");
  assert.equal(localToday(settings(), new Date("2026-12-01T18:30:00Z")), "2026-12-02");
});

test("the paused days are noted for the week strip: from the day a pause began to its end, or to the day it was ended on", () => {
  const p = (until: string) => ({ until, scope: "salah" as const });
  const started = pausedDaysAfter(undefined, p("2026-12-07"), "2026-12-01");
  assert.deepEqual(started, [{ from: "2026-12-01", until: "2026-12-07" }]);
  // made longer, or the scope changed: from when it began
  assert.deepEqual(pausedDaysAfter(started, p("2026-12-10"), "2026-12-03"), [{ from: "2026-12-01", until: "2026-12-10" }]);
  // ended on the 4th: the 4th had a pause in it too
  assert.deepEqual(pausedDaysAfter(started, null, "2026-12-04"), [{ from: "2026-12-01", until: "2026-12-04" }]);
  // ended the day it began: that day was paused
  assert.deepEqual(pausedDaysAfter(started, null, "2026-12-01"), [{ from: "2026-12-01", until: "2026-12-01" }]);
  // the days are prayer days: begun or ended before Fajr, on the day before
  assert.deepEqual(pausedDaysAfter(undefined, p("2026-12-07"), "2026-12-02", "2026-12-01"), started);
  assert.deepEqual(pausedDaysAfter(started, null, "2026-12-04", "2026-12-03"), [{ from: "2026-12-01", until: "2026-12-03" }]);
  // a new pause after one that ran its course
  const two = pausedDaysAfter([{ from: "2026-11-20", until: "2026-11-22" }], p("2026-12-02"), "2026-12-01");
  assert.deepEqual(two, [
    { from: "2026-11-20", until: "2026-11-22" },
    { from: "2026-12-01", until: "2026-12-02" },
  ]);
  // two weeks are kept
  assert.deepEqual(pausedDaysAfter(two, null, "2026-12-10"), [{ from: "2026-12-01", until: "2026-12-02" }]);

  const app = { settings: settings({ pause: p("2026-12-07") }), pauses: [{ from: "2026-11-28", until: "2026-11-29" }] };
  assert.equal(pausedOn(app, "2026-11-28", "2026-12-01"), true);
  assert.equal(pausedOn(app, "2026-11-30", "2026-12-01"), false);
  assert.equal(pausedOn(app, "2026-12-01", "2026-12-01"), true, "today, while a pause goes on");
  assert.equal(pausedOn({ settings: settings(), pauses: undefined }, "2026-12-01", "2026-12-01"), false);
});

test("a paused day is never counted as missed in the week strip", () => {
  const days = ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"];
  const ticks: Record<string, PrayerName[]> = { "2026-11-25": ["fajr", "dhuhr"], "2026-11-29": ["fajr"] };
  const doneOn = (d: string) => ticks[d] ?? [];
  assert.deepEqual(weekCount(days, doneOn, () => false), { done: 3, of: 35 });
  // the 28th–30th paused: their prayers count only if ticked
  const paused = (d: string) => d >= "2026-11-28" && d <= "2026-11-30";
  assert.deepEqual(weekCount(days, doneOn, paused), { done: 3, of: 21 });
  assert.equal(weekDayLabel(parseYmd("2026-11-29"), ["fajr"], true), "রবিবার: রিমাইন্ডার বিরতি; আদায়: ফজর");
  assert.equal(weekDayLabel(parseYmd("2026-11-25"), ["fajr", "dhuhr"], false), "বুধবার: ২/৫ ওয়াক্ত (ফজর, যোহর)");
});

/* ───────────── ৪. which reminders cover the screen ───────────── */

test("the full-screen choice: a state from before it keeps what `overlay` said", () => {
  assert.equal(screenChoice({ overlay: true }), "all");
  assert.equal(screenChoice({ overlay: false }), "off");
  assert.equal(screenChoice({}), "all", "a new install: all, as before");
  assert.equal(screenChoice({ overlay: true, screen: "salah" }), "salah");
  assert.equal(screenChoice({ overlay: false, screen: "all" }), "all", "the choice wins once made");
  assert.equal(screenChoice({ overlay: false, screen: "bogus" }), "off");
  for (const d of ["salah", "jamaah", "jumuah"]) assert.equal(coversScreen({ screen: "salah" }, d), true, d);
  for (const d of ["quran", "tahajjud", "ramadan", "anger"]) assert.equal(coversScreen({ screen: "salah" }, d), false, d);
  assert.equal(coversScreen({ screen: "off" }, "salah"), false);
  assert.equal(coversScreen({ screen: "all" }, "anger"), true);
});

test("the plan sets each reminder's full screen by its deed", () => {
  const deeds = ["salah", "jamaah", "quran", "adhkar"];
  const prayersOnly = buildPlan(state({ deeds }, { screen: "salah" }), lib, NOW).reminders;
  assert.ok(prayersOnly.length > 0);
  for (const r of prayersOnly) {
    const prayer = r.deed === "পাঁচ ওয়াক্ত নামাজ" || r.deed === "মসজিদে জামাতে নামাজ";
    assert.equal(r.screen, prayer, `${r.title} (${r.deed})`);
  }
  assert.ok(prayersOnly.some((r) => r.screen && /বাকি/.test(r.title)), "the follow-ups too");
  assert.ok(buildPlan(state({ deeds }, { screen: "all" }), lib, NOW).reminders.every((r) => r.screen));
  assert.ok(buildPlan(state({ deeds }, { screen: "off" }), lib, NOW).reminders.every((r) => !r.screen));
  // an older state: `overlay` alone
  assert.ok(buildPlan(state({ deeds }, { overlay: false }), lib, NOW).reminders.every((r) => !r.screen));
  assert.ok(buildPlan(state({ deeds }, { overlay: true }), lib, NOW).reminders.every((r) => r.screen));
  // a sample follows the same rule
  const sample = testReminder(state({ deeds: ["quran"] }, { screen: "salah" }), lib, NOW)!;
  assert.equal(sample.screen, false);
  assert.equal(testReminder(state({ deeds: ["salah"] }, { screen: "salah" }), lib, NOW)!.screen, true);
});

test("the deed picker's line: deeds, a typical day's reminders, and how many cover the screen", () => {
  const deeds = ["salah", "jamaah", "quran", "adhkar", "istighfar"];
  const s = settings({ deeds });
  // 5 prayers, their 5 follow-ups, 5 jamaat, Quran, two dhikr, istighfar
  assert.deepEqual(typicalDay(s, D1, (d) => PRAYER_DEEDS.has(d)), { all: 19, screen: 15 });
  assert.equal(deedCostLine(s, { screen: "salah" }, NOW, true), "৫টি আমল · দিনে ১৯টি রিমাইন্ডার, ১৫টি পুরো স্ক্রিনে");
  assert.equal(deedCostLine(s, { screen: "all" }, NOW, true), "৫টি আমল · দিনে ১৯টি রিমাইন্ডার, ১৯টি পুরো স্ক্রিনে");
  assert.equal(deedCostLine(s, { overlay: false }, NOW, true), "৫টি আমল · দিনে ১৯টি রিমাইন্ডার");
  assert.equal(deedCostLine(s, { screen: "all" }, NOW, false), "৫টি আমল · দিনে ১৯টি রিমাইন্ডার", "the website has no full screen");
  // a weekly deed doesn't change a typical day; a pause doesn't either (it is what the deeds bring)
  assert.equal(deedCostLine(settings({ deeds: [...deeds, "sadaqah"] }), { screen: "salah" }, NOW, true), "৬টি আমল · দিনে ১৯টি রিমাইন্ডার, ১৫টি পুরো স্ক্রিনে");
  assert.equal(deedCostLine({ ...s, pause: { until: "2026-12-31", scope: "all" } }, { screen: "salah" }, NOW, true), "৫টি আমল · দিনে ১৯টি রিমাইন্ডার, ১৫টি পুরো স্ক্রিনে");
  // nothing to count without a place; a deed with nothing this week
  assert.equal(deedCostLine(settings({ deeds, place: null }), null, NOW, true), "৫টি আমল চালু আছে।");
  assert.equal(deedCostLine(settings({ deeds: [] }), null, NOW, true), "০টি আমল চালু আছে।");
  assert.equal(deedCostLine(settings({ deeds: ["zakat"] }), { screen: "all" }, NOW, true), "১টি আমল");
});

/* ───────────── ২৬. "আজ করেছি" ───────────── */

test("which deeds can be marked done, and what a mark is", () => {
  assert.deepEqual([...DONE_DEEDS].sort(), ["adhkar", "istighfar", "quran", "sadaqah", "salawat", "tahajjud"]);
  for (const d of ["anger", "backbiting", "gaze", "riba", "intoxicants", "arrogance", "hijab", "salah", "jamaah", "jumuah", "ramadan", "zakat", "fasting-sunnah", "parents", "truth"]) {
    assert.equal(doneKey({ deedId: d }), null, d);
  }
  assert.equal(doneKey({ deedId: "quran" }), "quran");
  assert.equal(doneKey({ deedId: "tahajjud" }), "tahajjud");
  // morning and evening dhikr are marked apart
  assert.equal(doneKey({ deedId: "adhkar", prayer: "fajr" }), "adhkar:fajr");
  assert.equal(doneKey({ deedId: "adhkar", prayer: "asr" }), "adhkar:asr");
  assert.equal(doneKey({ deedId: "adhkar" }), null);
  assert.equal(doneKey({ deedId: "adhkar", prayer: "dhuhr" }), null);
  for (const k of ["quran", "adhkar:fajr", "adhkar:asr", "sadaqah"]) assert.equal(isDoneKey(k), true, k);
  for (const k of ["adhkar", "adhkar:dhuhr", "quran:fajr", "anger", "constructor", "__proto__", "adhkar:fajr:x", ""]) assert.equal(isDoneKey(k), false, k);
  const done = { "2026-12-01": ["quran", "adhkar:asr"] };
  assert.equal(isDone(done, "2026-12-01", { deedId: "quran", kind: "main" }), true);
  assert.equal(isDone(done, "2026-12-02", { deedId: "quran", kind: "main" }), false);
  assert.equal(isDone(done, "2026-12-01", { deedId: "adhkar", prayer: "fajr" }), false);
  assert.equal(isDone(done, "2026-12-01", { deedId: "adhkar", prayer: "asr" }), true);
  assert.equal(isDone(undefined, "2026-12-01", { deedId: "quran" }), false);
});

test("a deed marked done skips its reminders still to come that day, and only those", () => {
  const deeds = ["salah", "quran", "adhkar"];
  const plain = buildPlan(state({ deeds }), lib, NOW).reminders;
  const id = (slot: string) => notificationId(slot);
  const marked = buildPlan(state({ deeds }, { done: { "2026-12-01": ["quran", "adhkar:asr"] } }), lib, NOW).reminders;
  const gone = plain.filter((r) => !marked.some((m) => m.id === r.id)).map((r) => r.id);
  assert.deepEqual(gone.sort(), [id("2026-12-01|quran|-|main"), id("2026-12-01|adhkar|asr|main")].sort());
  assert.ok(marked.some((r) => r.id === id("2026-12-02|quran|-|main")), "tomorrow's comes");
  // a mark for the morning's dhikr leaves the evening's
  const morning = buildPlan(state({ deeds }, { done: { "2026-12-01": ["adhkar:fajr"] } }), lib, NOW).reminders;
  assert.ok(morning.some((r) => r.id === id("2026-12-01|adhkar|asr|main")));
  // a prayer's follow-up goes by its tick, not by a mark
  const odd = buildPlan(state({ deeds }, { done: { "2026-12-01": ["salah"] } }), lib, NOW).reminders;
  assert.equal(odd.length, plain.length);
});

test("'আজ করেছি' on last night's reminder opened after midnight marks last night, never the new day's reminder", () => {
  const s = settings({ deeds: ["quran"], times: { quran: "23:30" } });
  // Quran at 23:30 on 1 December (Dhaka); its link carries its day
  const o = occurrencesOn(s, D1).find((x) => x.deedId === "quran")!;
  const day = new URLSearchParams(reminderUrl(o, "q:2:2").split("?")[1]).get("day");
  assert.equal(day, "2026-12-01");
  // opened at 00:10 on the 2nd, before Fajr: the night isn't over, so the 1st; the 2nd's 23:30 still comes
  const night = new Date("2026-12-01T18:10:00Z");
  assert.equal(doneDay(day, s, night), "2026-12-01");
  const plan = buildPlan(state({ deeds: ["quran"], times: { quran: "23:30" } }, { done: { [doneDay(day, s, night)]: ["quran"] } }), lib, night).reminders;
  assert.ok(plan.some((r) => r.id === notificationId("2026-12-02|quran|-|main")), "the new day's reminder comes");
  // after Fajr it is a new day: "আজ করেছি" is today's (its reminder tonight is then not sent)
  assert.equal(doneDay(day, s, new Date("2026-12-02T01:30:00Z")), "2026-12-02");
  // the reminder's own day, a link without one, or a day older than last night: today
  assert.equal(doneDay("2026-12-02", s, night), "2026-12-02");
  assert.equal(doneDay(undefined, s, night), "2026-12-02");
  assert.equal(doneDay("2026-11-29", s, night), "2026-12-02");
  assert.equal(doneDay("2026-12-03", s, night), "2026-12-02", "a day to come is no day to mark");
  assert.equal(doneDay("2026-02-30", s, night), "2026-12-02", "no such day");
});

/* ───────────── ১৫. "আদায় করেছি" from the phone's own reminder ───────────── */

test("mark=1 marks the link's prayer for the link's day, once its time has come, and never unticks", () => {
  const app = { settings: settings({ deeds: ["salah"] }), tracks: {} as Record<string, PrayerName[]> };
  // 16:00 on 1 December: Asr has begun
  const afternoon = new Date("2026-12-01T10:00:00Z");
  assert.equal(markOnOpen("asr", "2026-12-01", app, afternoon), "2026-12-01");
  assert.equal(markOnOpen("asr", "2026-12-01", { ...app, tracks: { "2026-12-01": ["asr"] } }, afternoon), null, "already ticked: left as it is");
  assert.equal(markOnOpen("isha", "2026-12-01", app, afternoon), null, "Isha's time hasn't come");
  assert.equal(markOnOpen("fajr", "2026-12-02", app, afternoon), null, "a day still to come");
  // after midnight, last night's Isha (its follow-up's link carries its own day)
  assert.equal(markOnOpen("isha", "2026-12-01", app, new Date("2026-12-01T18:30:00Z")), "2026-12-01");
  // a link without a day (1.0.9): Isha before Fajr is last night's
  assert.equal(markOnOpen("isha", undefined, app, new Date("2026-12-01T18:30:00Z")), "2026-12-01");
  // the link as the phone opens it (ReminderView.markUrl: the reminder's own link and "&mark=1"), as the page reads it
  const followUp = occurrencesOn(app.settings, D1).find((o) => o.prayer === "isha" && o.kind === "followup")!;
  const q = new URLSearchParams(`${reminderUrl(followUp, "q:19:59")}&mark=1`.split("?")[1]);
  assert.deepEqual([q.get("d"), q.get("p"), q.get("k"), q.get("day"), q.get("mark")], ["salah", "isha", "followup", "2026-12-01", "1"]);
  assert.equal(markOnOpen("isha", q.get("day"), app, new Date("2026-12-01T18:30:00Z")), "2026-12-01");
  // the tick drops that prayer's follow-up from the phone's plan
  const s = state({ deeds: ["salah"] });
  const before = buildPlan(s, lib, afternoon).reminders;
  const after = buildPlan({ ...s, tracks: { "2026-12-01": ["asr"] } }, lib, afternoon).reminders;
  assert.deepEqual(
    before.filter((r) => !after.some((a) => a.id === r.id)).map((r) => r.id),
    [notificationId("2026-12-01|salah|asr|followup")],
  );
});
