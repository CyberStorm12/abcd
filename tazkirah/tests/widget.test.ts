/**
 * The home-screen widget (src/lib/widget.ts): its days come from the app's own times and dates, written as the
 * home writes them; what it shows at a moment (the next prayer, the wait, Fajr's end, the three dates) across
 * midnight, after Isha, on Friday, on a paused day and at the end of what was handed. The phone's reading of the
 * same text (android/.../WidgetFace.java) is run on the same moments; that part needs a JDK (skipped without one).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SETTINGS, PRAYERS, PRAYER_BN, type Settings } from "@/lib/settings";
import { dayTimes, timeSettings } from "@/lib/prayer";
import { addDays, weekday, ymdIn, ymdKey, zonedTime, type YMD } from "@/lib/time";
import { BN_WEEKDAYS, bnTime } from "@/lib/bn";
import { gregorianLabel, hijriLabel, hijriOfDay } from "@/lib/hijri";
import { banglaDate, banglaLabel } from "@/lib/bangla-date";
import { durationBn } from "@/lib/home";
import { WIDGET_DAYS, WIDGET_OPEN_APP, widgetFace, widgetSchedule, widgetText, type WidgetFace } from "@/lib/widget";

const JDK = spawnSync("javac", ["-version"]).status === 0;

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const london = { lat: 51.5074, lng: -0.1278, label: "লন্ডন", tz: "Europe/London" };
/** Dhaka by the district method, with the user's own minutes and the Hijri adjustment people there use. */
const dhakaSettings = (s: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  place: dhaka,
  timeSource: "ifb",
  adjust: { asr: 2, isha: -3 },
  hijriAdjust: -1,
  ...s,
});
const NOW = new Date("2026-12-03T10:00:00+06:00"); // a Thursday
const TODAY: YMD = { y: 2026, m: 12, d: 3 };
const min = (n: number) => n * 60_000;

function faceAt(s: Settings, now: Date, at: number = now.getTime()): WidgetFace {
  return widgetFace(widgetText(widgetSchedule(s, now)), at);
}

test("the widget's days are the app's own: prayer.ts times, the home's three dates, the user's adjustment", () => {
  const s = dhakaSettings();
  const w = widgetSchedule(s, NOW);
  const ts = timeSettings(s, dhaka);
  assert.equal(w.days.length, WIDGET_DAYS);
  assert.equal(w.until, zonedTime(addDays(TODAY, WIDGET_DAYS), "00:00", dhaka.tz).getTime());
  w.days.forEach((day, i) => {
    const d = addDays(TODAY, i);
    const t = dayTimes(ts, d);
    assert.equal(day.start, zonedTime(d, "00:00", dhaka.tz).getTime());
    assert.equal(day.paused, false);
    // the home's heading, word for word
    assert.deepEqual(day.dates, [
      `${BN_WEEKDAYS[weekday(d)]}, ${gregorianLabel(zonedTime(d, "12:00", dhaka.tz), dhaka.tz)}`,
      hijriLabel(hijriOfDay(d, dhaka.tz, -1)),
      banglaLabel(banglaDate(d)),
    ]);
    for (const p of PRAYERS) {
      const found = w.prayers.find((x) => x.at === t[p].getTime());
      assert.ok(found, `${ymdKey(d)} ${p}`);
      assert.equal(found.name, PRAYER_BN[p]);
      assert.equal(found.time, bnTime(t[p], dhaka.tz));
    }
  });
  // the first day's dates as the home shows them this morning
  assert.deepEqual(w.days[0].dates, ["বৃহস্পতিবার, ৩ ডিসেম্বর ২০২৬", "২২ জমাদিউস সানি ১৪৪৮ হিজরি", "১৮ অগ্রহায়ণ ১৪৩৩ বঙ্গাব্দ"]);
  // five prayers a day, and the Fajr after the last day's Isha, in order
  assert.equal(w.prayers.length, WIDGET_DAYS * 5 + 1);
  assert.ok(w.prayers.every((p, i) => i === 0 || w.prayers[i - 1].at < p.at));
  assert.equal(w.prayers[w.prayers.length - 1].at, dayTimes(ts, addDays(TODAY, WIDGET_DAYS)).fajr.getTime());
  // every number the widget shows is in Bengali digits (the shown fields: a day's dates, a prayer's name and
  // time, a note's text; the rest are milliseconds and flags the phone reads)
  const shown = widgetText(w).split("\n").slice(2).map((l) => {
    const f = l.split("\t");
    return f.slice(f[0] === "prayer" ? 2 : 3).join(" ");
  });
  assert.ok(shown.join(" ").includes("ফজরের সময় শেষ"));
  assert.doesNotMatch(shown.join(" "), /[0-9]/);
});

