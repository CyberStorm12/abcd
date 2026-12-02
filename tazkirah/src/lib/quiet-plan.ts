/**
 * The phone quiet for the mosque's jamaat in the Android app (opt-in per prayer, AppState.quiet): the
 * windows, from QUIET_BEFORE_MIN before each chosen jamaat for the chosen length, worked out here and
 * handed to the phone (phone-care.ts → android/.../QuietTimes.java, which puts it on vibrate, or Do Not
 * Disturb with alarms sounding, and back). Pure, so it can be tested off the phone. Time only, never location.
 *
 * - A prayer's: the mosque's jamaat time (Settings.jamaat); an Isha jamaat after midnight is that night's.
 * - Friday's Dhuhr is Jumu'ah: its own (Settings.jamaat.jumuah) when chosen, never the weekday Dhuhr's.
 * - Tarawih: the mosque's time (Settings.tarawih) on the nights the Ramadan deed reminds of it (schedule.ts).
 * - None on a day the prayers' reminders are paused (Settings.pause, schedule.ts isPaused).
 * - Windows that touch or nearly do (MERGE_GAP_MIN) are one: the phone isn't let ring for a moment between.
 */
import type { PrayerName } from "@/content/deeds";
import type { AppState } from "./store";
import { PRAYERS, type Settings } from "./settings";
import { dayTimes, timeSettings, type DayTimes } from "./prayer";
import { isPaused, occurrencesOn } from "./schedule";
import { addDays, weekday, ymdIn, ymdKey, zonedTime } from "./time";

export type QuietKey = PrayerName | "jumuah" | "tarawih";
export const QUIET_KEYS: QuietKey[] = [...PRAYERS, "jumuah", "tarawih"];
/** Which length a jamaat goes by: the five prayers share one. */
export type QuietLength = "prayer" | "jumuah" | "tarawih";
export const lengthOf = (k: QuietKey): QuietLength => (k === "jumuah" || k === "tarawih" ? k : "prayer");

export type QuietPrefs = { on: Record<QuietKey, boolean>; minutes: Record<QuietLength, number>; dnd: boolean };

/** How long each stays quiet unless the user chose otherwise. */
export const QUIET_MINUTES: Record<QuietLength, number> = { prayer: 15, jumuah: 40, tarawih: 60 };
/** The lengths offered (and kept: an older or damaged value is the nearest of these limits). */
export const QUIET_CHOICES: Record<QuietLength, number[]> = {
  prayer: [10, 15, 20, 30, 45],
  jumuah: [30, 40, 50, 60, 75, 90],
  tarawih: [30, 45, 60, 75, 90, 120],
};
/** Quiet from this long before the jamaat. */
export const QUIET_BEFORE_MIN = 2;
/** Windows this close are one. */
export const MERGE_GAP_MIN = 5;

/** The app's choices (AppState.quiet), whatever an older or damaged state holds: a missing jamaat is off. */
export function quietPrefs(v: AppState["quiet"] | unknown): QuietPrefs {
  const q = (v && typeof v === "object" ? v : {}) as NonNullable<AppState["quiet"]>;
  const on = (q.on && typeof q.on === "object" ? q.on : {}) as Partial<Record<QuietKey, unknown>>;
  const minutes = (q.minutes && typeof q.minutes === "object" ? q.minutes : {}) as Partial<Record<QuietLength, unknown>>;
  const length = (k: QuietLength) => {
    const m = minutes[k];
    const choices = QUIET_CHOICES[k];
    return typeof m === "number" && Number.isInteger(m) ? Math.max(choices[0], Math.min(choices[choices.length - 1], m)) : QUIET_MINUTES[k];
  };
  return {
    on: Object.fromEntries(QUIET_KEYS.map((k) => [k, on[k] === true])) as Record<QuietKey, boolean>,
    minutes: { prayer: length("prayer"), jumuah: length("jumuah"), tarawih: length("tarawih") },
    dnd: q.dnd === true,
  };
}

