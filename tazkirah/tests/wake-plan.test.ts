import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { dayTimes, timeSettings } from "@/lib/prayer";
import { zonedTime, type YMD } from "@/lib/time";
import { alarmPrefs, fajrTimeLabel, fitAlarms, letPass, MAX_SNOOZES, nextSnooze, SNOOZE_MIN, wakePlan, type WakeAlarm } from "@/lib/wake-plan";
import { quietPlan, quietPrefs } from "@/lib/quiet-plan";

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
/** Bangladesh's usual moon-sighting day: Ramadan 1448 begins on Tue 9 Feb 2027, Eid al-Fitr is Wed 10 Mar. */
const settings = (patch: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, place: dhaka, hijriAdjust: -1, ...patch });
const times = (s: Settings, ymd: YMD) => dayTimes(timeSettings(s, dhaka), ymd);
const dhakaDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(ms));
const at = (ymd: YMD, hhmm: string) => zonedTime(ymd, hhmm, "Asia/Dhaka");
/** 21:00 on Wednesday 2 December 2026 in Dhaka. */
const NOW = at({ y: 2026, m: 12, d: 2 }, "21:00");
const both = alarmPrefs({ fajr: { on: true }, sehri: { on: true } });
const days = (plan: WakeAlarm[], kind: WakeAlarm["kind"]) => plan.filter((a) => a.kind === kind).map((a) => dhakaDay(a.at));

test("both alarms are off unless turned on, whatever an older or damaged state holds", () => {
  for (const v of [undefined, null, {}, { fajr: "yes" }, { fajr: { on: "true" }, sehri: { on: 1 } }]) {
    const p = alarmPrefs(v);
    assert.equal(p.fajr.on, false);
    assert.equal(p.sehri.on, false);
    assert.deepEqual(wakePlan(settings(), p, NOW, 30), []);
  }
  // a time outside what the app offers comes back inside it
  assert.deepEqual(alarmPrefs({ fajr: { on: true, base: "sunrise", offset: 15 } }).fajr, { on: true, base: "sunrise", offset: -10 });
  assert.deepEqual(alarmPrefs({ fajr: { on: true, base: "noon", offset: 600 } }).fajr, { on: true, base: "fajr", offset: 60 });
  assert.equal(alarmPrefs({ fajr: { on: true, base: "sunrise" } }).fajr.offset, -45);
  assert.deepEqual(wakePlan({ ...settings(), place: null }, both, NOW, 30), [], "no place, no times");
});

test("the Fajr alarm rings each day from Fajr's start or before sunrise, never at or after sunrise", () => {
  const s = settings();
  // from today, whose Fajr is past: the next seven
  const plan = wakePlan(s, alarmPrefs({ fajr: { on: true, offset: 10 } }), NOW, 8);
  assert.equal(plan.length, 7);
  assert.deepEqual(days(plan, "fajr"), ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]);
  const day = { y: 2026, m: 12, d: 3 };
  const t = times(s, day);
  const first = plan[0];
  assert.equal(first.at, t.fajr.getTime() + 10 * 60_000);
  assert.equal(first.until, t.sunrise.getTime(), "its snoozes end at sunrise");
  assert.equal(first.title, "ফজর");
  assert.equal(first.line, "ওয়াক্ত শুরু ৫:০৬ · সূর্যোদয় ৬:২৫");
  assert.equal(first.deed, "");
  assert.equal(first.snoozeMin, SNOOZE_MIN);
  assert.equal(first.snoozes, MAX_SNOOZES);

  const sunrise = wakePlan(s, alarmPrefs({ fajr: { on: true, base: "sunrise", offset: -45 } }), NOW, 2)[0];
  assert.equal(sunrise.at, t.sunrise.getTime() - 45 * 60_000);
  assert.ok(plan.every((a) => a.at < a.until), "before its limit");
  assert.equal(fajrTimeLabel("fajr", 0), "ফজরের ওয়াক্ত শুরু হলে");
  assert.equal(fajrTimeLabel("fajr", -15), "ফজরের ওয়াক্ত শুরুর ১৫ মিনিট আগে");
  assert.equal(fajrTimeLabel("sunrise", -45), "সূর্যোদয়ের ৪৫ মিনিট আগে");
});

