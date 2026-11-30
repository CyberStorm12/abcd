import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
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
