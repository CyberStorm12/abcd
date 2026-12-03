/**
 * The home-screen widget's days (Android: android/.../PrayerWidget.java shows them, WidgetFace.java reads them).
 * Every time and date on it is worked out here, by the app's own code, and written as the home writes it: the
 * prayers' times by prayer.ts (the user's method, district, minutes and safe rounding), named as the prayer card
 * names them (Friday's Dhuhr too); the Hijri date by hijri.ts with the user's adjustment; the Bangla one by
 * bangla-date.ts, for a place in Bangladesh. The phone only picks the lines for the moment and counts the
 * minutes to the next prayer.
 *
 * The text handed to the phone, a line each, its fields split by tabs:
 *   tazkirah-widget  1
 *   until   <ms>                             the end of the last day: from then on, "অ্যাপ খুলুন"
 *   day     <ms>  <0|1>  <date>  <date>  <date>
 *                                            a calendar day from its midnight where the user lives, with its three
 *                                            dates (the Bangla one empty outside Bangladesh); 1: the reminders are
 *                                            paused that day, and the wait isn't counted (as on the home)
 *   prayer  <ms>  <name>  <time>             a prayer's start
 *   note    <from ms>  <until ms>  <text>    a line shown while it lasts: Fajr's end, from Fajr until sunrise
 */
import { dayTimes, timeSettings } from "./prayer";
import { PRAYERS, PRAYER_BN, type Settings } from "./settings";
import { addDays, weekday, ymdIn, ymdKey, zonedTime } from "./time";
import { BN_WEEKDAYS, bnTime } from "./bn";
import { gregorianLabel, hijriLabel, hijriOfDay } from "./hijri";
import { banglaDate, banglaLabel, showsBanglaDate } from "./bangla-date";
import { activePause } from "./pause";
import { durationBn } from "./home";

/** How many days the phone is handed: more than the app is ever left closed, short enough to stay quick. */
export const WIDGET_DAYS = 30;
const HEAD = "tazkirah-widget\t1";

export type WidgetDay = { start: number; paused: boolean; dates: [string, string, string] };
export type WidgetPrayer = { at: number; name: string; time: string };
export type WidgetNote = { from: number; until: number; text: string };
export type WidgetSchedule = { until: number; days: WidgetDay[]; prayers: WidgetPrayer[]; notes: WidgetNote[] };

/** The widget's days from today where the user lives, `days` of them; none without a place (the widget then asks for the app). */
export function widgetSchedule(s: Settings, now: Date, days = WIDGET_DAYS): WidgetSchedule {
  const place = s.place;
  if (!place) return { until: 0, days: [], prayers: [], notes: [] };
  const tz = place.tz;
  const ts = timeSettings(s, place);
  const first = ymdIn(now, tz);
  const out: WidgetSchedule = { until: zonedTime(addDays(first, days), "00:00", tz).getTime(), days: [], prayers: [], notes: [] };
  const prayer = (at: Date, name: string) => {
    if (Number.isFinite(at.getTime())) out.prayers.push({ at: at.getTime(), name, time: bnTime(at, tz) });
  };
  for (let i = 0; i < days; i++) {
    const d = addDays(first, i);
    const t = dayTimes(ts, d);
    const paused = Boolean(activePause(s.pause, ymdKey(d)));
    out.days.push({
      start: zonedTime(d, "00:00", tz).getTime(),
      paused,
      dates: [
        // the home's heading: the weekday and the English date, the Hijri date, the Bangla one in Bangladesh
        `${BN_WEEKDAYS[weekday(d)]}, ${gregorianLabel(zonedTime(d, "12:00", tz), tz)}`,
        hijriLabel(hijriOfDay(d, tz, s.hijriAdjust)),
        showsBanglaDate(tz) ? banglaLabel(banglaDate(d)) : "",
      ],
    });
    for (const p of PRAYERS) prayer(t[p], PRAYER_BN[p]);
    // the one time that isn't the next prayer's start: Fajr's ends at sunrise. Not on a paused day, whose
    // card names no prayer due now
    const from = t.fajr.getTime();
    const until = t.ends.fajr.getTime();
    if (!paused && from < until) out.notes.push({ from, until, text: `ফজরের সময় শেষ ${bnTime(t.ends.fajr, tz)}` });
  }
  // the next prayer after the last day's Isha
  prayer(dayTimes(ts, addDays(first, days)).fajr, PRAYER_BN.fajr);
  out.prayers.sort((a, b) => a.at - b.at);
  return out;
}

/** A field as one tab-free line. */
const field = (v: string) => v.replace(/[\t\r\n]+/g, " ");

/** The schedule as the phone keeps it (the format above). */
export function widgetText(w: WidgetSchedule): string {
  return [
    HEAD,
    `until\t${w.until}`,
    ...w.days.map((d) => ["day", d.start, d.paused ? 1 : 0, ...d.dates.map(field)].join("\t")),
    ...w.prayers.map((p) => ["prayer", p.at, field(p.name), field(p.time)].join("\t")),
    ...w.notes.map((n) => ["note", n.from, n.until, field(n.text)].join("\t")),
  ].join("\n");
}

/**
 * What the widget shows at `now` (ms), read from the text as the phone reads it (WidgetFace.java, held to this by
 * tests/widget.test.ts): the next prayer, its time and how long until it ("৪০ মিনিট পরে", not on a paused day),
 * Fajr's end while its time runs, and the day's three dates. Not `ready` once the text is used up, before its
 * first day, or with nothing handed yet: then only "অ্যাপ খুলুন", and the app hands new days as it opens.
 * `spoken` is the whole of it in a sentence, for TalkBack.
 */
export type WidgetFace = { ready: boolean; name: string; time: string; wait: string; note: string; dates: string[]; spoken: string };

export const WIDGET_OPEN_APP: WidgetFace = { ready: false, name: "অ্যাপ খুলুন", time: "", wait: "", note: "", dates: [], spoken: "তাযকিরাহ। অ্যাপ খুলুন।" };

/** A time in the text: whole milliseconds, as the phone reads them (a long). */
const MS = /^-?\d{1,15}$/;

export function widgetFace(text: string, now: number): WidgetFace {
  const lines = text.split("\n").map((l) => l.split("\t"));
  if (lines[0]?.join("\t") !== HEAD) return WIDGET_OPEN_APP;
  let until = 0;
  let day: { start: number; paused: boolean; dates: string[] } | null = null;
  let next: { at: number; name: string; time: string } | null = null;
  let note = "";
  for (const f of lines) {
    if (!MS.test(f[1] ?? "")) continue;
    const a = Number(f[1]);
    if (f[0] === "until") until = a;
    else if (f[0] === "day" && f.length >= 6 && a <= now && (!day || a > day.start)) day = { start: a, paused: f[2] === "1", dates: f.slice(3, 6) };
    else if (f[0] === "prayer" && f.length >= 4 && a > now && (!next || a < next.at)) next = { at: a, name: f[2], time: f[3] };
    else if (f[0] === "note" && f.length >= 4 && !note && MS.test(f[2]) && a <= now && now < Number(f[2])) note = f[3];
  }
  if (now >= until || !day || !next) return WIDGET_OPEN_APP;
  const wait = day.paused ? "" : `${durationBn(next.at - now, "up")} পরে`;
  const dates = day.dates.filter(Boolean);
  const spoken = [`পরবর্তী নামাজ ${next.name}, ${next.time}${wait ? `, ${wait}` : ""}`, note, ...dates].filter(Boolean).join("। ") + "।";
  return { ready: true, name: next.name, time: next.time, wait, note, dates, spoken };
}