test("the next prayer, its time and the minutes until it, as the home counts them", () => {
  const s = dhakaSettings();
  const t = dayTimes(timeSettings(s, dhaka), TODAY);
  const f = faceAt(s, NOW);
  assert.equal(f.ready, true);
  assert.equal(f.name, "যোহর");
  assert.equal(f.time, bnTime(t.dhuhr, dhaka.tz));
  assert.equal(f.wait, `${durationBn(t.dhuhr.getTime() - NOW.getTime(), "up")} পরে`);
  assert.equal(faceAt(s, NOW, t.dhuhr.getTime() - min(40)).wait, "৪০ মিনিট পরে");
  assert.equal(faceAt(s, NOW, t.dhuhr.getTime() - min(80)).wait, "১ ঘণ্টা ২০ মিনিট পরে");
  assert.equal(faceAt(s, NOW, t.dhuhr.getTime() - min(120)).wait, "২ ঘণ্টা পরে");
  // the last minute, and the moment itself: then it is Asr's turn
  assert.equal(faceAt(s, NOW, t.dhuhr.getTime() - 1).wait, "১ মিনিট পরে");
  assert.equal(faceAt(s, NOW, t.dhuhr.getTime()).name, "আসর");
  // the user's minutes are in: Asr two minutes later than calculated
  assert.equal(faceAt(s, NOW, t.dhuhr.getTime()).time, bnTime(t.asr, dhaka.tz));
  assert.equal(
    t.asr.getTime() - dayTimes(timeSettings({ ...s, adjust: {} }, dhaka), TODAY).asr.getTime(),
    min(2),
  );
  assert.equal(f.spoken, `পরবর্তী নামাজ যোহর, ${f.time}, ${f.wait}। ${f.dates.join("। ")}।`);
});

test("after Isha the next is tomorrow's Fajr; at midnight the dates move on, the prayer doesn't", () => {
  const s = dhakaSettings();
  const ts = timeSettings(s, dhaka);
  const t = dayTimes(ts, TODAY);
  const fajr = dayTimes(ts, addDays(TODAY, 1)).fajr;
  const evening = faceAt(s, NOW, t.isha.getTime() + min(1));
  assert.equal(evening.name, "ফজর");
  assert.equal(evening.time, bnTime(fajr, dhaka.tz));
  assert.equal(evening.dates[0], "বৃহস্পতিবার, ৩ ডিসেম্বর ২০২৬");
  const midnight = zonedTime(addDays(TODAY, 1), "00:00", dhaka.tz).getTime();
  assert.equal(faceAt(s, NOW, midnight - 1).dates[0], "বৃহস্পতিবার, ৩ ডিসেম্বর ২০২৬");
  const night = faceAt(s, NOW, midnight);
  assert.equal(night.name, "ফজর");
  assert.equal(night.time, bnTime(fajr, dhaka.tz));
  assert.equal(night.wait, `${durationBn(fajr.getTime() - midnight, "up")} পরে`);
  assert.deepEqual(night.dates, ["শুক্রবার, ৪ ডিসেম্বর ২০২৬", "২৩ জমাদিউস সানি ১৪৪৮ হিজরি", "১৯ অগ্রহায়ণ ১৪৩৩ বঙ্গাব্দ"]);
});

test("Friday's Dhuhr is named as the home's prayer card names it", () => {
  const s = dhakaSettings();
  const friday = addDays(TODAY, 1);
  const t = dayTimes(timeSettings(s, dhaka), friday);
  const f = faceAt(s, NOW, t.ends.fajr.getTime() + min(30));
  assert.equal(f.dates[0].split(",")[0], "শুক্রবার");
  assert.equal(f.name, PRAYER_BN.dhuhr);
  assert.equal(f.time, bnTime(t.dhuhr, dhaka.tz));
});

