import { DEED_BY_ID, FAST_KINDS, type FastKind, type PrayerName } from "@/content/deeds";

export type Tone = "warning" | "virtue" | "both";
export type Translation = "zakaria" | "taisirul" | "muhiuddin";

export type Place = { lat: number; lng: number; label: string; tz: string };

/** A computed time the user can move by whole minutes. */
export type TimeKey = PrayerName | "sunrise";

/** Prayer-time calculation methods (their names and parameters are in prayer.ts). */
export const METHOD_IDS = ["karachi", "mwl", "ummalqura", "egyptian", "dubai", "qatar", "kuwait", "singapore", "isna", "moonsighting", "turkey"] as const;
export type MethodId = (typeof METHOD_IDS)[number];

/** Everything the reminder engine needs — mirrored to the server. */
export type Settings = {
  deeds: string[];
  /** For deeds where the user picks prayers (salah, jamaah). */
  prayers: Record<string, PrayerName[]>;
  /** HH:MM overrides for clock-time deeds. */
  times: Record<string, string>;
  tone: Tone;
  /** Second reminder before a prayer's time runs out if it isn't marked done. */
  followUp: boolean;
  place: Place | null;
  method: string;
  madhab: "hanafi" | "shafi";
  hijriAdjust: number;
  translation: Translation;
  showEnglish: boolean;
  arScale: number;
  /** The Bengali (and English) passage text's size, as a multiple of the default (0.9–1.6): ayah meanings, hadith, reminders. */
  bnScale: number;
  /** The user's own corrections to the computed times, in whole minutes (−30…+30), e.g. to match the local mosque. */
  adjust: Partial<Record<TimeKey, number>>;
  /** "ifb": inside Bangladesh, the Islamic Foundation's district method (the district's edges); "calc": the plain calculation. */
  timeSource: "calc" | "ifb";
  /** The local mosque's jamaat times ("HH:MM"); `jumuah` is Friday's. The jamaah and Jumu'ah reminders follow them when set. */
  jamaat: Partial<Record<PrayerName | "jumuah", string>>;
  /** Minutes before sehri ends (dawn; DayTimes.sehri) that the Ramadan sehri reminder comes. */
  sehriLead: number;
  /** The voluntary fasts the fasting deed reminds of, the evening before each (at least one). */
  fasts: FastKind[];
  /** Zakat's day each year, a Hijri date; day 30 of a 29-day month falls on its last day. */
  zakatDate: { month: number; day: number };
  /** Ramadan deed: a reminder on the evenings that begin the odd nights of the last ten (21st…29th). */
  oddNights: boolean;
  /** Ramadan deed: the local mosque's tarawih time ("HH:MM"), reminded every night of Ramadan; null: off. */
  tarawih: string | null;
  /**
   * Reminders paused through `until` (the local date, inclusive): the prayers' (salah with its follow-ups,
   * jamaah, Jumu'ah: schedule.ts PRAYER_DEEDS) or all of them. null: none. No reason is asked or kept.
   */
  pause: Pause | null;
};

export type Pause = { until: string; scope: "salah" | "all" };

export const DEFAULT_SETTINGS: Settings = {
  deeds: [],
  prayers: {},
  times: {},
  tone: "warning",
  followUp: true,
  place: null,
  method: "karachi",
  madhab: "hanafi",
  hijriAdjust: 0,
  translation: "zakaria",
  showEnglish: false,
  arScale: 1,
  bnScale: 1,
  adjust: {},
  timeSource: "calc",
  jamaat: {},
  sehriLead: 45,
  fasts: ["monthu"],
  zakatDate: { month: 9, day: 1 },
  oddNights: true,
  tarawih: null,
  pause: null,
};

export const TRANSLATIONS: Record<Translation, { label: string; by: string }> = {
  zakaria: { label: "ড. আবু বকর মুহাম্মাদ যাকারিয়া", by: "বাদশাহ ফাহাদ কুরআন মুদ্রণ কমপ্লেক্স" },
  taisirul: { label: "তাইসীরুল কুরআন", by: "তাওহীদ পাবলিকেশন্স" },
  muhiuddin: { label: "মাওলানা মুহিউদ্দীন খান", by: "মা‘আরেফুল কুরআন" },
};

export const PRAYER_BN: Record<PrayerName, string> = {
  fajr: "ফজর",
  dhuhr: "যোহর",
  asr: "আসর",
  maghrib: "মাগরিব",
  isha: "এশা",
};
export const PRAYER_BN_OF: Record<PrayerName, string> = {
  fajr: "ফজরের",
  dhuhr: "যোহরের",
  asr: "আসরের",
  maghrib: "মাগরিবের",
  isha: "এশার",
};
export const PRAYERS: PrayerName[] = ["fajr", "dhuhr", "asr", "maghrib", "isha"];

/**
 * Validation for settings arriving from the client (and for every profile read back from the server's
 * database). Deeds and methods must be real ones: a name like "constructor" or "__proto__" would
 * otherwise reach a lookup table's prototype and break the scheduler.
 */