/** Whether any jamaat is chosen (and so the phone has windows to keep). */
export const anyQuiet = (p: QuietPrefs) => QUIET_KEYS.some((k) => p.on[k]);

/** The mosque's time for `k` the app knows ("HH:MM"), or null: the jamaat's (Settings.jamaat), tarawih's (Settings.tarawih). */
export function quietTime(settings: Pick<Settings, "jamaat" | "tarawih">, k: QuietKey): string | null {
  if (k === "tarawih") return settings.tarawih ?? null;
  const jamaat = settings.jamaat ?? {};
  return Object.prototype.hasOwnProperty.call(jamaat, k) ? (jamaat[k] ?? null) : null;
}

export type QuietWindow = {
  /** epoch ms */
  start: number;
  end: number;
  /** the jamaats in it (several when windows were joined) */
  keys: QuietKey[];
};

/** Friday, as `weekday` numbers it. */
const FRIDAY = 5;

/**
 * Every window from yesterday's (an Isha or tarawih after midnight is the night before's) to the end of
 * the `days`-th day, by start; none already over.
 */
export function quietPlan(settings: Settings, prefs: QuietPrefs, now: Date, days: number): QuietWindow[] {
  const place = settings.place;
  if (!place || !anyQuiet(prefs)) return [];
  const tz = place.tz;
  const ts = timeSettings(settings, place);
  const today = ymdIn(now, tz);
  const raw: QuietWindow[] = [];
  const add = (k: QuietKey, at: Date) => {
    const start = at.getTime() - QUIET_BEFORE_MIN * 60_000;
    if (Number.isFinite(start)) raw.push({ start, end: start + prefs.minutes[lengthOf(k)] * 60_000, keys: [k] });
  };
  for (let i = -1; i < days; i++) {
    const ymd = addDays(today, i);
    if (isPaused(settings, "jamaah", ymdKey(ymd))) continue;
    const friday = weekday(ymd) === FRIDAY;
    let times: DayTimes | null = null;
    for (const p of PRAYERS) {
      const hhmm = prefs.on[p] ? quietTime(settings, p) : null;
      // on Friday the mosque prays Jumu'ah at Dhuhr's time, not its weekday Dhuhr
      if (!hhmm || (p === "dhuhr" && friday)) continue;
      let at = zonedTime(ymd, hhmm, tz);
      if (p === "isha" && at < (times ??= dayTimes(ts, ymd)).dhuhr) at = zonedTime(addDays(ymd, 1), hhmm, tz);
      add(p, at);
    }
    const jumuah = friday && prefs.on.jumuah ? quietTime(settings, "jumuah") : null;
    if (jumuah) add("jumuah", zonedTime(ymd, jumuah, tz));
    if (prefs.on.tarawih && settings.tarawih) {
      // the nights the Ramadan deed's tarawih reminder comes on (its pause is the prayers', above)
      const nights = occurrencesOn({ ...settings, deeds: ["ramadan"], oddNights: false, pause: null }, ymd);
      for (const o of nights) if (o.occasion === "tarawih") add("tarawih", o.at);
    }
  }
  raw.sort((a, b) => a.start - b.start);
  const out: QuietWindow[] = [];
  for (const w of raw) {
    const last = out[out.length - 1];
    if (last && w.start <= last.end + MERGE_GAP_MIN * 60_000) {
      last.end = Math.max(last.end, w.end);
      last.keys = [...new Set([...last.keys, ...w.keys])];
    } else {
      out.push({ ...w });
    }
  }
  const t0 = now.getTime();
  const horizon = zonedTime(addDays(today, days), "00:00", tz).getTime();
  return out.filter((w) => w.end > t0 && w.start < horizon);
}

/** The window going on at `now`, if any. */
export function quietNow(windows: QuietWindow[], now: number): QuietWindow | null {
  return windows.find((w) => w.start <= now && now < w.end) ?? null;
}
