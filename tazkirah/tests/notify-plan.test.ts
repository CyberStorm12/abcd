import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEED_BY_ID } from "@/content/deeds";
import type { Library } from "@/content/library-types";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { occurrencesOn } from "@/lib/schedule";
import { zonedTime } from "@/lib/time";
import {
  buildPlan,
  DAYS_AHEAD,
  notificationId,
  placeDay,
  REFRESH_MS,
  shouldRefresh,
  TEST_ID,
  TEST_SECONDS,
  testPrayer,
  testReminder,
  testTitle,
  type PlanState,
} from "@/lib/notify-plan";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const toronto = { lat: 43.6532, lng: -79.3832, label: "Toronto", tz: "America/Toronto" };
const state = (settings: Partial<Settings>, rest: Partial<PlanState> = {}): PlanState => ({
  settings: { ...DEFAULT_SETTINGS, place: dhaka, ...settings },
  tracks: {},
  overlay: true,
  recite: false,
  speak: false,
  ...rest,
});
const dhakaDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(d);
/** 10:00 on 1 December 2026 in Dhaka (a Tuesday). */
const NOW = new Date("2026-12-01T04:00:00Z");

test("the plan covers today and the next days up to DAYS_AHEAD, nothing more than an hour past", () => {
  const { reminders, until } = buildPlan(state({ deeds: ["salah"] }), lib, NOW);
  assert.ok(reminders.length > 0);
  assert.ok(reminders.every((r) => r.at > NOW.getTime() - 3600_000), "nothing more than an hour past");
  assert.ok(reminders.every((r, i) => i === 0 || reminders[i - 1].at <= r.at), "by time");
  assert.equal(until, zonedTime({ y: 2027, m: 1, d: 30 }, "00:00", "Asia/Dhaka").getTime(), "until: the end of the 60th day");
  assert.ok(reminders.every((r) => r.at < until));
  const days = new Set(reminders.map((r) => dhakaDay(new Date(r.at))));
  assert.equal(days.size, DAYS_AHEAD, "every day from today");
  assert.ok(days.has("2026-12-01") && days.has("2027-01-29") && !days.has("2027-01-30"));
  // five prayers and their follow-ups a day, less this morning's Fajr and its follow-up
  assert.equal(reminders.length, DAYS_AHEAD * 10 - 2);
  assert.equal(new Set(reminders.map((r) => r.id)).size, reminders.length, "one id per reminder");
  assert.ok(!reminders.some((r) => r.id === TEST_ID));
});

test("a reminder from the last hour stays in the plan, for an alarm the phone held back", () => {
  // 12:10 in Dhaka: Dhuhr began at 11:49
  const now = new Date("2026-12-01T06:10:00Z");
  const plan = buildPlan(state({ deeds: ["salah"] }), lib, now).reminders;
  assert.ok(plan.some((r) => r.title === "যোহরের সময় হয়েছে" && r.at < now.getTime() && r.at > now.getTime() - 3600_000));
  assert.ok(!plan.some((r) => r.title === "ফজরের সময় হয়েছে" && dhakaDay(new Date(r.at)) === "2026-12-01"), "this morning's Fajr is long past");
});

test("each reminder carries its notification text and the user's full-screen and audio settings", () => {
  const plain = buildPlan(state({ deeds: ["quran"] }, { overlay: false }), lib, NOW).reminders;
  assert.ok(plain.every((r) => r.screen === false && r.audio === undefined && r.speak === undefined));
  const all = buildPlan(state({ deeds: ["salah", "quran"] }, { recite: true, speak: true }), lib, NOW).reminders;
  for (const r of all) {
    assert.equal(r.largeBody, `“${r.text}” — ${r.citation}`);
    assert.ok(r.body.startsWith("“") && r.body.endsWith(`” — ${r.citation}`), r.body);
    assert.equal(r.summary, r.deed);
    assert.equal(r.screen, true);
    assert.equal(r.speak, true);
    assert.ok(r.url.startsWith("/r"), r.url);
  }
  assert.ok(all.some((r) => r.audio?.length), "an ayah has its recitation");
  assert.ok(all.some((r) => !r.audio), "a hadith has none");
});