export function sanitizeSettings(input: unknown): Settings {
  const s = (input && typeof input === "object" ? input : {}) as Partial<Settings>;
  const str = (v: unknown, max = 64) => (typeof v === "string" ? v.slice(0, max) : "");
  const time = (v: unknown) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
  // hasOwnProperty, not Object.hasOwn: the app also runs in old Android WebViews
  const isDeed = (k: unknown): k is string => typeof k === "string" && Object.prototype.hasOwnProperty.call(DEED_BY_ID, k);
  const prayers: Record<string, PrayerName[]> = {};
  for (const [k, v] of Object.entries(s.prayers ?? {})) {
    if (isDeed(k) && Array.isArray(v)) prayers[k] = [...new Set(v.filter((p): p is PrayerName => PRAYERS.includes(p as PrayerName)))];
  }
  const times: Record<string, string> = {};
  for (const [k, v] of Object.entries(s.times ?? {})) {
    const t = time(v);
    if (isDeed(k) && t) times[k] = t;
  }
  const record = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  const adjust: Partial<Record<TimeKey, number>> = {};
  for (const k of [...PRAYERS, "sunrise"] as TimeKey[]) {
    const v = record(s.adjust)[k];
    if (typeof v === "number" && Number.isInteger(v) && v !== 0) adjust[k] = Math.max(-30, Math.min(30, v));
  }
  const jamaat: Partial<Record<PrayerName | "jumuah", string>> = {};
  for (const k of [...PRAYERS, "jumuah"] as const) {
    const t = time(record(s.jamaat)[k]);
    if (t) jamaat[k] = t;
  }
  const place = s.place;
  const validPlace =
    place &&
    typeof place.lat === "number" &&
    typeof place.lng === "number" &&
    Math.abs(place.lat) <= 90 &&
    Math.abs(place.lng) <= 180 &&
    typeof place.tz === "string" &&
    isValidTimeZone(place.tz)
      ? { lat: place.lat, lng: place.lng, label: str(place.label, 80), tz: place.tz }
      : null;
  return {
    deeds: Array.isArray(s.deeds) ? [...new Set(s.deeds.filter(isDeed))] : [],
    prayers,
    times,
    tone: s.tone === "virtue" || s.tone === "both" ? s.tone : "warning",
    followUp: s.followUp !== false,
    place: validPlace,
    method: (METHOD_IDS as readonly unknown[]).includes(s.method) ? (s.method as MethodId) : "karachi",
    madhab: s.madhab === "shafi" ? "shafi" : "hanafi",
    hijriAdjust: Number.isInteger(s.hijriAdjust) ? Math.max(-2, Math.min(2, s.hijriAdjust as number)) : 0,
    translation: s.translation === "taisirul" || s.translation === "muhiuddin" ? s.translation : "zakaria",
    showEnglish: Boolean(s.showEnglish),
    arScale: typeof s.arScale === "number" && Number.isFinite(s.arScale) ? Math.max(0.8, Math.min(1.6, s.arScale)) : 1,
    bnScale: typeof s.bnScale === "number" && Number.isFinite(s.bnScale) ? Math.max(0.9, Math.min(1.6, s.bnScale)) : 1,
    adjust,
    timeSource: s.timeSource === "ifb" ? "ifb" : "calc",
    jamaat,
    sehriLead: Number.isInteger(s.sehriLead) ? Math.max(15, Math.min(120, s.sehriLead as number)) : 45,
    fasts: fastKinds(s.fasts),
    zakatDate: hijriDate(s.zakatDate, DEFAULT_SETTINGS.zakatDate),
    oddNights: s.oddNights !== false,
    tarawih: time(s.tarawih),
    pause: pauseOf(s.pause),
  };
}

/** A real local date ("YYYY-MM-DD"; not "2027-02-30"), else null. */
export function dateKey(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  // Date.UTC reads years 0–99 as 1900s: those never match either
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? v : null;
}

/** A pause with a real last day; a scope other than the prayers' is all. */
function pauseOf(v: unknown): Pause | null {
  const p = (v && typeof v === "object" ? v : {}) as { until?: unknown; scope?: unknown };
  const until = dateKey(p.until);
  return until ? { until, scope: p.scope === "salah" ? "salah" : "all" } : null;
}

/** Real kinds, in FAST_KINDS order; none (or not a list) is the default, Monday and Thursday. */
function fastKinds(v: unknown): FastKind[] {
  const list = Array.isArray(v) ? FAST_KINDS.filter((k) => v.includes(k)) : [];
  return list.length ? list : [...DEFAULT_SETTINGS.fasts];
}

/** A Hijri month (1–12) and day (1–30), else `fallback`. */
function hijriDate(v: unknown, fallback: { month: number; day: number }): { month: number; day: number } {
  const d = (v && typeof v === "object" ? v : {}) as { month?: unknown; day?: unknown };
  const ok = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= max;
  return ok(d.month, 12) && ok(d.day, 30) ? { month: d.month as number, day: d.day as number } : { ...fallback };
}

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
