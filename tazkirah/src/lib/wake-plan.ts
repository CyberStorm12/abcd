/**
 * The Android app's Fajr and sehri alarms (opt-in, AppState.alarm): when each rings, until when it may
 * ring (its snoozes too), and what its screen says, worked out from the day's times with the user's
 * settings and handed to the phone (phone-care.ts → android/.../WakeAlarm.java, which rings them with
 * AlarmManager.setAlarmClock). Pure, so it can be tested off the phone.
 *
 * - Fajr: from Fajr's start (before or after it) or before sunrise, every day, never at or after sunrise.
 * - Sehri: Settings.sehriLead minutes before sehri ends (the sehri reminder's own lead), on the days of
 *   Ramadan, and on the voluntary fasts the fasting deed reminds of (schedule.ts fastOn: none on the Eids
 *   or the days of tashriq). Never at or after sehri's end.
 * - Neither on a day whose reminders of that deed are paused (Settings.pause, schedule.ts isPaused). A pause
 *   of the prayers' reminders stops the Fajr alarm; the sehri alarm stops only with a pause of all of them.
 * - Snoozes: SNOOZE_MIN minutes, at most MAX_SNOOZES, never past the alarm's limit (nextSnooze, which
 *   WakeAlarm.canSnooze follows).
 * - Never in the mosque: none during the jamaat silence, nor a snooze into it (fitAlarms).
 * - One already past when the phone first gets it is let pass, not rung late (letPass, as WakeAlarm.replace).
 */
import { DEED_BY_ID, type FastKind } from "@/content/deeds";
import type { AppState } from "./store";
import type { Settings } from "./settings";
import { dayTimes, timeSettings, type DayTimes } from "./prayer";
import { deedOf, fastOn, isPaused, isRamadan } from "./schedule";
import { addDays, ymdIn, ymdKey, type YMD } from "./time";
import { bn, bnTime } from "./bn";
import { FAST_TITLES } from "./message";

export type FajrBase = "fajr" | "sunrise";
/** The alarms as the app keeps them, every part filled in (alarmPrefs). */
export type AlarmPrefs = { fajr: { on: boolean; base: FajrBase; offset: number }; sehri: { on: boolean } };

export const DEFAULT_ALARM: AlarmPrefs = { fajr: { on: false, base: "fajr", offset: 0 }, sehri: { on: false } };

/** When the Fajr alarm may ring (minutes from its base, negative before it): from Fajr's start, or before sunrise. */
export const FAJR_OFFSETS: Record<FajrBase, { min: number; max: number }> = { fajr: { min: -60, max: 60 }, sunrise: { min: -120, max: -10 } };

/** The Fajr alarm's choices, as the app offers them. */
export const FAJR_TIMES: { base: FajrBase; offset: number }[] = [
  { base: "fajr", offset: -30 },
  { base: "fajr", offset: -15 },
  { base: "fajr", offset: 0 },
  { base: "fajr", offset: 10 },
  { base: "fajr", offset: 20 },
  { base: "fajr", offset: 30 },
  { base: "sunrise", offset: -60 },
  { base: "sunrise", offset: -45 },
  { base: "sunrise", offset: -30 },
];

/** "ফজরের ওয়াক্ত শুরু হলে", "ফজরের ওয়াক্ত শুরুর ১৫ মিনিট আগে", "সূর্যোদয়ের ৪৫ মিনিট আগে". */
export function fajrTimeLabel(base: FajrBase, offset: number): string {
  const what = base === "sunrise" ? "সূর্যোদয়ের" : "ফজরের ওয়াক্ত শুরুর";
  if (offset === 0) return base === "sunrise" ? "সূর্যোদয়ে" : "ফজরের ওয়াক্ত শুরু হলে";
  return `${what} ${bn(Math.abs(offset))} মিনিট ${offset < 0 ? "আগে" : "পরে"}`;
}

/** The sehri leads the app offers (Settings.sehriLead keeps 15–120). */
export const SEHRI_LEADS = [15, 20, 30, 45, 60, 75, 90, 120];

