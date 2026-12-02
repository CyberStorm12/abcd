import { DEED_BY_ID, type PassageTone, type PrayerName, type Schedule } from "@/content/deeds";
import type { LibraryPassage } from "@/content/library-types";
import type { Place, Settings, Tone } from "./settings";
import { dayTimes, prayerEnds } from "./prayer";
import { addDays, dayIndex, weekday, ymdKey, zonedTime, type YMD } from "./time";
import { hijriOfDay } from "./hijri";

export { dayIndex };

export type Occurrence = {
  deedId: string;
  at: Date;
  /** Unique per user per day — used to never send the same reminder twice. */
  slot: string;
  day: string;
  prayer?: PrayerName;
  kind: "main" | "followup";
};

export const FOLLOW_UP_MIN = 20;

/** A deed of the catalog by id; never something inherited from Object.prototype ("constructor"…). */
export function deedOf(id: string) {
  return Object.prototype.hasOwnProperty.call(DEED_BY_ID, id) ? DEED_BY_ID[id] : undefined;
}

export function chosenPrayers(settings: Settings, deedId: string): PrayerName[] {
  const deed = deedOf(deedId);
  if (!deed || deed.schedule.type !== "prayer") return [];
  const all = deed.schedule.prayers;
  const picked = settings.prayers[deedId];
  return deed.schedule.userPicksPrayers && Array.isArray(picked) && picked.length ? all.filter((p) => picked.includes(p)) : all;
}

/** The prayers that get a second reminder, FOLLOW_UP_MIN before their time runs out, when not ticked. */
export function followUpPrayers(settings: Settings): PrayerName[] {
  return settings.followUp && settings.deeds.includes("salah") ? chosenPrayers(settings, "salah") : [];
}

export function isRamadan(settings: Settings, ymd: YMD): boolean {
  if (!settings.place) return false;
  return hijriOfDay(ymd, settings.place.tz, settings.hijriAdjust).month === 9;
}

/**
 * Clock-time deeds that remind of a voluntary fast the next day (Monday and Thursday). Their weekdays
 * are the eves; a time set after midnight but before Fajr belongs to the night before that morning's fast.
 */
const FAST_EVE = new Set(["fasting-sunnah"]);

/** A voluntary fast isn't due in Ramadan, and isn't kept on the Eids or the days of tashriq (bukhari:1990, muslim:1141a). */
function voluntaryFastDay(place: Place, adjust: number, ymd: YMD): boolean {
  const h = hijriOfDay(ymd, place.tz, adjust);
  return !(h.month === 9 || (h.month === 10 && h.day === 1) || (h.month === 12 && h.day >= 10 && h.day <= 13));
}