test("after midnight, yesterday's Isha follow-up is still in the plan, with its own day in the link", () => {
  const settings: Partial<Settings> = { deeds: ["salah"], method: "isna", place: toronto };
  const yesterday = occurrencesOn({ ...DEFAULT_SETTINGS, ...settings }, { y: 2027, m: 3, d: 14 });
  const follow = yesterday.find((o) => o.prayer === "isha" && o.kind === "followup")!;
  const now = new Date("2027-03-15T04:05:00Z"); // 00:05 in Toronto, before that follow-up
  assert.ok(follow.at > now, "the follow-up of 14 March comes after midnight");
  const plan = buildPlan(state(settings), lib, now).reminders;
  const hit = plan.find((r) => r.id === notificationId(follow.slot));
  assert.ok(hit, "kept by a reschedule after midnight");
  assert.equal(hit.at, follow.at.getTime());
  assert.match(hit.url, /day=2027-03-14/);
  // ticked: dropped
  const ticked = buildPlan(state(settings, { tracks: { "2027-03-14": ["isha"] } }), lib, now).reminders;
  assert.ok(!ticked.some((r) => r.id === notificationId(follow.slot)));
  assert.equal(ticked.length, plan.length - 1, "the rest stays");
});

test("a follow-up is dropped once its prayer is ticked, and only that one", () => {
  const plain = buildPlan(state({ deeds: ["salah"] }), lib, NOW).reminders;
  const ticked = buildPlan(state({ deeds: ["salah"] }, { tracks: { "2026-12-01": ["dhuhr"] } }), lib, NOW).reminders;
  assert.equal(ticked.length, plain.length - 1);
  const dropped = plain.filter((r) => !ticked.some((t) => t.id === r.id));
  assert.equal(dropped.length, 1);
  assert.match(dropped[0].title, /যোহরের ওয়াক্ত শেষ হতে/);
});

test("the cap keeps the earliest reminders, and `until` is then the last kept", () => {
  const full = buildPlan(state({ deeds: ["salah"] }), lib, NOW);
  const capped = buildPlan(state({ deeds: ["salah"] }), lib, NOW, 25);
  assert.deepEqual(
    capped.reminders.map((r) => r.id),
    full.reminders.slice(0, 25).map((r) => r.id),
  );
  assert.equal(capped.until, capped.reminders[24].at);
});

test("no place or no deeds: nothing to arm, and no nudge", () => {
  assert.deepEqual(buildPlan(state({ deeds: [] }), lib, NOW), { reminders: [], until: 0 });
  assert.deepEqual(buildPlan(state({ deeds: ["salah"], place: null }), lib, NOW), { reminders: [], until: 0 });
});

test("a deed with nothing to remind of in the window still has an end, for the nudge", () => {
  const { reminders, until } = buildPlan(state({ deeds: ["ramadan"] }), lib, NOW); // Ramadan 1448 is in February 2027
  assert.equal(reminders.length, 0);
  assert.ok(until > NOW.getTime());
});

test("test reminder: the user's own deed in a tone it has, never another deed's title", () => {
  const r = testReminder(state({ deeds: ["fasting-sunnah"], tone: "warning" }), lib, NOW, "hadith")!;
  assert.equal(r.deed, DEED_BY_ID["fasting-sunnah"].title, "fasting-sunnah has hadiths, though no warnings");
  assert.equal(r.title, DEED_BY_ID["fasting-sunnah"].title);
  assert.equal(r.id, TEST_ID);
  assert.equal(r.at, NOW.getTime() + TEST_SECONDS * 1000);
  assert.match(r.url, /[?&]test=1$/);
  assert.ok(lib.deeds["fasting-sunnah"].some((p) => p.citation === r.citation));
});

test("test reminder: own deeds in the chosen tone come first", () => {
  const deeds = ["jamaah", "backbiting"];
  const warned = deeds.find((d) => lib.deeds[d].some((p) => p.kind === "quran" && p.tone === "warning" && !p.prayers?.length));
  assert.ok(warned, "one of them has a warning ayah");
  const r = testReminder(state({ deeds, tone: "warning" }), lib, NOW, "quran")!;
  assert.equal(r.deed, DEED_BY_ID[warned].title);
  assert.equal(r.tone, "warning");
});

test("test reminder: an ayah from another deed when none of the user's has one, titled for that deed", () => {
  const without = Object.keys(lib.deeds).find((d) => DEED_BY_ID[d] && !lib.deeds[d].some((p) => p.kind === "quran"));
  if (!without) return; // every deed has an ayah now: nothing to fall back from
  const r = testReminder(state({ deeds: [without], tone: "warning" }), lib, NOW, "quran")!;
  assert.notEqual(r.deed, DEED_BY_ID[without].title);
  assert.ok(r.audio === undefined, "recitation is off");
  if (r.deed === DEED_BY_ID.salah.title) assert.equal(r.title, DEED_BY_ID.salah.title, "10:00: no prayer's time is on");
  assert.notEqual(r.title, "আসরের সময় হয়েছে");
});