export const SNOOZE_MIN = 10;
export const MAX_SNOOZES = 3;
/** An alarm the phone couldn't ring on time still rings up to this late, before its limit (WakeAlarm.LATE_MS). */
export const LATE_MS = 30 * 60_000;

/** The app's alarms (AppState.alarm), whatever an older or damaged state holds: a missing part is off. */
export function alarmPrefs(v: AppState["alarm"] | unknown): AlarmPrefs {
  const a = (v && typeof v === "object" ? v : {}) as NonNullable<AppState["alarm"]>;
  const fajr = a.fajr && typeof a.fajr === "object" ? a.fajr : {};
  const sehri = a.sehri && typeof a.sehri === "object" ? a.sehri : {};
  const base: FajrBase = fajr.base === "sunrise" ? "sunrise" : "fajr";
  const { min, max } = FAJR_OFFSETS[base];
  const offset =
    typeof fajr.offset === "number" && Number.isInteger(fajr.offset)
      ? Math.max(min, Math.min(max, fajr.offset))
      : base === "sunrise"
        ? -45
        : 0;
  return { fajr: { on: fajr.on === true, base, offset }, sehri: { on: sehri.on === true } };
}

/** One alarm as the phone rings it (WakeAlarm.java). */
export type WakeAlarm = {
  /** stable for its day and kind: one rung (or snoozed) is known by it */
  id: number;
  kind: "fajr" | "sehri";
  /** epoch ms */
  at: number;
  /** epoch ms: it never rings at or after this, snoozes included (sehri's end; sunrise) */
  until: number;
  title: string;
  /** under the title: "সাহরি শেষ (ফজর) ৫:০৩", "ওয়াক্ত শুরু ৫:০৩ · সূর্যোদয় ৬:১৯" */
  line: string;
  /** above the title: the fast it is for; "" for Fajr's */
  deed: string;
  snoozeMin: number;
  snoozes: number;
};

/** When a snoozed alarm rings again: SNOOZE_MIN from now, while a snooze is left and that is before its limit; else null. */
export function nextSnooze(alarm: Pick<WakeAlarm, "until" | "snoozeMin" | "snoozes">, count: number, now: number): number | null {
  const at = now + alarm.snoozeMin * 60_000;
  return count < alarm.snoozes && at < alarm.until ? at : null;
}

