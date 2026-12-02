import { DEED_BY_ID, type FastKind, type Occasion, type PassageTone, type PrayerName, type Schedule } from "@/content/deeds";
import type { LibraryPassage } from "@/content/library-types";
import type { Settings, Tone } from "./settings";
import { dayTimes, prayerEnds, timeSettings, type DayTimes } from "./prayer";
import { addDays, dayIndex, weekday, ymdIn, ymdKey, zonedTime, type YMD } from "./time";
import { hijriOfDay, hijriOfNight, onHijriDate, ramadanNightOf, type Hijri } from "./hijri";

export { dayIndex, ramadanNightOf };

export type Occurrence = {
  deedId: string;
  at: Date;
  /** Unique per user per day — used to never send the same reminder twice. */
  slot: string;
  day: string;
  prayer?: PrayerName;
  kind: "main" | "followup";
  /** What it is for, when its deed has several kinds: which voluntary fast, which Ramadan night. */
  occasion?: Occasion;
  /** The Hijri date it is for: the fast's day, the Ramadan night's (the date that begins at that sunset), zakat's day. */
  hijri?: Hijri;
};

export const FOLLOW_UP_MIN = 20;
/** The jamaah reminder comes this long before the mosque's jamaat, where the user has set its time (never before the waqt). */
export const JAMAAT_LEAD_MIN = 15;
/** Friday's reminder comes this long before the Jumu'ah jamaat, when the user has set its time. */
export const JUMUAH_LEAD_MIN = 90;
/** The reminder of an odd night of Ramadan's last ten comes this long after Maghrib, when that night has begun. */
export const ODD_NIGHT_AFTER_MAGHRIB_MIN = 20;

/** The Hijri days an occasion falls on (`month` 0: every month); its passages are walked in this order (occasionStep). */
const OCCASION_DATES: Record<Exclude<Occasion, "monthu">, { month: number; days: number[] }> = {
  white: { month: 0, days: [13, 14, 15] },
  arafah: { month: 12, days: [9] },
  ashura: { month: 1, days: [9, 10] },
  // which days of Shawwal to keep the six is the user's own: a reminder a week through the month, never
  // for the day after Eid, so a calendar a day off from the announced Eid can't remind of a fast on Eid
  shawwal: { month: 10, days: [3, 10, 17, 24] },
  tarawih: { month: 9, days: Array.from({ length: 30 }, (_, i) => i + 1) },
  qadr: { month: 9, days: [21, 23, 25, 27, 29] },
};

/** The odd nights of Ramadan's last ten. */
export const ODD_NIGHTS = OCCASION_DATES.qadr.days;

/** The deeds a choice of "the prayers'" covers (a pause, the full screen): salah with its follow-ups, jamaah and Jumu'ah. */
export const PRAYER_DEEDS: ReadonlySet<string> = new Set(["salah", "jamaah", "jumuah"]);

/**
 * Whether `deedId`'s reminders of `day` ("YYYY-MM-DD", Occurrence.day) are paused (Settings.pause): every
 * day through its `until`, so a night's reminder after midnight goes with its own day.
 */
export function isPaused(settings: Partial<Pick<Settings, "pause">>, deedId: string, day: string): boolean {
  const p = settings.pause;
  return Boolean(p && day <= p.until && (p.scope === "all" || PRAYER_DEEDS.has(deedId)));
}

/**
 * The deeds done at one sitting, once a day (or once a morning and once an evening), that "আজ করেছি" can
 * mark: that day's reminders of it still to come are then not sent. None for the deeds of avoiding
 * something or of conduct all day, for the prayers (they have ticks of their own), nor for a reminder
 * that comes ahead of its deed (a fast's eve, sehri, zakat's day).
 */
export const DONE_DEEDS: ReadonlySet<string> = new Set(["quran", "adhkar", "tahajjud", "istighfar", "salawat", "sadaqah"]);

/**
 * What "আজ করেছি" marks for one of a deed's reminders: the deed; for a deed reminded at two prayers (the
 * morning and the evening dhikr), the deed at that prayer, so the morning's mark leaves the evening's
 * reminder. null: nothing to mark.
 */