test("test reminder for salah names a prayer only while its time is on", () => {
  const s = state({ deeds: ["salah"] });
  const sample = (iso: string) => testReminder(s, lib, new Date(iso))!;
  const at = (iso: string) => sample(iso).title;
  assert.equal(at("2026-12-01T04:00:00Z"), DEED_BY_ID.salah.title); // 10:00, between sunrise and Dhuhr
  assert.equal(at("2026-12-01T06:30:00Z"), "যোহরের সময় হয়েছে"); // 12:30
  assert.equal(at("2026-12-01T10:00:00Z"), "আসরের সময় হয়েছে"); // 16:00
  assert.equal(at("2026-12-01T16:30:00Z"), "এশার সময় হয়েছে"); // 22:30
  assert.equal(at("2026-12-01T18:30:00Z"), DEED_BY_ID.salah.title); // 00:30, after half the night, before Fajr
  // the link says no more than the title: its page names no prayer either
  assert.ok(!/[?&]p=/.test(sample("2026-12-01T04:00:00Z").url));
  assert.match(sample("2026-12-01T06:30:00Z").url, /[?&]p=dhuhr/);
  const picked = state({ deeds: ["salah"], prayers: { salah: ["fajr", "maghrib"] } });
  assert.equal(testPrayer(picked.settings, "salah", new Date("2026-12-01T06:30:00Z")), "maghrib", "only the prayers the user picked");
});

test("test reminder for Jumuah says it is Friday only on a Friday", () => {
  const s = state({ deeds: ["jumuah"] });
  assert.equal(testReminder(s, lib, NOW)!.title, DEED_BY_ID.jumuah.title); // Tuesday
  assert.equal(testReminder(s, lib, new Date("2026-12-04T04:00:00Z"))!.title, "আজ জুমার দিন");
});

test("a sample never claims a time of night: sehri or the last third", () => {
  const ramadan = state({ deeds: ["ramadan"], hijriAdjust: -1 });
  const o = { deedId: "ramadan", prayer: "fajr" as const, kind: "main" as const };
  assert.equal(testTitle(ramadan.settings, o, NOW), DEED_BY_ID.ramadan.title);
  // 20 February 2027, 15:00 in Dhaka: Ramadan, but not sehri time
  assert.equal(testTitle(ramadan.settings, o, new Date("2027-02-20T09:00:00Z")), DEED_BY_ID.ramadan.title);
  const tahajjud = state({ deeds: ["tahajjud"] });
  assert.equal(testReminder(tahajjud, lib, NOW)!.title, DEED_BY_ID.tahajjud.title);
});

test("test reminder: none without a deed", () => {
  assert.equal(testReminder(state({ deeds: [] }), lib, NOW), null);
});

test("coming back to the app re-arms after six hours, on a new day, or when the permission changed", () => {
  const t = NOW.getTime();
  const last = { at: t, day: "2026-12-01", display: "granted" };
  assert.equal(shouldRefresh(null, t, "2026-12-01", "granted"), true, "never arranged");
  assert.equal(shouldRefresh(last, t + 60_000, "2026-12-01", "granted"), false);
  assert.equal(shouldRefresh(last, t + REFRESH_MS - 1, "2026-12-01", "granted"), false);
  assert.equal(shouldRefresh(last, t + REFRESH_MS + 1, "2026-12-01", "granted"), true);
  assert.equal(shouldRefresh(last, t + 60_000, "2026-12-02", "granted"), true, "a new day");
  assert.equal(shouldRefresh(last, t + 60_000, "2026-12-01", "denied"), true, "permission withdrawn");
  assert.equal(shouldRefresh({ ...last, display: "denied" }, t + 60_000, "2026-12-01", "granted"), true, "permission given");
  assert.equal(shouldRefresh(last, t - 60_000, "2026-12-01", "granted"), true, "the clock went back");
  assert.equal(placeDay(state({}).settings, new Date("2026-12-01T18:30:00Z")), "2026-12-02", "the day where the user lives");
  assert.equal(placeDay(state({ place: null }).settings, NOW), null);
});

test("notification ids are stable per slot", () => {
  assert.equal(notificationId("2026-12-01|salah|asr|main"), notificationId("2026-12-01|salah|asr|main"));
  assert.notEqual(notificationId("2026-12-01|salah|asr|main"), notificationId("2026-12-02|salah|asr|main"));
  assert.ok(notificationId("") > 0);
});