test("one already past stays in the plan until its limit, so a snooze of it goes on; never past the limit", () => {
  const s = settings();
  const day = { y: 2026, m: 12, d: 3 };
  const { fajr, sunrise } = times(s, day);
  const p = alarmPrefs({ fajr: { on: true } });
  assert.equal(dhakaDay(wakePlan(s, p, new Date(fajr.getTime() + 10 * 60_000), 1)[0].at), "2026-12-03");
  // a snooze rung at 5:42 still has its alarm in the list the app hands over at 5:36 (WakeAlarm.replace keeps it)
  const later = wakePlan(s, p, new Date(fajr.getTime() + 31 * 60_000), 1);
  assert.equal(later.length, 1);
  assert.equal(later[0].at, fajr.getTime());
  assert.equal(wakePlan(s, p, sunrise, 1).length, 0, "its limit has come");
  // ids are the day's and the kind's: the phone knows one it rang already
  const again = wakePlan(s, p, new Date(fajr.getTime() - 3600_000), 1)[0];
  assert.equal(again.id, wakePlan(s, p, new Date(fajr.getTime() - 7200_000), 1)[0].id);
});

test("an alarm already past when the phone first gets it is let pass, not rung at once (WakeAlarm.replace)", () => {
  const s = settings();
  const day = { y: 2026, m: 12, d: 3 };
  const fajr = times(s, day).fajr.getTime();
  const p = alarmPrefs({ fajr: { on: true } });
  // 5:20: the user, having just prayed, turns the Fajr alarm on (its time, Fajr's start, was 5:05)
  const now = fajr + 15 * 60_000;
  const plan = wakePlan(s, p, new Date(now), 2);
  const today = plan.find((a) => dhakaDay(a.at) === "2026-12-03")!;
  assert.ok(today.at <= now);
  assert.deepEqual(letPass([], plan, now), [today.id], "the phone held nothing: today's is let pass, tomorrow's rings");
  // ending a pause, or notifications allowed only now: the same (the list before didn't have it)
  const paused = wakePlan({ ...s, pause: { until: "2026-12-03", scope: "salah" } }, p, new Date(now - 3600_000), 2);
  assert.deepEqual(letPass(paused, plan, now), [today.id]);
  // its time moved from 5:30 to 5:05 at 5:20: let pass too
  const was = wakePlan(s, alarmPrefs({ fajr: { on: true, offset: 25 } }), new Date(now - 60_000), 2);
  assert.deepEqual(letPass(was, plan, now), [today.id]);
  // the phone held it before 5:05 and missed it (it was off): it may ring late, up to LATE_MS
  const held = wakePlan(s, p, new Date(fajr - 3600_000), 2);
  assert.deepEqual(letPass(held, plan, now), []);
  assert.deepEqual(letPass(plan, plan, now), [], "handed again as it was");
});