export function doneKey(o: { deedId: string; prayer?: PrayerName }): string | null {
  if (!DONE_DEEDS.has(o.deedId)) return null;
  const sc = deedOf(o.deedId)?.schedule;
  if (sc?.type === "prayer" && sc.prayers.length > 1) return o.prayer && sc.prayers.includes(o.prayer) ? `${o.deedId}:${o.prayer}` : null;
  return o.deedId;
}

/** Whether `key` is one doneKey gives (what the server keeps as a "done:" mark). */
export function isDoneKey(key: string): boolean {
  const [deedId, prayer, ...rest] = key.split(":");
  return rest.length === 0 && doneKey({ deedId, prayer: prayer as PrayerName | undefined }) === key;
}

/** Whether a reminder's deed was marked "আজ করেছি" on `day` (`done`: AppState.done). Never a follow-up's. */
export function isDone(
  done: Record<string, string[]> | undefined,
  day: string,
  o: { deedId: string; prayer?: PrayerName; kind?: Occurrence["kind"] },
): boolean {
  if (o.kind === "followup") return false;
  const key = doneKey(o);
  const list = key && done && Object.prototype.hasOwnProperty.call(done, day) ? done[day] : undefined;
  return Array.isArray(list) && list.includes(key!);
}

const onDates = (dates: { month: number; days: number[] }, h: Hijri) => (dates.month === 0 || h.month === dates.month) && dates.days.includes(h.day);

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
 * Clock-time deeds that remind of a voluntary fast the next day. Their weekdays are the eves of the
 * Monday and Thursday fasts; a time set after midnight but before sehri ends belongs to the night before
 * that morning's fast.
 */
const FAST_EVE = new Set(["fasting-sunnah"]);

/** When a day is more than one kind of fast, its one reminder is for the first of these (the rarest). */
const FAST_ORDER: FastKind[] = ["arafah", "ashura", "shawwal", "white", "monthu"];

/** A voluntary fast isn't due in Ramadan, and isn't kept on the Eids or the days of tashriq (bukhari:1990, muslim:1141a). */
function voluntaryFastDay(h: Hijri): boolean {
  return !(h.month === 9 || (h.month === 10 && h.day === 1) || (h.month === 12 && h.day >= 10 && h.day <= 13));
}

/** The kinds of voluntary fast the user has chosen; an old or empty choice is Monday and Thursday. */
export function fastKinds(settings: Pick<Settings, "fasts">): FastKind[] {
  return Array.isArray(settings.fasts) && settings.fasts.length ? settings.fasts : ["monthu"];
}

/**
 * The voluntary fast the user would keep on `ymd`, of the kinds they chose: a Monday or Thursday (the
 * eves are `eves`, the deed's weekdays), the white days, Arafah, Ashura or the six of Shawwal, by their
 * own Hijri date. None in Ramadan, on the Eids or the days of tashriq.
 */
export function fastOn(settings: Settings, ymd: YMD, eves: number[] = [0, 3]): { occasion: FastKind; hijri: Hijri } | null {
  const place = settings.place;
  if (!place) return null;
  const kinds = fastKinds(settings);
  const monthu = kinds.includes("monthu") && eves.includes(weekday(addDays(ymd, -1)));
  // only Monday and Thursday chosen: the Hijri date matters only on those days
  if (!monthu && kinds.length === 1 && kinds[0] === "monthu") return null;
  const h = hijriOfDay(ymd, place.tz, settings.hijriAdjust);
  if (!voluntaryFastDay(h)) return null;
  for (const k of FAST_ORDER) {
    if (kinds.includes(k) && (k === "monthu" ? monthu : onDates(OCCASION_DATES[k], h))) return { occasion: k, hijri: h };
  }
  return null;
}

/**
 * The voluntary fast whose sehri is still ahead at `now`, of those the fasting deed reminds of (when the
 * user has it): before today's sehri ends, today's; from Maghrib, tomorrow's; none in between. With its
 * sehri end, which can be before the Fajr the home shows (the district method, the user's own minutes).
 */
export function fastSehriAhead(settings: Settings, now: Date): { ymd: YMD; occasion: FastKind; hijri: Hijri; sehri: Date } | null {
  const place = settings.place;
  const deed = deedOf("fasting-sunnah");
  if (!place || !deed || deed.schedule.type !== "time" || !settings.deeds.includes(deed.id)) return null;
  const ts = timeSettings(settings, place);
  const today = ymdIn(now, place.tz);
  const t = dayTimes(ts, today);
  const ymd = now < t.sehri ? today : now >= t.maghrib ? addDays(today, 1) : null;
  const fast = ymd && fastOn(settings, ymd, deed.schedule.days);
  if (!ymd || !fast) return null;
  return { ymd, ...fast, sehri: ymd === today ? t.sehri : dayTimes(ts, ymd).sehri };
}

