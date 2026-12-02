import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { zonedTime, type YMD } from "@/lib/time";
import { MERGE_GAP_MIN, quietNow, quietPlan, quietPrefs, QUIET_BEFORE_MIN, quietTime, type QuietWindow } from "@/lib/quiet-plan";
import { healthIssues, mayStop, volumeLow, type Health } from "@/lib/phone-health";

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
/** Ramadan 1448 begins on Tue 9 Feb 2027 with Bangladesh's usual −1, and has 29 days (Eid: Wed 10 March). */
const settings = (patch: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, place: dhaka, hijriAdjust: -1, ...patch });
const at = (ymd: YMD, hhmm: string) => zonedTime(ymd, hhmm, "Asia/Dhaka").getTime();
const clock = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "short", timeStyle: "short" }).format(new Date(ms));
const show = (ws: QuietWindow[]) => ws.map((w) => `${clock(w.start)}–${clock(w.end).slice(-5)} ${w.keys.join("+")}`);
/** 21:00 on Wednesday 2 December 2026 in Dhaka. */
const NOW = new Date(at({ y: 2026, m: 12, d: 2 }, "21:00"));
const JAMAAT = { fajr: "05:30", dhuhr: "13:15", asr: "16:00", maghrib: "17:20", isha: "19:30", jumuah: "13:30" };

test("off unless turned on per jamaat; lengths default to 15, Jumu'ah 40, tarawih 60, within what is offered", () => {
  const p = quietPrefs(undefined);
  assert.ok(Object.values(p.on).every((v) => v === false));
  assert.deepEqual(p.minutes, { prayer: 15, jumuah: 40, tarawih: 60 });
  assert.equal(p.dnd, false);
  assert.deepEqual(quietPlan(settings({ jamaat: JAMAAT }), p, NOW, 7), []);
  const odd = quietPrefs({ on: { fajr: "yes", isha: true }, minutes: { prayer: 500, jumuah: 1, tarawih: 2.5 }, dnd: 1 });
  assert.equal(odd.on.fajr, false);
  assert.equal(odd.on.isha, true);
  assert.deepEqual(odd.minutes, { prayer: 45, jumuah: 30, tarawih: 60 });
  assert.equal(odd.dnd, false);
});

test("a jamaat's window: from two minutes before it, for the chosen length; none without the mosque's time", () => {
  const p = quietPrefs({ on: { fajr: true, asr: true, maghrib: true }, minutes: { prayer: 20 } });
  const plan = quietPlan(settings({ jamaat: { fajr: "05:30", asr: "16:00" } }), p, NOW, 2);
  assert.deepEqual(show(plan), ["03/12/2026, 05:28–05:48 fajr", "03/12/2026, 15:58–16:18 asr"], "no Maghrib time: no window");
  assert.equal(plan[0].start, at({ y: 2026, m: 12, d: 3 }, "05:30") - QUIET_BEFORE_MIN * 60_000);
  assert.equal(quietTime({ jamaat: {}, tarawih: null }, "maghrib"), null);
});

test("Friday: Jumu'ah's window, never the weekday Dhuhr's", () => {
  const s = settings({ jamaat: JAMAAT });
  // Thursday 3 to Saturday 5 December
  const dhuhr = quietPlan(s, quietPrefs({ on: { dhuhr: true } }), NOW, 4);
  assert.deepEqual(show(dhuhr), ["03/12/2026, 13:13–13:28 dhuhr", "05/12/2026, 13:13–13:28 dhuhr"]);
  const jumuah = quietPlan(s, quietPrefs({ on: { dhuhr: true, jumuah: true } }), NOW, 4);
  assert.deepEqual(show(jumuah), ["03/12/2026, 13:13–13:28 dhuhr", "04/12/2026, 13:28–14:08 jumuah", "05/12/2026, 13:13–13:28 dhuhr"]);
  assert.deepEqual(show(quietPlan(settings({ jamaat: { jumuah: "13:30" } }), quietPrefs({ on: { jumuah: true } }), NOW, 2)), [], "Jumu'ah only on Fridays");
});

test("an Isha jamaat after midnight is that night's, and one still going on now is kept", () => {
  const s = settings({ jamaat: { isha: "00:30" } });
  const p = quietPrefs({ on: { isha: true } });
  // through the end of the third day (the 4th): its own night's after midnight is on the 5th, handed over later
  assert.deepEqual(show(quietPlan(s, p, NOW, 3)), ["03/12/2026, 00:28–00:43 isha", "04/12/2026, 00:28–00:43 isha"]);
  // 00:35 on 3 December: the night of the 2nd is in its window
  const now = new Date(at({ y: 2026, m: 12, d: 3 }, "00:35"));
  const plan = quietPlan(s, p, now, 1);
  assert.equal(clock(plan[0].start), "03/12/2026, 00:28");
  assert.equal(quietNow(plan, now.getTime()), plan[0]);
  assert.equal(quietNow(plan, at({ y: 2026, m: 12, d: 3 }, "00:43")), null, "over at its end");
});