test("no alarm in the jamaat silence, nor a snooze into it (fitAlarms, as handPhone hands them)", () => {
  // Dhaka, 3 December 2026: Fajr 5:05, sunrise 6:25; the mosque's Fajr jamaat at 5:40, quiet 5:38–5:53
  const s = settings({ jamaat: { fajr: "05:40" } });
  const quiet = quietPlan(s, quietPrefs({ on: { fajr: true } }), NOW, 2).map(({ start, end }) => ({ start, end }));
  const window = quiet[0];
  assert.equal(window.start, at({ y: 2026, m: 12, d: 3 }, "05:38").getTime());
  // ten minutes after Fajr's start (5:15): its snoozes end where the silence begins
  const tenAfter = fitAlarms(wakePlan(s, alarmPrefs({ fajr: { on: true, offset: 10 } }), NOW, 2), quiet);
  const first = tenAfter.find((a) => dhakaDay(a.at) === "2026-12-03")!;
  assert.equal(first.until, window.start);
  // rung at 5:15, each ring answered "১০ মিনিট পরে" (or left five minutes): 5:30, then none at 5:40 or later
  const rings = [first.at];
  for (let c = 0, t = first.at; c < first.snoozes; c++) {
    const next = nextSnooze(first, c, t + 5 * 60_000);
    if (next === null) break;
    rings.push(next);
    t = next;
  }
  assert.ok(rings.every((r) => r < window.start), "none rings in the jamaat");
  // sixty minutes before sunrise (5:25): a snooze tapped at once rings at 5:35, but none after that, nor one left to time out
  const beforeSunrise = fitAlarms(wakePlan(s, alarmPrefs({ fajr: { on: true, base: "sunrise", offset: -60 } }), NOW, 2), quiet)[0];
  assert.equal(nextSnooze(beforeSunrise, 0, beforeSunrise.at + 60_000), beforeSunrise.at + 11 * 60_000);
  assert.equal(nextSnooze(beforeSunrise, 1, beforeSunrise.at + 12 * 60_000), null);
  assert.equal(nextSnooze(beforeSunrise, 0, beforeSunrise.at + 5 * 60_000), null);
  // at 5:40, the jamaat itself: left out (its jamaat has the user up); the 4th, with no window handed here, keeps its own
  const inside = fitAlarms(wakePlan(s, alarmPrefs({ fajr: { on: true, offset: 35 } }), NOW, 3), quiet);
  assert.deepEqual(inside.map((a) => dhakaDay(a.at)), ["2026-12-04"]);
  // no silence: as it was
  const plain = wakePlan(s, alarmPrefs({ fajr: { on: true, offset: 10 } }), NOW, 2);
  assert.deepEqual(fitAlarms(plain, []), plain);
});

test("the sehri alarm: every day of Ramadan, sehriLead minutes before sehri ends, whatever the deeds", () => {
  const s = settings({ sehriLead: 60 });
  const plan = wakePlan(s, alarmPrefs({ sehri: { on: true } }), at({ y: 2027, m: 2, d: 7 }, "12:00"), 33);
  const sehri = days(plan, "sehri");
  assert.equal(sehri[0], "2027-02-09", "Ramadan 1448 begins on the 9th with the −1 adjustment");
  assert.equal(sehri[sehri.length - 1], "2027-03-09", "its last day; Eid (10 March) has none");
  assert.equal(sehri.length, 29);
  const first = plan[0];
  const t = times(s, { y: 2027, m: 2, d: 9 });
  assert.equal(first.until, t.sehri.getTime(), "never past sehri's end");
  assert.equal(first.at, t.sehri.getTime() - 60 * 60_000);
  assert.equal(first.title, "সাহরির সময়");
  assert.equal(first.line, "সাহরি শেষ (ফজর) ৫:১৮");
  assert.equal(first.deed, "রমজানের রোজা");
  assert.ok(sehri.every((d) => d !== "2027-02-08"));
});

test("the sehri alarm on voluntary fasts only with the fasting deed, its chosen fasts, never on Eid", () => {
  const p = alarmPrefs({ sehri: { on: true } });
  assert.deepEqual(wakePlan(settings(), p, NOW, 14), [], "no fasting deed: no Monday or Thursday alarm");
  const s = settings({ deeds: ["fasting-sunnah"] });
  const plan = wakePlan(s, p, NOW, 15);
  // Monday and Thursday (Monday 7 and 14, Thursday 3 and 10 December)
  assert.deepEqual(days(plan, "sehri"), ["2026-12-03", "2026-12-07", "2026-12-10", "2026-12-14"]);
  assert.equal(plan[0].deed, "সোম ও বৃহস্পতিবারের রোজা");
  assert.equal(plan[0].at, times(s, { y: 2026, m: 12, d: 3 }).sehri.getTime() - 45 * 60_000);
  // with −1, Monday 17 May 2027 is 10 Dhul-Hijjah (Eid al-Adha) and Thursday the 20th the last day of tashriq: no fast, no alarm
  const eid = wakePlan(s, p, at({ y: 2027, m: 5, d: 12 }, "12:00"), 14);
  assert.deepEqual(days(eid, "sehri"), ["2027-05-13", "2027-05-24"]);
});

