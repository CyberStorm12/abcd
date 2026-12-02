/**
 * The Android app's reminder plan: every reminder of the coming weeks with the text its notification
 * and its full-screen view show, as local-notify.ts hands it to the phone's own reminder chain
 * (android/.../ReminderStore.java). Pure, so it can be tested off the phone.
 */
import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
import type { Library, LibraryPassage } from "@/content/library-types";
import type { AppState, ScreenChoice } from "./store";
import type { Settings } from "./settings";
import type { OverlayReminder } from "./overlay";
import { chosenPrayers, eligiblePassages, isDone, occurrencesOn, passagesForDay, PRAYER_DEEDS, type Occurrence } from "./schedule";
import { fullQuote, reminderTitle, reminderUrl, shortQuote, type ReminderOf } from "./message";
import { dayTimes, prayerEnds, timeSettings } from "./prayer";
import { addDays, weekday, ymdIn, ymdKey, zonedTime } from "./time";
import { TONE_LABEL } from "./tone";
import { recitationOf } from "./recitation";

/** Android holds this many days of reminders, from today; opening the app adds the days after. */
export const DAYS_AHEAD = 60;
/** How late a reminder may still come, as ReminderStore.NOTIFY_LATE_MS on the phone. */
const LATE_MS = 60 * 60_000;
/** A safety cap on the list (every deed together makes about 30 a day); the earliest are kept. */
export const MAX_REMINDERS = 2500;
/** The notification id of a test reminder; no scheduled reminder takes it. */
export const TEST_ID = 7;
export const TEST_SECONDS = 10;
/** Back in the app after this long, the reminders are arranged again (and on a new day, or a permission change). */
export const REFRESH_MS = 6 * 3_600_000;

/** What the plan reads of the app state (`screen` and `done` are unset in a state saved before them). */
export type PlanState = Pick<AppState, "settings" | "tracks" | "overlay" | "recite" | "speak"> & Partial<Pick<AppState, "screen" | "done">>;

/**
 * Which reminders cover the whole screen. A state saved before the choice had only `overlay`: on is all of
 * them, off is none (a new install's is all, as before).
 */
export function screenChoice(s: { overlay?: boolean; screen?: unknown }): ScreenChoice {
  const c = s.screen;
  return c === "salah" || c === "all" || c === "off" ? c : s.overlay === false ? "off" : "all";
}

/** Whether a reminder of `deedId` covers the screen: all do, none do, or the prayers' (salah with its follow-ups, jamaah, Jumu'ah). */
export function coversScreen(s: { overlay?: boolean; screen?: unknown }, deedId: string): boolean {
  const c = screenChoice(s);
  return c === "all" || (c === "salah" && PRAYER_DEEDS.has(deedId));
}

/** Ids the app's other notifications use: the test reminder, the recitation's (RecitationService, and its tap's request code 2). */
const RESERVED = new Set([2, TEST_ID, 4250]);

/** Stable positive 31-bit id per reminder slot (a slot names its day, so the id is the same all that day). */
export function notificationId(slot: string): number {
  let h = 2166136261;
  for (let i = 0; i < slot.length; i++) h = Math.imul(h ^ slot.charCodeAt(i), 16777619);
  const id = h >>> 1 || 1;
  return RESERVED.has(id) ? id + 1 : id;
}

const own = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);
const deedTitle = (id: string) => (own(DEED_BY_ID, id) ? DEED_BY_ID[id].title : "তাযকিরাহ");

/**
 * One reminder as the phone delivers it: its notification (title, `body` in one line, `largeBody`
 * when expanded, `summary` under it) and, per the user's settings, the same passage over the whole
 * screen, its ayahs recited and its Bengali text read aloud.
 */
export function reminderOf(s: PlanState, o: ReminderOf, at: Date, passage: LibraryPassage, id: number): OverlayReminder {
  const translation = s.settings.translation;
  const audio = s.recite && passage.kind === "quran" ? recitationOf(passage.ref) : [];
  const deed = deedTitle(o.deedId);
  const text = fullQuote(passage, translation);
  return {
    id,
    at: at.getTime(),
    title: reminderTitle(o),
    deed,
    text,
    citation: passage.citation,
    tone: passage.tone,
    toneLabel: TONE_LABEL[passage.tone],
    url: reminderUrl(o, passage.ref),
    screen: coversScreen(s, o.deedId),
    ...(audio.length ? { audio } : {}),
    ...(s.speak ? { speak: true } : {}),
    body: `“${shortQuote(passage, translation)}” — ${passage.citation}`,
    largeBody: `“${text}” — ${passage.citation}`,
    summary: deed,
  };
}

