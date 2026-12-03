/**
 * The home's prayer card and reminder list, worked out without the screen (components/today.tsx shows them):
 * which prayer's time is running now, the sun's three moments named in Muslim 831, today's reminders with
 * the passage each brings, and the next few still to come.
 */
import type { PrayerName } from "@/content/deeds";
import type { LibraryPassage } from "@/content/library-types";
import { dayTimes, sunTransit, type DayTimes, type TimeSettings } from "./prayer";
import { occurrencesOn, passagesForDay, type Occurrence } from "./schedule";
import { PRAYERS, type Settings } from "./settings";
import { addDays, ymdIn, ymdKey, type YMD } from "./time";
import { bn } from "./bn";

/* ───────────── the prayer card's headline ───────────── */

/**
 * The prayer whose time is running at `now`, on the prayer-day whose times are `t` (`nextFajr`: the next
 * day's Fajr, where Isha's time runs to): from its start to its end, sunrise for Fajr. null between sunrise
 * and Dhuhr, and in the minute or two a district's edges or the user's own minutes leave between two times.
 */
export function runningPrayer(t: DayTimes, nextFajr: Date, now: Date): PrayerName | null {
  const at = now.getTime();
  for (const p of PRAYERS) {
    const start = t[p].getTime();
    const end = p === "isha" ? nextFajr.getTime() : t.ends[p].getTime();
    if (Number.isFinite(start) && Number.isFinite(end) && start <= at && at < end) return p;
  }
  return null;
}

/**
 * What the prayer card leads with. The prayer whose time is running, while it isn't ticked: until its end
 * (`ends`), except Isha, whose end the app never names (by the default Hanafi reckoning it lasts until Fajr);
 * for Isha only `midnight`, the middle of the night, while it is still ahead. Otherwise the next prayer and
 * when it begins. `paused`: the prayers' reminders are paused (settings.pause, either scope), for days the
 * user may not be praying, whose reason is never asked: then only the next prayer, never the one due now.
 */
export type Headline =
  | { kind: "now"; prayer: PrayerName; ends: Date | null; midnight: Date | null }
  | { kind: "next"; prayer: PrayerName; at: Date };

export function prayerHeadline(t: DayTimes, nextFajr: Date, ticked: PrayerName[], now: Date, paused = false): Headline | null {
  const running = paused ? null : runningPrayer(t, nextFajr, now);
  if (running && !ticked.includes(running)) {
    if (running === "isha") return { kind: "now", prayer: "isha", ends: null, midnight: now < t.middleOfNight ? t.middleOfNight : null };
    return { kind: "now", prayer: running, ends: t.ends[running], midnight: null };
  }
  const next = PRAYERS.find((p) => t[p] > now);
  if (next) return { kind: "next", prayer: next, at: t[next] };
  return Number.isFinite(nextFajr.getTime()) ? { kind: "next", prayer: "fajr", at: nextFajr } : null;
}

/**
 * "১ ঘণ্টা ২০ মিনিট". What is left of a prayer's time counts its minutes down (never more than there is:
 * "১ মিনিটের কম" in the last one); the wait for one to begin counts them up.
 */
