/**
 * The reminder pause's dates and words (Settings.pause; schedule.ts isPaused stops the reminders, store.ts
 * setPause sets it). Neutral: no reason is asked, named or implied.
 */
import type { Pause, Settings } from "./settings";
import type { PausedDays } from "./store";
import { bn } from "./bn";
import { addDays, parseYmd, ymdIn, ymdKey } from "./time";

/** The pause's lengths in days, today included ("১ দিন" is today). */
export const PAUSE_DAYS = [1, 3, 5, 7, 10];
/** How far ahead a pause's last day can be picked: the phone arranges this many days (notify-plan.ts DAYS_AHEAD). */
export const PAUSE_MAX_DAYS = 60;

/** The date it is where the user lives ("YYYY-MM-DD"): the place's zone, else the device's. */
export function localToday(settings: Pick<Settings, "place">, now: Date): string {
  return ymdKey(ymdIn(now, settings.place?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone));
}

/** The last day of a pause of `days` days from `today`, today included. */
export function pauseUntil(today: string, days: number): string {
  return ymdKey(addDays(parseYmd(today), Math.max(1, days) - 1));
}

/** The pause going on `today`, or null: none, or its last day is past. */
export function activePause(p: Pause | null | undefined, today: string): Pause | null {
  return p && p.until >= today ? p : null;
}

/** "৭ ডিসেম্বর": a local date as the pause's lines name it. */
export function dayMonthBn(day: string): string {
  const { y, m, d } = parseYmd(day);
  return bn(new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "long", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d)));
}

/** What a pause covers, in its own words. */
export const PAUSE_SCOPE_BN: Record<Pause["scope"], string> = { salah: "শুধু নামাজের", all: "সব" };

/** The home's line: "বিরতি চলছে — ৭ ডিসেম্বর পর্যন্ত", with "(শুধু নামাজের)" when the other reminders still come. */
export function pauseLine(p: Pause): string {
  return `বিরতি চলছে${p.scope === "salah" ? ` (${PAUSE_SCOPE_BN.salah})` : ""} — ${dayMonthBn(p.until)} পর্যন্ত`;
}

/**
 * Whether reminders were paused on `day`, either scope (the week strip's, and the automatic qada count's: it
 * adds nothing for such a day): the days noted (AppState.pauses), and today while a pause goes on. Re-exported
 * by store.ts, where it was first.
 */
export function pausedOn(s: { pauses?: PausedDays[]; settings: Pick<Settings, "pause"> }, day: string, today: string): boolean {
  if ((Array.isArray(s.pauses) ? s.pauses : []).some((p) => p.from <= day && day <= p.until)) return true;
  const p = s.settings.pause;
  return day === today && Boolean(p && today <= p.until);
}