/** All reminders that fall on the user's local calendar day `ymd`. */
export function occurrencesOn(settings: Settings, ymd: YMD): Occurrence[] {
  const place = settings.place;
  if (!place) return [];
  const ts = { method: settings.method, madhab: settings.madhab, place, hijriAdjust: settings.hijriAdjust };
  const times = dayTimes(ts, ymd);
  const wd = weekday(ymd);
  const day = ymdKey(ymd);
  const out: Occurrence[] = [];
  const add = (deedId: string, at: Date, kind: Occurrence["kind"], prayer?: PrayerName) => {
    if (Number.isNaN(at.getTime())) return; // a time the sun doesn't give that day
    out.push({ deedId, at, kind, prayer, day, slot: `${day}|${deedId}|${prayer ?? "-"}|${kind}` });
  };
  const clockOn = (d: YMD, id: string, time: string) => zonedTime(d, settings.times[id] ?? time, place.tz);
  const clock = (id: string, time: string) => clockOn(ymd, id, time);

  for (const id of new Set(settings.deeds)) {
    const deed = deedOf(id);
    if (!deed) continue;
    const sc = deed.schedule;
    switch (sc.type) {
      case "prayer": {
        if (sc.days && !sc.days.includes(wd)) break;
        if (sc.ramadanOnly && !isRamadan(settings, ymd)) break;
        for (const p of chosenPrayers(settings, id)) add(id, new Date(times[p].getTime() + sc.offsetMin * 60_000), "main", p);
        break;
      }
      case "time": {
        if (FAST_EVE.has(id)) {
          const at = clock(id, sc.time);
          // each fast day is reminded once: on that day if the time comes before its own Fajr (a sahri
          // alarm), else the evening before; judged by each day's own Fajr, so a time near dawn never
          // skips a fast or reminds of one twice as Fajr moves through the year
          const next = addDays(ymd, 1);
          const fasts = [...(at < times.fajr ? [ymd] : []), ...(clockOn(next, id, sc.time) >= dayTimes(ts, next).fajr ? [next] : [])];
          const fast = fasts.find((f) => !sc.days || sc.days.includes(weekday(addDays(f, -1))));
          if (fast && voluntaryFastDay(place, settings.hijriAdjust, fast)) add(id, at, "main");
          break;
        }
        if (sc.days && !sc.days.includes(wd)) break;
        add(id, clock(id, sc.time), "main");
        break;
      }
      case "monthly": {
        if (ymd.d !== sc.day) break;
        add(id, clock(id, sc.time), "main");
        break;
      }
      case "lastThird": {
        // the night that began yesterday evening reaches its last third early today; far north in
        // summer that can come before Isha has begun, and then there is no reminder
        const night = dayTimes(ts, addDays(ymd, -1));
        if (night.lastThird > night.isha) add(id, night.lastThird, "main");
        break;
      }
    }
  }

  const follow = followUpPrayers(settings);
  if (follow.length) {
    const ends = prayerEnds(ts, ymd, times);
    for (const p of follow) {
      // only after the prayer has been due for FOLLOW_UP_MIN itself: far north in summer, a late Isha can
      // begin minutes before half the night, or after it
      const at = ends[p].getTime() - FOLLOW_UP_MIN * 60_000;
      if (at - times[p].getTime() >= FOLLOW_UP_MIN * 60_000) add("salah", new Date(at), "followup", p);
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** The tone that joins the one a user picked when a deed has too few of it: never a warning for "virtues". */
const NEAR: Record<Exclude<Tone, "both">, PassageTone> = { warning: "virtue", virtue: "guidance" };

/**
 * The passages of the user's tone, if there are at least `min`. Otherwise that tone with its NEAR one
 * (a voluntary deed may have no warnings; riba has almost no virtues), and only then all of them.
 */
function ofTone(list: LibraryPassage[], tone: Tone, min: number): LibraryPassage[] {
  if (tone === "both") return list;
  const toned = list.filter((p) => p.tone === tone);
  if (toned.length >= min) return toned;
  const near = list.filter((p) => p.tone === tone || p.tone === NEAR[tone]);
  return near.length >= min ? near : list;
}

/** Passages eligible for a reminder, honouring tone and prayer-specific tags. */
export function eligiblePassages(lib: LibraryPassage[], tone: Tone, prayer?: PrayerName): LibraryPassage[] {
  return ofTone(
    lib.filter((p) => !p.prayers?.length || (prayer !== undefined && p.prayers.includes(prayer))),
    tone,
    1,
  );
}

export function pickPassage(lib: LibraryPassage[], tone: Tone, prayer: PrayerName | undefined, rotation: number) {
  const pool = eligiblePassages(lib, tone, prayer);
  const list = pool.length ? pool : lib;
  return list[rotation % list.length];
}

/** How many days the rotation tries to go before showing a passage again. */
export const FRESH_DAYS = 30;

const fnv = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Reminder days of a deed before `ymd`, counted on its own calendar: every day, its weekdays, or months. */
export function occurrenceIndex(sc: Schedule, ymd: YMD): number {
  if (sc.type === "monthly") return ymd.y * 12 + ymd.m - 1;
  const day = dayIndex(ymd);
  const days = sc.type === "lastThird" ? undefined : sc.days;
  if (!days?.length) return day;
  const set = [...new Set(days)];
  const e = day + 4; // 1970-01-01 was a Thursday, so e % 7 is the weekday
  return Math.floor(e / 7) * set.length + set.filter((w) => w < e % 7).length;
}

/** Reminder days of a deed within FRESH_DAYS (a year, for a monthly one) — how long a list must be to last that long. */
export function daysPerWindow(sc: Schedule): number {
  if (sc.type === "monthly") return 12;
  const days = sc.type === "lastThird" ? undefined : sc.days;
  return days?.length ? Math.ceil((FRESH_DAYS * new Set(days).size) / 7) : FRESH_DAYS;
}

/** Spreads `minor` evenly through `major`; both keep their own order. */
function interleave<T>(major: T[], minor: T[]): T[] {
  if (!minor.length || !major.length) return [...major, ...minor];
  const n = major.length + minor.length;
  const out: T[] = [];
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    const nextMinor = b < minor.length ? Math.floor(((b + 0.5) * n) / minor.length) : Infinity;
    out.push(i === nextMinor || a >= major.length ? minor[b++] : major[a++]);
  }
  return out;
}

/** Fewer passages of the chosen tone than this, and the next nearest tone joins them (see ofTone). */
export const MIN_TONED = 3;

/**
 * The passages a user's reminders for one deed go through, in order.
 *
 * Only the tone the user picked — unless the deed has fewer than MIN_TONED of it, where
 * repeating the same one or two every day would serve no one. Then warnings are joined by
 * virtues (a voluntary deed like tahajjud has one warning in the sources, at most) and virtues
 * by guidance (riba has two virtues), never by warnings; all its passages only if that is still
 * too few. Narrations about one prayer are kept only if the user is reminded at that prayer.
 *
 * The order is by a hash of each ref, so it is stable when passages are added, with
 * the tones (for "all kinds") and the prayer-specific narrations spread evenly — at
 * most one of those per block of `perDay` entries, so each can go to its own prayer
 * (a short list keeps only as many as fit).
 */
export function rotationOrder(
  deedId: string,
  all: LibraryPassage[],
  tone: Tone,
  prayers: PrayerName[] | null,
  perDay = 1,
): LibraryPassage[] {
  const specific = (p: LibraryPassage) => prayers !== null && Boolean(p.prayers?.length);
  const eligible = all.filter((p) => !specific(p) || p.prayers!.some((x) => prayers!.includes(x)));
  const pool = ofTone(eligible, tone, MIN_TONED);
  const sorted = (xs: LibraryPassage[]) =>
    xs.map((p) => [fnv(`${deedId}|${p.ref}`), p] as const).sort((x, y) => x[0] - y[0]).map(([, p]) => p);
  const general = pool.filter((p) => !specific(p));
  let special = pool.filter(specific);
  if (perDay > 1) special = special.slice(0, Math.floor(general.length / (perDay - 1)));
  const groups = (["warning", "virtue", "guidance"] as const)
    .map((t) => sorted(general.filter((p) => p.tone === t)))
    .sort((x, y) => y.length - x.length);
  const mixed = groups.reduce((acc, g) => interleave(acc, g), [] as LibraryPassage[]);
  return interleave(mixed, sorted(special));
}

/**
 * Chooses the passage for each of one day's reminders.
 *
 * Each deed walks its rotationOrder: every reminder day takes the next block of
 * entries, one per reminder, so a passage comes back only after the whole list has
 * been shown — after FRESH_DAYS when the list is long enough. Narrations about one
 * prayer go to that prayer's reminder. "Time is running out" follow-ups walk the
 * same list half a cycle away, so they never meet the day's own reminders. Both walks
 * step by the deed's number of prayers, so a day that drops a follow-up (far north in
 * summer) doesn't shift the days after it.
 */
export function passagesForDay(
  occurrences: Pick<Occurrence, "deedId" | "prayer" | "kind">[],
  lib: Record<string, LibraryPassage[]>,
  tone: Tone,
  ymd: YMD,
): (LibraryPassage | null)[] {
  const result: (LibraryPassage | null)[] = occurrences.map(() => null);
  const byDeed = new Map<string, number[]>();
  occurrences.forEach((o, i) => byDeed.set(o.deedId, [...(byDeed.get(o.deedId) ?? []), i]));

  for (const [deedId, idxs] of byDeed) {
    const all = Object.prototype.hasOwnProperty.call(lib, deedId) ? lib[deedId] : undefined;
    const sc = deedOf(deedId)?.schedule;
    if (!all?.length || !sc) continue;
    const prayers = sc.type === "prayer" ? [...new Set(idxs.map((i) => occurrences[i].prayer).filter((p): p is PrayerName => !!p))] : null;
    const mains = idxs.filter((i) => occurrences[i].kind === "main");
    const follows = idxs.filter((i) => occurrences[i].kind === "followup");
    const per = Math.max(mains.length, follows.length, prayers?.length ?? 0);
    const order = rotationOrder(deedId, all, tone, prayers, per);
    const n = order.length;
    if (!n) continue;
    const step = occurrenceIndex(sc, ymd);

    const walk = (slots: number[], start: number) => {
      const free = new Set(slots);
      const rest: LibraryPassage[] = [];
      const forPrayer = (p: LibraryPassage) =>
        prayers && p.prayers?.length ? slots.find((i) => free.has(i) && p.prayers!.includes(occurrences[i].prayer!)) : undefined;
      for (let j = 0; j < slots.length; j++) {
        const p = order[(start + j) % n];
        if (!(prayers && p.prayers?.length)) {
          rest.push(p);
          continue;
        }
        const at = forPrayer(p);
        if (at !== undefined) {
          result[at] = p;
          free.delete(at);
          continue;
        }
        // unreachable while rotationOrder keeps one per block; never show it at another prayer
        const sub = Array.from({ length: n }, (_, t) => order[(start + slots.length + t) % n]).find((q) => !q.prayers?.length);
        rest.push(sub ?? p);
      }
      for (const i of slots) if (free.has(i)) result[i] = rest.shift() ?? null;
    };
    walk(mains, per * step);
    walk(follows, per * step + Math.floor(n / 2));
  }
  return result;
}