test("a Fajr alarm a minute or less from that morning's sehri alarm is left out", () => {
  const s = settings({ deeds: ["fasting-sunnah"], sehriLead: 45 });
  const plan = wakePlan(s, alarmPrefs({ fajr: { on: true, base: "fajr", offset: -45 }, sehri: { on: true } }), NOW, 3);
  // Thursday 3 December: sehri ends at the dawn rounded down (5:05) and Fajr's prayer begins at it rounded up
  // (5:06), so the two would ring a minute apart, at 4:20 and 4:21; Friday has no fast
  assert.deepEqual(
    plan.map((a) => [a.kind, dhakaDay(a.at)]),
    [
      ["sehri", "2026-12-03"],
      ["fajr", "2026-12-04"],
    ],
  );
  const apart = wakePlan(s, alarmPrefs({ fajr: { on: true, offset: 0 }, sehri: { on: true } }), NOW, 2);
  assert.deepEqual(
    apart.map((a) => a.kind),
    ["sehri", "fajr"],
  );
});

test("paused days: a pause of the prayers stops the Fajr alarm, a pause of all stops the sehri alarm too", () => {
  const base = settings({ deeds: ["fasting-sunnah"] });
  const salah = wakePlan({ ...base, pause: { until: "2026-12-05", scope: "salah" } }, both, NOW, 8);
  assert.deepEqual(days(salah, "fajr"), ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]);
  assert.deepEqual(days(salah, "sehri"), ["2026-12-03", "2026-12-07"], "a fast isn't a prayer: its alarm stays");
  const all = wakePlan({ ...base, pause: { until: "2026-12-07", scope: "all" } }, both, NOW, 8);
  assert.deepEqual(days(all, "fajr"), ["2026-12-08", "2026-12-09"]);
  assert.deepEqual(days(all, "sehri"), []);
});

test("snoozes: ten minutes, three at most, never past the alarm's limit (WakeAlarm.canSnooze follows this)", () => {
  const ring = 1_800_000_000_000;
  const alarm = { until: ring + 35 * 60_000, snoozeMin: SNOOZE_MIN, snoozes: MAX_SNOOZES };
  assert.equal(nextSnooze(alarm, 0, ring), ring + 10 * 60_000);
  assert.equal(nextSnooze(alarm, 1, ring + 10 * 60_000), ring + 20 * 60_000);
  assert.equal(nextSnooze(alarm, 2, ring + 20 * 60_000), ring + 30 * 60_000);
  assert.equal(nextSnooze(alarm, 3, ring + 30 * 60_000), null, "three already");
  assert.equal(nextSnooze(alarm, 0, ring + 25 * 60_000), null, "it would ring after sehri's end (or sunrise)");
  assert.equal(nextSnooze(alarm, 0, ring + 24 * 60_000 + 59_999), ring + 34 * 60_000 + 59_999);
  // the last ten minutes before the limit: no snooze at all
  const sehri = wakePlan(settings({ deeds: ["fasting-sunnah"], sehriLead: 15 }), alarmPrefs({ sehri: { on: true } }), NOW, 2)[0];
  assert.equal(nextSnooze(sehri, 0, sehri.at), sehri.at + 10 * 60_000);
  assert.equal(nextSnooze(sehri, 0, sehri.at + 5 * 60_000), null);
});