export type Plan = {
  /** By time, the earliest first. */
  reminders: OverlayReminder[];
  /** Epoch ms up to which every reminder is in the list (the phone's "open the app" nudge counts from it); 0: nothing to remind of. */
  until: number;
};

function ticked(tracks: PlanState["tracks"], day: string, prayer: PrayerName): boolean {
  const done = tracks && own(tracks, day) ? tracks[day] : undefined;
  return Array.isArray(done) && done.includes(prayer);
}

/**
 * Every reminder from the last hour to the end of the DAYS_AHEAD-th day. It starts from yesterday,
 * whose Isha and Isha's follow-up can come after midnight. The last hour is kept for an alarm the phone
 * held back: Android posts such a one late only if its list was still waiting on it (ReminderStore.replace),
 * and never one already delivered. A follow-up is left out once its prayer is ticked, a deed's reminder
 * once that deed is marked "আজ করেছি" for its day, and a paused deed's has none (occurrencesOn). `max`:
 * the cap (a parameter for tests).
 */
export function buildPlan(s: PlanState, lib: Library, now: Date, max = MAX_REMINDERS): Plan {
  const place = s.settings.place;
  if (!place || !s.settings.deeds.length) return { reminders: [], until: 0 };
  const today = ymdIn(now, place.tz);
  const out: OverlayReminder[] = [];
  for (let i = -1; i < DAYS_AHEAD; i++) {
    const day = addDays(today, i);
    const occ = occurrencesOn(s.settings, day);
    if (!occ.length) continue;
    const chosen = passagesForDay(occ, lib.deeds, s.settings.tone, day);
    occ.forEach((o, k) => {
      const passage = chosen[k];
      if (!passage || o.at.getTime() <= now.getTime() - LATE_MS) return;
      if (o.kind === "followup" && o.prayer && ticked(s.tracks, o.day, o.prayer)) return;
      if (isDone(s.done, o.day, o)) return;
      out.push(reminderOf(s, o, o.at, passage, notificationId(o.slot)));
    });
  }
  out.sort((a, b) => a.at - b.at);
  let until = zonedTime(addDays(today, DAYS_AHEAD), "00:00", place.tz).getTime();
  if (out.length > max) {
    out.length = max;
    until = out[max - 1].at;
  }
  return { reminders: out, until };
}

/** The prayer a test reminder for `deedId` stands for: the one whose time it is now, else the next. */
export function testPrayer(settings: Settings, deedId: string, now: Date): PrayerName | undefined {
  const prayers = chosenPrayers(settings, deedId);
  const place = settings.place;
  if (!prayers.length || !place) return prayers[0];
  const ts = timeSettings(settings, place);
  const t0 = now.getTime();
  const today = ymdIn(now, place.tz);
  // yesterday's Isha lasts past midnight
  for (const day of [addDays(today, -1), today]) {
    const t = dayTimes(ts, day);
    const ends = prayerEnds(ts, day);
    const current = prayers.find((p) => t[p].getTime() <= t0 && t0 < ends[p].getTime());
    if (current) return current;
  }
  const t = dayTimes(ts, today);
  return prayers.find((p) => t[p].getTime() > t0) ?? prayers[0];
}

/** Whether `prayer`'s time is on now (yesterday's Isha lasts past midnight). */
function prayerIsOn(settings: Settings, prayer: PrayerName | undefined, now: Date): boolean {
  const place = settings.place;
  if (!prayer || !place) return false;
  const ts = timeSettings(settings, place);
  const t0 = now.getTime();
  const today = ymdIn(now, place.tz);
  return [addDays(today, -1), today].some((d) => dayTimes(ts, d)[prayer].getTime() <= t0 && t0 < prayerEnds(ts, d)[prayer].getTime());
}

/** Deeds whose reminder title names a time of night ("সাহরির সময়", "রাতের শেষ তৃতীয়াংশ"), which a sample sent now can't claim. */
const TIMED_TITLES = new Set(["ramadan", "tahajjud"]);

/**
 * The prayer a sample's title and link name: for salah and jamaah only while that prayer's time is on
 * ("যোহরের সময় হয়েছে" at 08:00 would be false), so the title is then the deed's own.
 */
export function testLinkPrayer(settings: Settings, deedId: string, prayer: PrayerName | undefined, now: Date): PrayerName | undefined {
  return (deedId === "salah" || deedId === "jamaah") && !prayerIsOn(settings, prayer, now) ? undefined : prayer;
}

