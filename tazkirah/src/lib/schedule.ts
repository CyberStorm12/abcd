import { DEED_BY_ID, type PrayerName, type Schedule } from "@/content/deeds";
import type { LibraryPassage } from "@/content/library-types";
import type { Settings, Tone } from "./settings";
import { dayTimes, prayerEnds } from "./prayer";
import { addDays, weekday, ymdKey, zonedTime, type YMD } from "./time";
import { hijriOf } from "./hijri";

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

export function chosenPrayers(settings: Settings, deedId: string): PrayerName[] {
  const deed = DEED_BY_ID[deedId];
  if (!deed || deed.schedule.type !== "prayer") return [];
  const all = deed.schedule.prayers;
  const picked = settings.prayers[deedId];
  return deed.schedule.userPicksPrayers && picked?.length ? all.filter((p) => picked.includes(p)) : all;
}

export function isRamadan(settings: Settings, ymd: YMD): boolean {
  if (!settings.place) return false;
  const noon = zonedTime(ymd, "12:00", settings.place.tz);
  return hijriOf(noon, settings.place.tz, settings.hijriAdjust).month === 9;
}

/** All reminders that fall on the user's local calendar day `ymd`. */
export function occurrencesOn(settings: Settings, ymd: YMD): Occurrence[] {
  const place = settings.place;
  if (!place) return [];
  const ts = { method: settings.method, madhab: settings.madhab, place };
  const times = dayTimes(ts, ymd);
  const wd = weekday(ymd);
  const day = ymdKey(ymd);
  const out: Occurrence[] = [];
  const add = (deedId: string, at: Date, kind: Occurrence["kind"], prayer?: PrayerName) =>
    out.push({ deedId, at, kind, prayer, day, slot: `${day}|${deedId}|${prayer ?? "-"}|${kind}` });

  for (const id of settings.deeds) {
    const deed = DEED_BY_ID[id];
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
        if (sc.days && !sc.days.includes(wd)) break;
        add(id, zonedTime(ymd, settings.times[id] ?? sc.time, place.tz), "main");
        break;
      }
      case "monthly": {
        if (ymd.d !== sc.day) break;
        add(id, zonedTime(ymd, settings.times[id] ?? sc.time, place.tz), "main");
        break;
      }
      case "lastThird": {
        // the night that began yesterday evening reaches its last third early today
        add(id, dayTimes(ts, addDays(ymd, -1)).lastThird, "main");
        break;
      }
    }
  }

  if (settings.followUp && settings.deeds.includes("salah")) {
    const ends = prayerEnds(ts, ymd);
    for (const p of chosenPrayers(settings, "salah")) {
      add("salah", new Date(ends[p].getTime() - FOLLOW_UP_MIN * 60_000), "followup", p);
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Passages eligible for a reminder, honouring tone and prayer-specific tags. */
export function eligiblePassages(lib: LibraryPassage[], tone: Tone, prayer?: PrayerName): LibraryPassage[] {
  const byTone = tone === "both" ? lib : lib.filter((p) => p.tone === tone);
  const pool = byTone.length ? byTone : lib; // voluntary deeds may have no warnings
  return pool.filter((p) => !p.prayers?.length || (prayer !== undefined && p.prayers.includes(prayer)));
}

export function pickPassage(lib: LibraryPassage[], tone: Tone, prayer: PrayerName | undefined, rotation: number) {
  const pool = eligiblePassages(lib, tone, prayer);
  const list = pool.length ? pool : lib;
  return list[rotation % list.length];
}

/** Days since 1970-01-01 for a local calendar date. */
export const dayIndex = ({ y, m, d }: YMD) => Math.round(Date.UTC(y, m - 1, d) / 86_400_000);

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

/** Fewer passages of the chosen tone than this, and the deed uses all its passages instead. */
export const MIN_TONED = 3;

/**
 * The passages a user's reminders for one deed go through, in order.
 *
 * Only the tone the user picked — unless the deed has fewer than MIN_TONED of it
 * (a voluntary deed like tahajjud has one warning in the sources, at most), where
 * repeating the same one or two every day would serve no one: then all its passages. Narrations about one prayer are
 * kept only if the user is reminded at that prayer.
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
  const toned = tone === "both" ? eligible : eligible.filter((p) => p.tone === tone);
  const pool = toned.length >= MIN_TONED ? toned : eligible;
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
 * same list half a cycle away, so they never meet the day's own reminders.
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
    const all = lib[deedId];
    const sc = DEED_BY_ID[deedId]?.schedule;
    if (!all?.length || !sc) continue;
    const prayers = sc.type === "prayer" ? [...new Set(idxs.map((i) => occurrences[i].prayer).filter((p): p is PrayerName => !!p))] : null;
    const mains = idxs.filter((i) => occurrences[i].kind === "main");
    const follows = idxs.filter((i) => occurrences[i].kind === "followup");
    const order = rotationOrder(deedId, all, tone, prayers, Math.max(mains.length, follows.length));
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
    walk(mains, mains.length * step);
    walk(follows, follows.length * step + Math.floor(n / 2));
  }
  return result;
}