test("Fajr's end shows while its time runs, and only then", () => {
  const s = dhakaSettings();
  const t = dayTimes(timeSettings(s, dhaka), TODAY);
  const line = `ফজরের সময় শেষ ${bnTime(t.ends.fajr, dhaka.tz)}`;
  assert.equal(faceAt(s, NOW, t.fajr.getTime() - 1).note, "");
  assert.equal(faceAt(s, NOW, t.fajr.getTime()).note, line);
  const during = faceAt(s, NOW, t.fajr.getTime() + min(10));
  assert.equal(during.note, line);
  assert.equal(during.name, "যোহর");
  assert.match(during.spoken, new RegExp(`। ${line}। বৃহস্পতিবার`));
  assert.equal(faceAt(s, NOW, t.ends.fajr.getTime() - 1).note, line);
  assert.equal(faceAt(s, NOW, t.ends.fajr.getTime()).note, "");
});

test("on a day the reminders are paused, the next prayer and its time without a wait or Fajr's end (as on the home)", () => {
  const s = dhakaSettings({ pause: { until: "2026-12-04", scope: "salah" } });
  const w = widgetSchedule(s, NOW);
  assert.deepEqual(w.days.slice(0, 3).map((d) => d.paused), [true, true, false]);
  const ts = timeSettings(s, dhaka);
  const t = dayTimes(ts, TODAY);
  const f = faceAt(s, NOW, t.fajr.getTime() + min(10));
  assert.equal(f.ready, true);
  assert.equal(f.name, "যোহর");
  assert.equal(f.wait, "");
  assert.equal(f.note, "");
  assert.equal(f.spoken, `পরবর্তী নামাজ যোহর, ${f.time}। ${f.dates.join("। ")}।`);
  // the day after the pause counts again
  const after = dayTimes(ts, addDays(TODAY, 2));
  assert.equal(faceAt(s, NOW, after.fajr.getTime() + min(10)).note, `ফজরের সময় শেষ ${bnTime(after.ends.fajr, dhaka.tz)}`);
  assert.notEqual(faceAt(s, NOW, after.fajr.getTime() + min(10)).wait, "");
  // "এখনই চালু করুন": a pause that ended yesterday is no pause
  assert.equal(widgetSchedule({ ...s, pause: { until: "2026-12-02", scope: "all" } }, NOW).days[0].paused, false);
});

test("when the handed days run out the widget asks for the app instead of guessing", () => {
  const s = dhakaSettings();
  const w = widgetSchedule(s, NOW);
  const text = widgetText(w);
  const last = dayTimes(timeSettings(s, dhaka), addDays(TODAY, WIDGET_DAYS - 1));
  // after the last day's Isha: the Fajr after it, until the day ends
  const late = widgetFace(text, last.isha.getTime() + min(5));
  assert.equal(late.ready, true);
  assert.equal(late.name, "ফজর");
  assert.equal(widgetFace(text, w.until - 1).ready, true);
  assert.deepEqual(widgetFace(text, w.until), WIDGET_OPEN_APP);
  assert.deepEqual(widgetFace(text, w.until + min(600)), WIDGET_OPEN_APP);
  // before the first day (a clock set back): not a guess either
  assert.deepEqual(widgetFace(text, w.days[0].start - 1), WIDGET_OPEN_APP);
  // nothing handed yet, no place, a text from elsewhere or damaged
  assert.deepEqual(widgetFace("", NOW.getTime()), WIDGET_OPEN_APP);
  assert.deepEqual(faceAt({ ...DEFAULT_SETTINGS }, NOW), WIDGET_OPEN_APP);
  assert.deepEqual(widgetFace(text.replace("tazkirah-widget\t1", "tazkirah-widget\t2"), NOW.getTime()), WIDGET_OPEN_APP);
  assert.deepEqual(widgetFace(text.split("\n").filter((l) => !l.startsWith("until")).join("\n"), NOW.getTime()), WIDGET_OPEN_APP);
  assert.equal(WIDGET_OPEN_APP.name, "অ্যাপ খুলুন");
});