const alarmId = (day: string, kind: WakeAlarm["kind"]) => {
  let h = 2166136261;
  for (const c of `${day}|wake|${kind}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 1) || 1;
};

/** The sehri alarm's lead: the sehri reminder's (Settings.sehriLead), as sanitizeSettings keeps it. */
export function sehriLeadOf(settings: Pick<Settings, "sehriLead">): number {
  const v = settings.sehriLead;
  return typeof v === "number" && Number.isInteger(v) ? Math.max(15, Math.min(120, v)) : 45;
}

/**
 * The fast whose sehri the alarm wakes for on `ymd`: Ramadan's (whatever the deeds), else a voluntary
 * fast the fasting deed reminds of; none on a day paused for that deed. With its name, as the screen says it.
 */
export function sehriFast(settings: Settings, ymd: YMD): { deedId: "ramadan" | "fasting-sunnah"; name: string } | null {
  const day = ymdKey(ymd);
  if (isRamadan(settings, ymd)) return isPaused(settings, "ramadan", day) ? null : { deedId: "ramadan", name: DEED_BY_ID.ramadan.title };
  const deed = deedOf("fasting-sunnah");
  if (!deed || deed.schedule.type !== "time" || !settings.deeds.includes(deed.id) || isPaused(settings, deed.id, day)) return null;
  const fast = fastOn(settings, ymd, deed.schedule.days);
  return fast ? { deedId: "fasting-sunnah", name: FAST_TITLES[fast.occasion as FastKind] } : null;
}

/**
 * Every alarm from today to the end of the `days`-th day, by time. One already past stays until its limit:
 * the phone rings one it held and couldn't ring on time up to LATE_MS late (WakeAlarm.next), and a snooze
 * of it goes on (WakeAlarm.replace ends the snooze of an alarm no longer in the list: turned off, paused).
 * A Fajr alarm a minute or less from that morning's sehri alarm is left out: the sehri one wakes the user
 * already (sehri ends at the exact dawn rounded down, Fajr's prayer begins at it rounded up, so the same
 * lead puts the two a minute apart on most days).
 */
export function wakePlan(settings: Settings, prefs: AlarmPrefs, now: Date, days: number): WakeAlarm[] {
  const place = settings.place;
  if (!place || (!prefs.fajr.on && !prefs.sehri.on)) return [];
  const ts = timeSettings(settings, place);
  const tz = place.tz;
  const today = ymdIn(now, tz);
  const t0 = now.getTime();
  const out: WakeAlarm[] = [];
  const lead = sehriLeadOf(settings);
  for (let i = 0; i < days; i++) {
    const ymd = addDays(today, i);
    const day = ymdKey(ymd);
    let times: DayTimes | null = null;
    const t = () => (times ??= dayTimes(ts, ymd));
    const add = (kind: WakeAlarm["kind"], at: number, until: number, title: string, line: string, deed: string) => {
      if (!Number.isFinite(at) || !Number.isFinite(until) || at >= until || t0 >= until) return;
      out.push({ id: alarmId(day, kind), kind, at, until, title, line, deed, snoozeMin: SNOOZE_MIN, snoozes: MAX_SNOOZES });
    };
    const fast = prefs.sehri.on ? sehriFast(settings, ymd) : null;
    if (fast) {
      const end = t().sehri;
      add("sehri", end.getTime() - lead * 60_000, end.getTime(), "সাহরির সময়", `সাহরি শেষ (ফজর) ${bnTime(end, tz)}`, fast.name);
    }
    if (prefs.fajr.on && !isPaused(settings, "salah", day)) {
      const { fajr, sunrise } = t();
      const at = (prefs.fajr.base === "sunrise" ? sunrise : fajr).getTime() + prefs.fajr.offset * 60_000;
      const sehri = out.find((a) => a.kind === "sehri" && a.id === alarmId(day, "sehri"));
      if (!sehri || Math.abs(sehri.at - at) > 60_000) {
        add("fajr", at, sunrise.getTime(), "ফজর", `ওয়াক্ত শুরু ${bnTime(fajr, tz)} · সূর্যোদয় ${bnTime(sunrise, tz)}`, "");
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Which alarms of a new list for the phone (`next`) are already past and must be let pass rather than rung
 * late: each one the phone didn't hold before its time came (`before`: the list it held) — just turned on,
 * a pause just ended, its time moved earlier, notifications allowed only now. Only an alarm the phone held
 * and missed (it was off, say) rings late. WakeAlarm.replace does this on the phone; this is its rule.
 */
export function letPass(before: Pick<WakeAlarm, "id" | "at">[], next: Pick<WakeAlarm, "id" | "at">[], now: number): number[] {
  const held = new Map(before.map((a) => [a.id, a.at]));
  return next.filter((a) => a.at <= now && !((held.get(a.id) ?? Infinity) <= now)).map((a) => a.id);
}

/**
 * The alarms beside the jamaat silence (quiet-plan.ts windows), as the phone gets them: an alarm never
 * sounds in the mosque, so one whose time falls in a window is left out (its jamaat has the user up
 * already), and every other one's limit, its snoozes', ends where the next window begins.
 */
export function fitAlarms(alarms: WakeAlarm[], windows: { start: number; end: number }[]): WakeAlarm[] {
  const out: WakeAlarm[] = [];
  for (const a of alarms) {
    if (windows.some((w) => w.start <= a.at && a.at < w.end)) continue;
    const until = windows.reduce((limit, w) => (w.start > a.at && w.start < limit ? w.start : limit), a.until);
    out.push(until === a.until ? a : { ...a, until });
  }
  return out;
}