export function durationBn(ms: number, round: "down" | "up"): string {
  const mins = Math.max(0, round === "down" ? Math.floor(ms / 60_000) : Math.ceil(ms / 60_000));
  if (round === "down" && mins === 0) return "১ মিনিটের কম";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${bn(m)} মিনিট`;
  return m ? `${bn(h)} ঘণ্টা ${bn(m)} মিনিট` : `${bn(h)} ঘণ্টা`;
}

/* ───────────── the sun's moments ───────────── */

/**
 * Sunrise, the sun at its height and sunset on `ymd`: the three moments named in Muslim 831, taken from the
 * day's own times (prayer.ts), each on the side that is never wrong where those times hold. Sunrise is when
 * Fajr's time ends (the district's earliest with the district method, rounded down; the user's minutes only
 * ever earlier). The sun at its height is its transit, the district's latest, rounded up (sunTransit). Sunset
 * is the day's iftar: Maghrib's exact time rounded up, the district's latest, with the user's later minutes,
 * so the home never shows a sunset before the iftar or the Maghrib it shows (a method whose Maghrib comes
 * minutes after sunset shows that Maghrib).
 */
export function sunMoments(s: TimeSettings, ymd: YMD, t: DayTimes = dayTimes(s, ymd)): { sunrise: Date; noon: Date; sunset: Date } {
  return { sunrise: t.ends.fajr, noon: sunTransit(s, ymd), sunset: t.iftar };
}

/* ───────────── today's reminders ───────────── */

/** The reminder library's passages by deed (the app has it on the phone; the web home gets their refs only). */
export type Lib = Record<string, LibraryPassage[]>;

/** A reminder on the home, with the passage it brings (null without the library). */
export type DayReminder = { o: Occurrence; passage: LibraryPassage | null };

/**
 * The day's reminders by the clock, from midnight to midnight where the user lives. A night's reminders
 * can belong to the day before or after (Isha's follow-up after midnight, the last third before it), so
 * those days are looked at too. A ticked prayer's "time is running out" reminder is left out: the phone
 * and the server don't send it. `passage`: what each one brings, chosen as they choose it (only with the
 * library).
 */
export function todaysReminders(settings: Settings, tracks: Record<string, PrayerName[]>, today: YMD, library: Lib | null): DayReminder[] {
  if (!settings.place) return [];
  const tz = settings.place.tz;
  const key = ymdKey(today);
  const ticked = (o: Occurrence) => o.prayer !== undefined && (tracks[o.day] ?? []).includes(o.prayer);
  const out: DayReminder[] = [];
  for (const day of [addDays(today, -1), today, addDays(today, 1)]) {
    // the passages are chosen from the day's whole list, as when it was scheduled
    const occ = occurrencesOn(settings, day);
    const chosen = library ? passagesForDay(occ, library, settings.tone, day) : [];
    occ.forEach((o, i) => {
      if (ymdKey(ymdIn(o.at, tz)) === key && !(o.kind === "followup" && ticked(o))) out.push({ o, passage: chosen[i] ?? null });
    });
  }
  return out.sort((a, b) => a.o.at.getTime() - b.o.at.getTime());
}

/** How many of the reminders still to come the home lists. */
export const NEXT_COUNT = 3;

/**
 * The next main reminders still to come (no "time is running out" follow-up), today's and then tomorrow's
 * by the clock, at most `count`. `tomorrow`: it comes after today's midnight. `todays`: today's list, when
 * it is at hand already.
 */
export function nextReminders(
  settings: Settings,
  tracks: Record<string, PrayerName[]>,
  today: YMD,
  now: Date,
  library: Lib | null,
  count = NEXT_COUNT,
  todays: DayReminder[] = todaysReminders(settings, tracks, today, library),
): (DayReminder & { tomorrow: boolean })[] {
  const ahead = (list: DayReminder[], tomorrow: boolean) => list.filter((r) => r.o.kind === "main" && r.o.at > now).map((r) => ({ ...r, tomorrow }));
  const first = ahead(todays, false);
  if (first.length >= count) return first.slice(0, count);
  return [...first, ...ahead(todaysReminders(settings, tracks, addDays(today, 1), library), true)].slice(0, count);
}

/* ───────────── the web's library, refs only ───────────── */

/**
 * What choosing a day's passages reads of each (schedule.ts passagesForDay): the web home has no library on
 * the device, so its page sends these few fields (some 24 kB) to link each reminder to its passage.
 */
export type SlimPassage = { r: string; t: LibraryPassage["tone"]; p?: PrayerName[]; o?: NonNullable<LibraryPassage["occasions"]> };

export function slimLibrary(deeds: Lib): Record<string, SlimPassage[]> {
  const out: Record<string, SlimPassage[]> = {};
  for (const [id, list] of Object.entries(deeds)) {
    out[id] = list.map((x) => ({ r: x.ref, t: x.tone, ...(x.prayers?.length ? { p: x.prayers } : {}), ...(x.occasions?.length ? { o: x.occasions } : {}) }));
  }
  return out;
}

/**
 * The slim library as the choosing takes it. Only the ref is real besides what the choosing reads, so the
 * home uses only the ref of what it chose (its link); the reminder's page shows the passage itself.
 */
export function fromSlim(slim: Record<string, SlimPassage[]>): Lib {
  const out: Lib = {};
  for (const [id, list] of Object.entries(slim)) {
    out[id] = list.map((x) => ({
      ref: x.r,
      kind: x.r.startsWith("q:") ? "quran" : "hadith",
      tone: x.t,
      ...(x.p ? { prayers: x.p } : {}),
      ...(x.o ? { occasions: x.o } : {}),
      citation: "",
      ar: "",
      bn: "",
      en: "",
      excerpt: null,
      grade: null,
    }));
  }
  return out;
}