test("outside Bangladesh no Bangla date; the times follow the place's own clock across a change of the clocks", () => {
  const s: Settings = { ...DEFAULT_SETTINGS, place: london, method: "mwl" };
  const now = new Date("2026-10-20T12:00:00Z");
  const w = widgetSchedule(s, now);
  assert.equal(w.days[0].dates[2], "");
  const f = widgetFace(widgetText(w), now.getTime());
  assert.equal(f.dates.length, 2);
  assert.match(f.dates[1], /হিজরি$/);
  // British summer time ends on 25 October: the days still start at midnight there, 25 hours that day
  const i = w.days.findIndex((d) => d.dates[0].includes("২৫ অক্টোবর"));
  assert.equal(w.days[i + 1].start - w.days[i].start, 25 * 3600_000);
  const d = ymdIn(new Date(w.days[i + 1].start), london.tz);
  assert.deepEqual(d, { y: 2026, m: 10, d: 26 });
  const t = dayTimes(timeSettings(s, london), d);
  assert.equal(widgetFace(widgetText(w), t.dhuhr.getTime() - min(1)).time, bnTime(t.dhuhr, london.tz));
});

test("a name or date never breaks the text's lines or fields", () => {
  const text = widgetText({
    until: 2000,
    days: [{ start: 0, paused: false, dates: ["এক\tদুই", "তিন\nচার", ""] }],
    prayers: [{ at: 1000, name: "নাম\r\nভাঙা", time: "১:০০" }],
    notes: [],
  });
  assert.equal(text.split("\n").length, 4);
  const f = widgetFace(text, 500);
  assert.deepEqual(f.dates, ["এক দুই", "তিন চার"]);
  assert.equal(f.name, "নাম ভাঙা");
  assert.equal(f.wait, "১ মিনিট পরে");
});

/** A small seeded generator, so a failure can be run again. */
function random(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}

test("the phone reads the handed days as the app does (WidgetFace.java)", { skip: !JDK && "no JDK here" }, () => {
  const rnd = random(20261203);
  const cases: { text: string; moments: number[] }[] = [];
  for (const [s, now] of [
    [dhakaSettings(), NOW],
    [dhakaSettings({ pause: { until: "2026-12-05", scope: "all" }, timeSource: "calc" }), NOW],
    [{ ...DEFAULT_SETTINGS, place: london, method: "mwl" } as Settings, new Date("2026-10-20T12:00:00Z")],
  ] as const) {
    const w = widgetSchedule(s, now);
    const moments = new Set<number>([0, w.days[0].start - 1, w.until - 1, w.until, w.until + 1]);
    for (const p of w.prayers) for (const d of [-min(1) - 1, -1, 0, 1, 30_000]) moments.add(p.at + d);
    for (const d of w.days) for (const x of [-1, 0, 1]) moments.add(d.start + x);
    for (const n of w.notes) for (const x of [-1, 0, 1]) moments.add(n.from + x).add(n.until + x);
    for (let i = 0; i < 300; i++) moments.add(Math.floor(w.days[0].start + rnd() * (w.until - w.days[0].start + min(60))));
    cases.push({ text: widgetText(w), moments: [...moments] });
  }
  // nothing handed, or a text from another version
  cases.push({ text: "", moments: [NOW.getTime()] }, { text: "tazkirah-widget\t2\nuntil\t9", moments: [1] });
  const dir = mkdtempSync(join(tmpdir(), "widget-"));
  try {
    const java = "android/app/src/main/java/app/tazkirah";
    execFileSync("javac", ["-d", dir, `${java}/WidgetFace.java`, `${java}/Bn.java`, "tests/java/WidgetParity.java"], { stdio: "pipe" });
    let compared = 0;
    for (const c of cases) {
      const input = [Buffer.from(c.text, "utf8").toString("base64"), ...c.moments.map(String)].join("\n");
      const out = execFileSync("java", ["-cp", dir, "app.tazkirah.WidgetParity"], { input, encoding: "utf8", maxBuffer: 64 << 20, stdio: ["pipe", "pipe", "pipe"] })
        .trim()
        .split("\n")
        .map((l) => Buffer.from(l, "base64").toString("utf8"));
      assert.equal(out.length, c.moments.length);
      c.moments.forEach((m, i) => {
        const f = widgetFace(c.text, m);
        const row = [f.ready ? "1" : "0", f.name, f.time, f.wait, f.note, f.dates.join(" | "), f.spoken].join("\t");
        assert.equal(out[i], row, `at ${m}`);
        compared++;
      });
    }
    assert.ok(compared > 2000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
