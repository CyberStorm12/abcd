/**
 * Whether the user's reminders reach them, and which come first: what the setup's last step tells
 * the user (and the home screen, which says the same). Pure, so it can be tested off the phone.
 */
import type { AppState } from "./store";
import type { Settings } from "./settings";
import { occurrencesOn, type Occurrence } from "./schedule";
import { addDays, dayIndex, weekday, ymdIn } from "./time";
import { BN_WEEKDAYS } from "./bn";
import { gregorianLabel } from "./hijri";
import { IS_APP } from "./target";

export type Delivery = "on" | "pending-email" | "off";

/**
 * Whether reminders reach the user. In the app: the phone's notification permission, which app.push
 * follows (contract C2). On the web: a push subscription while the browser still allows notifications
 * (`permission`: Notification.permission, ignored in the app) or a verified email; an email still
 * waiting for its link is told apart.
 */
export function deliveryState(app: Pick<AppState, "push" | "emailStatus">, inApp = IS_APP, permission?: string): Delivery {
  if (inApp) return app.push ? "on" : "off";
  if ((app.push && (permission === undefined || permission === "granted")) || app.emailStatus === "verified") return "on";
  return app.emailStatus === "pending" ? "pending-email" : "off";
}

/** How far ahead the first reminder is looked for: over a year, so a monthly or Ramadan-only deed is found too. */
export const FIRST_HORIZON_DAYS = 400;

export type FirstReminders = {
  /** Days from today, where the user lives, to the day of `items` (0: today); -1 when none comes within FIRST_HORIZON_DAYS. */
  offset: number;
  /** That day's reminders still to come, by time. */
  items: Occurrence[];
};

/**
 * The reminders of the first day, by the clock where the user lives, that still has one to come.
 * A day's reminders can fall on the calendar day after it (Isha's follow-up after midnight) or the
 * one before (the last third of the night), so its neighbours are looked at too. A follow-up of a
 * prayer already ticked is left out, as the phone and the server leave it out.
 */
export function firstReminders(
  settings: Settings,
  tracks: AppState["tracks"] | undefined,
  now: Date,
  horizon = FIRST_HORIZON_DAYS,
): FirstReminders {
  const place = settings.place;
  if (!place) return { offset: -1, items: [] };
  const today = ymdIn(now, place.tz);
  const base = dayIndex(today);
  const ticked = (o: Occurrence) => {
    if (o.kind !== "followup" || !o.prayer || !tracks || !Object.prototype.hasOwnProperty.call(tracks, o.day)) return false;
    const done = tracks[o.day];
    return Array.isArray(done) && done.includes(o.prayer);
  };
  let offset = Infinity;
  let items: Occurrence[] = [];
  // a day's reminders fall on it or a neighbour: past the day after the earliest found, none can come before it
  for (let i = -1; i <= horizon + 1 && i <= offset + 1; i++) {
    for (const o of occurrencesOn(settings, addDays(today, i))) {
      if (o.at.getTime() <= now.getTime() || ticked(o)) continue;
      const day = dayIndex(ymdIn(o.at, place.tz)) - base;
      if (day < offset) {
        offset = day;
        items = [o];
      } else if (day === offset) items.push(o);
    }
  }
  if (offset > horizon) return { offset: -1, items: [] };
  return { offset, items: items.sort((a, b) => a.at.getTime() - b.at.getTime()) };
}

/** The line over firstReminders' list, or in its place when there is none. */
export function firstRemindersHeading(first: FirstReminders, tz: string): string {
  if (first.offset < 0 || !first.items.length) return "সামনে কোনো রিমাইন্ডার পাওয়া যায়নি। আমল ও এলাকা আবার দেখে নিন।";
  if (first.offset === 0) return "আজকের বাকি রিমাইন্ডার:";
  if (first.offset === 1) return "আগামীকালের রিমাইন্ডার:";
  const at = first.items[0].at;
  return `প্রথম রিমাইন্ডার ${BN_WEEKDAYS[weekday(ymdIn(at, tz))]}, ${gregorianLabel(at, tz)}:`;
}