/** When the user's mosque holds `prayer`'s jamaat on `ymd`: an Isha jamaat set after midnight is that night's. */
function jamaatAt(hhmm: string, prayer: PrayerName, ymd: YMD, tz: string, times: DayTimes): Date {
  const at = zonedTime(ymd, hhmm, tz);
  return prayer === "isha" && at < times.dhuhr ? zonedTime(addDays(ymd, 1), hhmm, tz) : at;
}

/** Friday, as `weekday` numbers it. */
const FRIDAY = 5;

/**
 * When a deed reminded at a prayer comes on `ymd`: at its offset from the prayer's time, except for the
 * user's own times. Jamaah: JAMAAT_LEAD_MIN before the mosque's jamaat where one is set, never before the
 * prayer's time; on Friday Dhuhr's is Jumu'ah, so not its weekday jamaat but JUMUAH_LEAD_MIN before
 * Friday's jamaat when that is set (never before Dhuhr's time), and none when the Jumu'ah deed already
 * reminds then. Jumu'ah: JUMUAH_LEAD_MIN before Friday's jamaat when set. Sehri: Settings.sehriLead
 * minutes before sehri ends. null: no reminder.
 */
function prayerReminderAt(settings: Settings, id: string, offsetMin: number, p: PrayerName, ymd: YMD, tz: string, times: DayTimes): Date | null {
  const start = times[p].getTime();
  const jamaat: Settings["jamaat"] = settings.jamaat ?? {};
  const set = (k: PrayerName | "jumuah") => (Object.prototype.hasOwnProperty.call(jamaat, k) ? jamaat[k] : undefined);
  const friday = set("jumuah");
  const beforeJumuah = () => zonedTime(ymd, friday!, tz).getTime() - JUMUAH_LEAD_MIN * 60_000;
  if (id === "jamaah" && p === "dhuhr" && weekday(ymd) === FRIDAY) {
    if (!friday) return new Date(start + offsetMin * 60_000);
    return settings.deeds.includes("jumuah") ? null : new Date(Math.max(start, beforeJumuah()));
  }
  const forPrayer = set(p);
  if (id === "jamaah" && forPrayer) return new Date(Math.max(start, jamaatAt(forPrayer, p, ymd, tz, times).getTime() - JAMAAT_LEAD_MIN * 60_000));
  if (id === "jumuah" && friday) return new Date(beforeJumuah());
  if (id === "ramadan") {
    const lead = Number.isFinite(settings.sehriLead) ? settings.sehriLead : -offsetMin;
    // sehri ends at Fajr, or earlier where the times say so (exact dawn, the district method, the user's own minutes)
    return new Date(times.sehri.getTime() - lead * 60_000);
  }
  return new Date(start + offsetMin * 60_000);
}

type Add = (deedId: string, at: Date, kind: Occurrence["kind"], prayer?: PrayerName, occasion?: Occasion, hijri?: Hijri, slotTag?: string) => void;

/**
 * The Ramadan deed's evening reminders on `ymd`, going by the night that begins at its sunset (whose
 * Hijri date is the next day's): the odd nights of the last ten (Settings.oddNights), after Maghrib; and
 * the mosque's tarawih time (Settings.tarawih) every night of Ramadan, from the one before 1 Ramadan to
 * the one before its last day, never the night before Eid. A tarawih time after midnight (before Fajr)
 * belongs to the night that began the evening before.
 */
function ramadanNights(settings: Settings, ymd: YMD, times: DayTimes, add: Add) {
  const place = settings.place;
  const odd = settings.oddNights !== false;
  if (!place || (!odd && !settings.tarawih)) return;
  const tonight = hijriOfNight(ymd, place.tz, settings.hijriAdjust);
  if (odd && tonight.month === 9 && ODD_NIGHTS.includes(tonight.day)) {
    add("ramadan", new Date(times.maghrib.getTime() + ODD_NIGHT_AFTER_MAGHRIB_MIN * 60_000), "main", undefined, "qadr", tonight);
  }
  if (settings.tarawih) {
    const at = zonedTime(ymd, settings.tarawih, place.tz);
    const night = at < times.fajr ? hijriOfDay(ymd, place.tz, settings.hijriAdjust) : tonight;
    if (night.month === 9) add("ramadan", at, "main", undefined, "tarawih", night);
  }
}