test("tarawih: on Ramadan's nights only, from the one before its first day; joined with Isha when they nearly touch", () => {
  const s = settings({ tarawih: "20:20", jamaat: { isha: "20:00" } });
  const before = new Date(at({ y: 2027, m: 2, d: 7 }, "12:00"));
  const tarawih = quietPlan(s, quietPrefs({ on: { tarawih: true } }), before, 33);
  assert.equal(tarawih.length, 29, "29 nights: none on the night before Eid");
  assert.equal(clock(tarawih[0].start), "08/02/2027, 20:18", "the night before 1 Ramadan");
  assert.equal(tarawih[0].end - tarawih[0].start, 60 * 60_000);
  assert.equal(clock(tarawih[tarawih.length - 1].start), "08/03/2027, 20:18");
  // Isha 19:58–20:13 and tarawih 20:18–21:18: five minutes apart, so the phone stays quiet in between
  const both = quietPlan(s, quietPrefs({ on: { isha: true, tarawih: true } }), before, 3);
  assert.deepEqual(show(both), ["07/02/2027, 19:58–20:13 isha", "08/02/2027, 19:58–21:18 isha+tarawih", "09/02/2027, 19:58–21:18 isha+tarawih"]);
  assert.equal(MERGE_GAP_MIN, 5);
  const apart = quietPlan({ ...s, tarawih: "20:30" }, quietPrefs({ on: { isha: true, tarawih: true } }), before, 2);
  assert.deepEqual(show(apart).slice(1), ["08/02/2027, 19:58–20:13 isha", "08/02/2027, 20:28–21:28 tarawih"]);
});

test("paused days have no window: a pause of the prayers or of all reminders", () => {
  const p = quietPrefs({ on: { fajr: true } });
  const s = settings({ jamaat: { fajr: "05:30" } });
  for (const scope of ["salah", "all"] as const) {
    const plan = quietPlan({ ...s, pause: { until: "2026-12-04", scope } }, p, NOW, 7);
    assert.deepEqual(plan.map((w) => clock(w.start).slice(0, 10)), ["05/12/2026", "06/12/2026", "07/12/2026", "08/12/2026"]);
  }
});

test("the health card: only what is off, and the late reminders only when there are enough of them", () => {
  const ok: Health = { battery: true, exact: true, fullScreen: true, notifications: true, maker: "xiaomi", manufacturer: "Xiaomi", goPhone: false, recent: 30, late: 0 };
  assert.deepEqual(healthIssues(ok, { all: true, fullScreenWanted: true }), []);
  assert.deepEqual(healthIssues({ ...ok, battery: false }, { all: false, fullScreenWanted: true }), ["battery"]);
  assert.deepEqual(healthIssues({ ...ok, late: 6 }, { all: false, fullScreenWanted: false }), ["late"], "a fifth late");
  assert.deepEqual(healthIssues({ ...ok, late: 5 }, { all: false, fullScreenWanted: false }), [], "fewer than a fifth");
  assert.deepEqual(healthIssues({ ...ok, recent: 2, late: 2 }, { all: false, fullScreenWanted: false }), [], "too few to tell");
  const off = { ...ok, exact: false, fullScreen: false };
  assert.deepEqual(healthIssues(off, { all: false, fullScreenWanted: true }), [], "the settings show these on cards of their own");
  assert.deepEqual(healthIssues(off, { all: true, fullScreenWanted: true }), ["exact", "fullScreen"]);
  assert.deepEqual(healthIssues(off, { all: true, fullScreenWanted: false }), ["exact"], "no reminder covers the screen");
});

test("battery optimisation counts only on the makers that stop apps, until their own page has been opened", () => {
  const ok: Health = { battery: true, exact: true, fullScreen: true, notifications: true, maker: "xiaomi", manufacturer: "Xiaomi", goPhone: false, recent: 30, late: 0 };
  const held = { ...ok, battery: false };
  assert.equal(mayStop(held, false), true);
  // the Autostart page opened from the card: the app can't read it, so only reminders seen coming late say more
  assert.equal(mayStop(held, true), false);
  assert.deepEqual(healthIssues(held, { all: false, fullScreenWanted: true, makerOpened: true }), []);
  assert.deepEqual(healthIssues({ ...held, late: 8 }, { all: false, fullScreenWanted: true, makerOpened: true }), ["late"]);
  // stock Android and the rest: battery optimisation (on by default) doesn't hold exact alarms back
  const other: Health = { ...held, maker: "other", manufacturer: "Google" };
  assert.equal(mayStop(other, false), false);
  assert.deepEqual(healthIssues(other, { all: true, fullScreenWanted: true }), [], "no red card on every stock phone");
  assert.deepEqual(healthIssues({ ...other, late: 8 }, { all: false, fullScreenWanted: true }), ["late"], "unless reminders come late");
  for (const maker of ["oppo", "vivo", "transsion", "samsung", "huawei"] as const) {
    assert.deepEqual(healthIssues({ ...held, maker }, { all: false, fullScreenWanted: true }), ["battery"], maker);
  }
});

test("a volume (media, or alarms) at 0 or a fifth of the way up or less is too low to hear", () => {
  assert.equal(volumeLow(0, 15), true);
  assert.equal(volumeLow(3, 15), true);
  assert.equal(volumeLow(4, 15), false);
  assert.equal(volumeLow(10, 15), false);
  assert.equal(volumeLow(NaN, 15), false, "unknown");
  assert.equal(volumeLow(0, 0), false, "a phone that doesn't say");
  // the alarm stream can't go below 1 on Android 9+: its lowest step is still too low (AlarmCard)
  assert.equal(volumeLow(1, 7), true);
  assert.equal(volumeLow(1, 15), true);
  assert.equal(volumeLow(5, 7), false);
});