/** A sample's title (with the prayer of testLinkPrayer): never a time it isn't, nor "today is Friday" on another day. */
export function testTitle(settings: Settings, o: Pick<Occurrence, "deedId" | "prayer" | "kind">, now: Date): string {
  if (TIMED_TITLES.has(o.deedId)) return deedTitle(o.deedId);
  const sc = own(DEED_BY_ID, o.deedId) ? DEED_BY_ID[o.deedId].schedule : undefined;
  const days = sc && (sc.type === "prayer" || sc.type === "time") ? sc.days : undefined;
  if (days?.length && settings.place && !days.includes(weekday(ymdIn(now, settings.place.tz)))) return deedTitle(o.deedId);
  return reminderTitle(o);
}

/**
 * A sample reminder, TEST_SECONDS from now, as the user's own reminders come: from their deeds and
 * tone first (`kind`: an ayah or a hadith, so its audio can be heard), then their deeds in the tone
 * their reminders fall back to, and only then another deed. Its link carries `test=1`. null when no
 * deed is chosen.
 */
export function testReminder(s: PlanState, lib: Library, now: Date, kind?: "quran" | "hadith"): OverlayReminder | null {
  const has = (d: string) => own(lib.deeds, d) && Array.isArray(lib.deeds[d]) && lib.deeds[d].length > 0;
  const mine = [...new Set(s.settings.deeds)].filter(has);
  if (!mine.length) return null;
  const others = Object.keys(lib.deeds).filter((d) => has(d) && !mine.includes(d));
  const tone = s.settings.tone;
  const rotation = Math.floor(now.getTime() / 86_400_000);
  const passes: [string[], boolean][] = [
    [mine, true],
    [mine, false],
    [others, true],
    [others, false],
  ];
  for (const [deeds, strict] of passes) {
    for (const deedId of deeds) {
      const prayer = testPrayer(s.settings, deedId, now);
      const list = lib.deeds[deedId].filter((p) => !kind || p.kind === kind);
      // a sample is no occasion's (no Arafah narration on an ordinary day): the deed's untagged passages
      const pool = strict
        ? list.filter(
            (p) =>
              (tone === "both" || p.tone === tone) &&
              !p.occasions?.length &&
              (!p.prayers?.length || (prayer !== undefined && p.prayers.includes(prayer))),
          )
        : eligiblePassages(list, tone, prayer);
      if (!pool.length) continue;
      const o = { deedId, prayer: testLinkPrayer(s.settings, deedId, prayer, now), kind: "main" as const };
      const r = reminderOf(s, o, new Date(now.getTime() + TEST_SECONDS * 1000), pool[rotation % pool.length], TEST_ID);
      return { ...r, title: testTitle(s.settings, o, now), url: `${r.url}&test=1` };
    }
  }
  return null;
}

/** What the reminders were last arranged on: when, the day it was where the user lives, the permission. */
export type Arranged = { at: number; day: string | null; display: string };

/** The day it is now where the user lives (the place's time zone), or null without a place. */
export function placeDay(settings: Settings, now: Date): string | null {
  return settings.place ? ymdKey(ymdIn(now, settings.place.tz)) : null;
}

/** Whether coming back to the app should arrange the reminders again. */
export function shouldRefresh(last: Arranged | null, now: number, day: string | null, display: string): boolean {
  if (!last) return true;
  return display !== last.display || day !== last.day || now - last.at > REFRESH_MS || now < last.at;
}

/**
 * `run`, one at a time. A call while it runs gets one more run after it, shared by every call made
 * meanwhile, so the last call is always answered by a run that started after it; a failed run
 * doesn't stop that one. `done` follows every run that succeeds. `pending`: the run going on or
 * waiting, if any.
 */
export function serialized<T>(run: () => Promise<T>, done: (value: T) => void = () => {}) {
  let running: Promise<T> | null = null;
  let queued: Promise<T> | null = null;
  const start = (): Promise<T> => {
    const p: Promise<T> = Promise.resolve()
      .then(run)
      .then((value) => {
        try {
          done(value);
        } catch {
          /* a listener's error is its own */
        }
        return value;
      })
      .finally(() => {
        if (running === p) running = null;
      });
    running = p;
    return p;
  };
  return {
    call(): Promise<T> {
      if (queued) return queued;
      if (running) {
        queued = running
          .catch(() => undefined)
          .then(() => {
            queued = null;
            return start();
          });
        return queued;
      }
      return start();
    },
    pending: (): Promise<T> | null => queued ?? running,
  };
}