/**
 * All reminders that fall on the user's local calendar day `ymd`; none of a deed paused that day
 * (Settings.pause), so the phone's reminders, full screen and audio, web push and email all stop and
 * resume together.
 */
export function occurrencesOn(settings: Settings, ymd: YMD): Occurrence[] {
  const place = settings.place;
  if (!place) return [];
  const day = ymdKey(ymd);
  if (settings.pause?.scope === "all" && isPaused(settings, "", day)) return [];
  const ts = timeSettings(settings, place);
  const times = dayTimes(ts, ymd);
  const wd = weekday(ymd);
  const out: Occurrence[] = [];
  const add: Add = (deedId, at, kind, prayer, occasion, hijri, slotTag) => {
    if (Number.isNaN(at.getTime())) return; // a time the sun doesn't give that day
    if (isPaused(settings, deedId, day)) return;
    out.push({
      deedId,
      at,
      kind,
      prayer,
      day,
      slot: `${day}|${deedId}|${prayer ?? "-"}|${kind}${occasion ? `|${occasion}` : ""}${slotTag ? `|${slotTag}` : ""}`,
      ...(occasion ? { occasion } : {}),
      ...(hijri ? { hijri } : {}),
    });
  };
  const clockOn = (d: YMD, id: string, time: string) => zonedTime(d, settings.times[id] ?? time, place.tz);
  const clock = (id: string, time: string) => clockOn(ymd, id, time);

  for (const id of new Set(settings.deeds)) {
    const deed = deedOf(id);
    if (!deed) continue;
    const sc = deed.schedule;
    switch (sc.type) {
      case "prayer": {
        if (id === "ramadan") ramadanNights(settings, ymd, times, add);
        if (sc.days && !sc.days.includes(wd)) break;
        if (sc.ramadanOnly && !isRamadan(settings, ymd)) break;
        for (const p of chosenPrayers(settings, id)) {
          const at = prayerReminderAt(settings, id, sc.offsetMin, p, ymd, place.tz, times);
          if (at) add(id, at, "main", p);
        }
        break;
      }
      case "time": {
        if (FAST_EVE.has(id)) {
          const at = clock(id, sc.time);
          // each fast day is reminded once: on that day if the time comes before its sehri ends (a sehri
          // alarm), else the evening before; judged by each day's own sehri end (not Fajr, which the
          // district method or the user's minutes can put later), so a time near dawn never skips a fast
          // or reminds of one twice as dawn moves through the year. On the spring day the time is both
          // before today's sehri end and not before tomorrow's, it reminds of both days' fasts (white days
          // follow each other), the second in a slot of its own. A day that is two kinds of fast (a Monday
          // that is a white day) is reminded once.
          const next = addDays(ymd, 1);
          const days = [...(at < times.sehri ? [ymd] : []), ...(clockOn(next, id, sc.time) >= dayTimes(ts, next).sehri ? [next] : [])];
          let first = true;
          for (const f of days) {
            const fast = fastOn(settings, f, sc.days);
            if (!fast) continue;
            add(id, at, "main", undefined, fast.occasion, fast.hijri, first ? undefined : String(fast.hijri.day));
            first = false;
          }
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
      case "hijri": {
        const h = onHijriDate(ymd, place.tz, settings.hijriAdjust, id === "zakat" && settings.zakatDate ? settings.zakatDate : sc);
        if (h) add(id, clock(id, sc.time), "main", undefined, undefined, h);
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

/**
 * A typical day of the user's reminders, for the deed picker's line: the median over the week from
 * `from` of how many come a day, follow-ups included, and of how many of them `covers` puts over the
 * whole screen (by deed). Without the pause: it is what the deeds themselves bring.
 */
export function typicalDay(settings: Settings, from: YMD, covers: (deedId: string) => boolean): { all: number; screen: number } {
  const s: Settings = { ...settings, pause: null };
  const days = Array.from({ length: 7 }, (_, i) => occurrencesOn(s, addDays(from, i)));
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  return { all: median(days.map((d) => d.length)), screen: median(days.map((d) => d.filter((o) => covers(o.deedId)).length)) };
}

/** The tone that joins the one a user picked when a deed has too few of it: never a warning for "virtues". */
const NEAR: Record<Exclude<Tone, "both">, PassageTone> = { warning: "virtue", virtue: "guidance" };

/**
 * The passages of the user's tone, if there are at least `min`. Otherwise that tone with its NEAR one
 * (a voluntary deed may have no warnings; riba has almost no virtues), and only then all of them — or,
 * `nearOnly`, only when there are none of those two at all (an occasion's few passages: a warning-tone
 * user gets its virtues, even one again and again, never its guidance, as the tone setting says).
 */
function ofTone(list: LibraryPassage[], tone: Tone, min: number, nearOnly = false): LibraryPassage[] {
  if (tone === "both") return list;
  const toned = list.filter((p) => p.tone === tone);
  if (toned.length >= min) return toned;
  const near = list.filter((p) => p.tone === tone || p.tone === NEAR[tone]);
  return near.length >= min || (nearOnly && near.length) ? near : list;
}

/** Tagged for occasions: such a passage comes only at their reminders. */
const forOccasions = (p: LibraryPassage) => Boolean(p.occasions?.length);

/** The passages of `occasion`'s own: its reminders take only these, when there are any (see passagesForDay). */
export function occasionPassages(lib: LibraryPassage[], occasion: Occasion | undefined): LibraryPassage[] {
  return occasion ? lib.filter((p) => p.occasions?.includes(occasion)) : [];
}

/**
 * Passages eligible for a reminder, honouring tone, prayer-specific tags and occasions: an occasion with
 * passages of its own gets those; any other reminder only the deed's untagged ones.
 */
export function eligiblePassages(lib: LibraryPassage[], tone: Tone, prayer?: PrayerName, occasion?: Occasion): LibraryPassage[] {
  const own = occasionPassages(lib, occasion);
  return ofTone(
    own.length ? own : lib.filter((p) => !forOccasions(p) && (!p.prayers?.length || (prayer !== undefined && p.prayers.includes(prayer)))),
    tone,
    1,
  );
}

export function pickPassage(lib: LibraryPassage[], tone: Tone, prayer: PrayerName | undefined, rotation: number, occasion?: Occasion) {
  const pool = eligiblePassages(lib, tone, prayer, occasion);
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

/** Days in an average Hijri year. */
const HIJRI_YEAR_DAYS = 354.367;

/**
 * Reminder days of a deed before `ymd`, counted on its own calendar: every day, its weekdays, months, or
 * Hijri years (`hijri`: the reminder's Hijri date; without it, the years are counted from the day).
 */
export function occurrenceIndex(sc: Schedule, ymd: YMD, hijri?: Hijri): number {
  if (sc.type === "monthly") return ymd.y * 12 + ymd.m - 1;
  if (sc.type === "hijri") return hijri ? hijri.year : Math.floor(dayIndex(ymd) / HIJRI_YEAR_DAYS);
  const day = dayIndex(ymd);
  const days = sc.type === "lastThird" ? undefined : sc.days;
  if (!days?.length) return day;
  const set = [...new Set(days)];
  const e = day + 4; // 1970-01-01 was a Thursday, so e % 7 is the weekday
  return Math.floor(e / 7) * set.length + set.filter((w) => w < e % 7).length;
}

/** Reminder days of a deed within FRESH_DAYS (a year, for a monthly or yearly one) — how long a list must be to last that long. */
export function daysPerWindow(sc: Schedule): number {
  if (sc.type === "monthly") return 12;
  if (sc.type === "hijri") return 1;
  const days = sc.type === "lastThird" ? undefined : sc.days;
  return days?.length ? Math.ceil((FRESH_DAYS * new Set(days).size) / 7) : FRESH_DAYS;
}

/** An occasion's reminders before Hijri date `h`, counted on its own calendar (OCCASION_DATES): the step its passages are walked by. */
export function occasionStep(occasion: Occasion, h: Hijri): number {
  if (occasion === "monthu") return 0;
  const { month, days } = OCCASION_DATES[occasion];
  const cycle = month ? h.year : h.year * 12 + h.month - 1;
  return cycle * days.length + days.filter((d) => d < h.day).length;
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
 * (a short list keeps only as many as fit). Passages tagged for occasions are not in it:
 * they go through occasionOrder.
 */
export function rotationOrder(
  deedId: string,
  all: LibraryPassage[],
  tone: Tone,
  prayers: PrayerName[] | null,
  perDay = 1,
): LibraryPassage[] {
  const specific = (p: LibraryPassage) => prayers !== null && Boolean(p.prayers?.length);
  const eligible = all.filter((p) => !forOccasions(p) && (!specific(p) || p.prayers!.some((x) => prayers!.includes(x))));
  const pool = ofTone(eligible, tone, MIN_TONED);
  const sorted = (xs: LibraryPassage[]) => byHash(deedId, xs);
  const general = pool.filter((p) => !specific(p));
  let special = pool.filter(specific);
  if (perDay > 1) special = special.slice(0, Math.floor(general.length / (perDay - 1)));
  const groups = (["warning", "virtue", "guidance"] as const)
    .map((t) => sorted(general.filter((p) => p.tone === t)))
    .sort((x, y) => y.length - x.length);
  const mixed = groups.reduce((acc, g) => interleave(acc, g), [] as LibraryPassage[]);
  return interleave(mixed, sorted(special));
}

/** A stable order of passages, by a hash of each ref (rotationOrder's). */
function byHash(deedId: string, xs: LibraryPassage[]): LibraryPassage[] {
  return xs.map((p) => [fnv(`${deedId}|${p.ref}`), p] as const).sort((x, y) => x[0] - y[0]).map(([, p]) => p);
}

/**
 * The passages an occasion's reminders go through, in order: those tagged for it, of the user's tone
 * by the rule of rotationOrder, except that an occasion with too few of that tone and its nearest takes
 * those few all the same (no occasion has a warning: the odd nights bring a warning-tone user their one
 * virtue each night, never their guidance; never warnings for virtues). All of them only when it has
 * neither. Empty when it has none of its own.
 */
export function occasionOrder(deedId: string, all: LibraryPassage[], tone: Tone, occasion: Occasion): LibraryPassage[] {
  return byHash(deedId, ofTone(occasionPassages(all, occasion), tone, MIN_TONED, true));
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
 *
 * A reminder for an occasion with passages of its own (an Arafah eve, an odd night of
 * Ramadan) takes one of those instead, walking occasionOrder on the occasion's own
 * calendar, so it is about that day and they come in turn.
 */
export function passagesForDay(
  occurrences: Pick<Occurrence, "deedId" | "prayer" | "kind" | "occasion" | "hijri">[],
  lib: Record<string, LibraryPassage[]>,
  tone: Tone,
  ymd: YMD,
): (LibraryPassage | null)[] {
  const result: (LibraryPassage | null)[] = occurrences.map(() => null);
  const byDeed = new Map<string, number[]>();
  occurrences.forEach((o, i) => byDeed.set(o.deedId, [...(byDeed.get(o.deedId) ?? []), i]));

  for (const [deedId, every] of byDeed) {
    const all = Object.prototype.hasOwnProperty.call(lib, deedId) ? lib[deedId] : undefined;
    const sc = deedOf(deedId)?.schedule;
    if (!all?.length || !sc) continue;
    const idxs: number[] = [];
    for (const i of every) {
      const { occasion, hijri } = occurrences[i];
      const own = occasion && hijri ? occasionOrder(deedId, all, tone, occasion) : [];
      if (own.length) result[i] = own[occasionStep(occasion!, hijri!) % own.length];
      else idxs.push(i);
    }
    if (!idxs.length) continue;
    const prayers = sc.type === "prayer" ? [...new Set(idxs.map((i) => occurrences[i].prayer).filter((p): p is PrayerName => !!p))] : null;
    const mains = idxs.filter((i) => occurrences[i].kind === "main");
    const follows = idxs.filter((i) => occurrences[i].kind === "followup");
    const per = Math.max(mains.length, follows.length, prayers?.length ?? 0);
    const order = rotationOrder(deedId, all, tone, prayers, per);
    const n = order.length;
    if (!n) continue;
    const step = occurrenceIndex(sc, ymd, occurrences[idxs[0]].hijri);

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
