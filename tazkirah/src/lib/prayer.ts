import { CalculationMethod, Coordinates, HighLatitudeRule, Madhab, PolarCircleResolution, PrayerTimes, Rounding } from "adhan";
import type { PrayerName } from "@/content/deeds";
import type { MethodId, Place, Settings, TimeKey } from "./settings";
import { adhanDate, addDays, ymdIn, ymdKey, type YMD } from "./time";
import { hijriOfDay } from "./hijri";
import { districtOf, type District } from "./district";

type Method = { label: string; make: () => ReturnType<typeof CalculationMethod.Karachi> };

export const METHODS: Record<string, Method> = {
  karachi: { label: "ইউনিভার্সিটি অব ইসলামিক সায়েন্সেস, করাচি (বাংলাদেশে প্রচলিত)", make: CalculationMethod.Karachi },
  mwl: { label: "মুসলিম ওয়ার্ল্ড লীগ", make: CalculationMethod.MuslimWorldLeague },
  ummalqura: { label: "উম্মুল কুরা, মক্কা", make: CalculationMethod.UmmAlQura },
  egyptian: { label: "মিশরীয় জেনারেল অথরিটি", make: CalculationMethod.Egyptian },
  dubai: { label: "দুবাই", make: CalculationMethod.Dubai },
  qatar: { label: "কাতার", make: CalculationMethod.Qatar },
  kuwait: { label: "কুয়েত", make: CalculationMethod.Kuwait },
  singapore: { label: "সিঙ্গাপুর / মালয়েশিয়া", make: CalculationMethod.Singapore },
  isna: { label: "উত্তর আমেরিকা (ISNA)", make: CalculationMethod.NorthAmerica },
  moonsighting: { label: "মুনসাইটিং কমিটি", make: CalculationMethod.MoonsightingCommittee },
  turkey: { label: "তুরস্ক (দিয়ানেত)", make: CalculationMethod.Turkey },
} satisfies Record<MethodId, Method>;

const ownMethod = (id: string) => Object.prototype.hasOwnProperty.call(METHODS, id);

/** A method by id; anything else (including names on Object.prototype, like "constructor") is Karachi. */
export function methodOf(id: string): Method {
  return ownMethod(id) ? METHODS[id] : METHODS.karachi;
}

/**
 * A day's times. `sehri` is when sehri ends and `iftar` when the fast is broken: Fajr's and Maghrib's
 * exact times rounded the safe way (sehri down, iftar up), except that the user's own minutes can move
 * sehri earlier and iftar later but never the other way, and that with the district method sehri ends at
 * the district's earliest Fajr (see districtTimes). `ends`: when each prayer's time runs out (prayerEnds).
 */
export type DayTimes = Record<PrayerName | "sunrise", Date> & {
  middleOfNight: Date;
  lastThird: Date;
  sehri: Date;
  iftar: Date;
  ends: Record<PrayerName, Date>;
};

/** `hijriAdjust` only matters for Umm al-Qura, whose Isha is later in Ramadan. */
export type TimeSettings = Pick<Settings, "method" | "madhab"> & {
  place: NonNullable<Settings["place"]>;
  hijriAdjust?: number;
  adjust?: Settings["adjust"];
  timeSource?: Settings["timeSource"];
};

/** Everything prayer times depend on, for `place`. Build TimeSettings only through this, so no setting is left out. */
export function timeSettings(
  s: Pick<Settings, "method" | "madhab" | "hijriAdjust"> & Partial<Pick<Settings, "adjust" | "timeSource">>,
  place: Place,
): TimeSettings {
  return { method: s.method, madhab: s.madhab, place, hijriAdjust: s.hijriAdjust, adjust: s.adjust ?? {}, timeSource: s.timeSource ?? "calc" };
}

/** The times the user can move, in the order of the day. */
export const TIME_KEYS: TimeKey[] = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];

/** The user's whole minutes for one time, as sanitizeSettings keeps them (−30…+30); anything else is 0. */
export function adjustOf(adjust: Settings["adjust"] | undefined, k: TimeKey): number {
  const v = adjust ? adjust[k] : undefined;
  return typeof v === "number" && Number.isFinite(v) ? Math.max(-30, Math.min(30, Math.round(v))) : 0;
}

/** The district whose edges the times follow ("ifb", inside Bangladesh), else null: the plain calculation at the place. */
export function districtSource(s: Pick<TimeSettings, "place" | "timeSource">): District | null {
  return s.timeSource === "ifb" ? districtOf(s.place) : null;
}

/**
 * A day's times as epoch ms, before the user's own minutes. `dhuhrEnd`, `asrEnd`, `maghribEnd`: when those
 * prayers' times run out, the next one's start, except with the district method (its earliest, not latest).
 */
type Base = Record<PrayerName | "sunrise" | "middleOfNight" | "lastThird" | "sehri" | "iftar" | "dhuhrEnd" | "asrEnd" | "maghribEnd", number>;

function paramsFor(s: TimeSettings, ymd: YMD, lat: number) {
  const params = methodOf(s.method).make();
  params.madhab = s.madhab === "shafi" ? Madhab.Shafi : Madhab.Hanafi;
  // Beyond 48° a method's twilight can last all night in summer (Isha near or past the next Fajr): there Fajr
  // and Isha stay within the method's own share of the night (angle/60, adhan's TwilightAngle). On the other
  // nights the method's times are kept as they are (a seventh of the night would move them all year round).
  // Moonsighting has its own seasonal rule.
  params.highLatitudeRule = Math.abs(lat) > 48 ? HighLatitudeRule.TwilightAngle : HighLatitudeRule.MiddleOfTheNight;
  // inside the polar circles, a day without sunrise or sunset takes its times from the nearest day that has them
  params.polarCircleResolution = PolarCircleResolution.AqrabYaum;
  // Umm al-Qura's timetable puts Isha 30 minutes later in Ramadan (see adhan's METHODS.md)
  if (s.method === "ummalqura" && hijriOfDay(ymd, s.place.tz, s.hijriAdjust ?? 0).month === 9) params.adjustments.isha = 30;
  return params;
}

const MINUTE = 60_000;
const down = (ms: number) => (Number.isFinite(ms) ? Math.floor(ms / MINUTE) * MINUTE : NaN);
const up = (ms: number) => (Number.isFinite(ms) ? Math.ceil(ms / MINUTE) * MINUTE : NaN);

/** A day's exact times at `at` (unrounded; the method's own minutes included). */
function exactTimes(s: TimeSettings, ymd: YMD, at: Coordinates): PrayerTimes {
  const params = paramsFor(s, ymd, s.place.lat);
  params.rounding = Rounding.None;
  return new PrayerTimes(at, adhanDate(ymd), params);
}

/**
 * The plain calculation, at the place itself, from the exact times rounded as the district method rounds them
 * (districtTimes): a time that begins something (each prayer, iftar, the last third of the night) up to the
 * minute, one that ends something (sehri, sunrise, the middle of the night, each prayer's time) down. adhan's
 * own rounding to the nearest minute could show Fajr or Maghrib up to half a minute before dawn or sunset,
 * and sunrise, where Fajr's time ends, up to half a minute after it.
 */
function placeTimes(s: TimeSettings, ymd: YMD): Base {
  const at = new Coordinates(s.place.lat, s.place.lng);
  const exact = exactTimes(s, ymd, at);
  const fajr = exact.fajr.getTime();
  const maghrib = exact.maghrib.getTime();
  // the night runs from Maghrib to the next day's Fajr (as adhan's SunnahTimes takes it, unrounded here)
  const night = exactTimes(s, addDays(ymd, 1), at).fajr.getTime() - maghrib;
  return {
    fajr: up(fajr),
    sunrise: down(exact.sunrise.getTime()),
    dhuhr: up(exact.dhuhr.getTime()),
    asr: up(exact.asr.getTime()),
    maghrib: up(maghrib),
    isha: up(exact.isha.getTime()),
    middleOfNight: down(maghrib + night / 2),
    lastThird: up(maghrib + (night * 2) / 3),
    sehri: down(fajr),
    iftar: up(maghrib),
    dhuhrEnd: down(exact.asr.getTime()),
    asrEnd: down(maghrib),
    maghribEnd: down(exact.isha.getTime()),
  };
}

/** Each edge point's exact times on one day (unrounded epoch ms, in the order of District.edge). */
type PointDay = Record<PrayerName | "sunrise", Float64Array>;

const pointDays = new Map<string, PointDay>();
const districtDays = new Map<string, Base>();
/** Both caches hold a district's days per method; the server sees many users, so they are emptied when full. */
const CACHE_MAX = 3000;

const cacheKey = (d: District, s: TimeSettings, ymd: YMD) =>
  `${d.index}|${ymdKey(ymd)}|${ownMethod(s.method) ? s.method : "karachi"}|${s.madhab === "shafi" ? "s" : "h"}|${s.method === "ummalqura" ? s.hijriAdjust ?? 0 : ""}`;

function remember<T>(map: Map<string, T>, key: string, value: T): T {
  if (map.size >= CACHE_MAX) map.clear();
  map.set(key, value);
  return value;
}

function pointDay(d: District, s: TimeSettings, ymd: YMD): PointDay {
  const key = cacheKey(d, s, ymd);
  const known = pointDays.get(key);
  if (known) return known;
  const n = d.edge.length;
  const out: PointDay = { fajr: new Float64Array(n), sunrise: new Float64Array(n), dhuhr: new Float64Array(n), asr: new Float64Array(n), maghrib: new Float64Array(n), isha: new Float64Array(n) };
  const params = paramsFor(s, ymd, d.edge[0].lat);
  params.rounding = Rounding.None;
  const date = adhanDate(ymd);
  d.edge.forEach((p, i) => {
    const pt = new PrayerTimes(new Coordinates(p.lat, p.lng), date, params);
    out.fajr[i] = pt.fajr.getTime();
    out.sunrise[i] = pt.sunrise.getTime();
    out.dhuhr[i] = pt.dhuhr.getTime();
    out.asr[i] = pt.asr.getTime();
    out.maghrib[i] = pt.maghrib.getTime();
    out.isha[i] = pt.isha.getTime();
  });
  return remember(pointDays, key, out);
}

const earliest = (a: Float64Array) => a.reduce((m, v) => (v < m ? v : m), Infinity);
const latest = (a: Float64Array) => a.reduce((m, v) => (v > m ? v : m), -Infinity);

/**
 * The Islamic Foundation's district method: the times hold anywhere in the district, taken over its
 * outermost points (district.ts). A time that begins something (each prayer, iftar, the last third of the
 * night) is the latest of them, rounded up to the minute; one that ends something (sehri, sunrise, the
 * middle of the night, each prayer's time) the earliest, rounded down. So sehri ends at the district's
 * earliest Fajr while Fajr's prayer begins at its latest, and Asr's time runs out at its earliest sunset
 * though Maghrib begins at its latest.
 */
function districtTimes(d: District, s: TimeSettings, ymd: YMD): Base {
  const key = cacheKey(d, s, ymd);
  const known = districtDays.get(key);
  if (known) return known;
  const a = pointDay(d, s, ymd);
  const next = pointDay(d, s, addDays(ymd, 1));
  let middle = Infinity;
  let third = -Infinity;
  for (let i = 0; i < d.edge.length; i++) {
    const night = next.fajr[i] - a.maghrib[i];
    middle = Math.min(middle, a.maghrib[i] + night / 2);
    third = Math.max(third, a.maghrib[i] + (night * 2) / 3);
  }
  return remember(districtDays, key, {
    fajr: up(latest(a.fajr)),
    sunrise: down(earliest(a.sunrise)),
    dhuhr: up(latest(a.dhuhr)),
    asr: up(latest(a.asr)),
    maghrib: up(latest(a.maghrib)),
    isha: up(latest(a.isha)),
    middleOfNight: down(middle),
    lastThird: up(third),
    sehri: down(earliest(a.fajr)),
    iftar: up(latest(a.maghrib)),
    dhuhrEnd: down(earliest(a.asr)),
    asrEnd: down(earliest(a.maghrib)),
    maghribEnd: down(earliest(a.isha)),
  });
}

/**
 * The day's times for the user's place: by the district method (`timeSource` "ifb", inside Bangladesh) or
 * the plain calculation, then moved by the user's own minutes. Those move when each prayer's own time is
 * said to begin, and never anything the other way: sehri never later nor iftar earlier (a positive Fajr or
 * negative Maghrib minute, a mosque's adhan, leaves them where they were), and no prayer's time ends later
 * than calculated (a positive Asr minute doesn't make Dhuhr's time last longer; a negative one ends it
 * sooner).
 */
export function dayTimes(s: TimeSettings, ymd: YMD): DayTimes {
  const district = districtSource(s);
  const b = district ? districtTimes(district, s, ymd) : placeTimes(s, ymd);
  const m = (k: TimeKey) => adjustOf(s.adjust, k) * MINUTE;
  const end = (next: TimeKey, calculated: number) => new Date(Math.min(b[next] + m(next), calculated));
  return {
    fajr: new Date(b.fajr + m("fajr")),
    sunrise: new Date(b.sunrise + m("sunrise")),
    dhuhr: new Date(b.dhuhr + m("dhuhr")),
    asr: new Date(b.asr + m("asr")),
    maghrib: new Date(b.maghrib + m("maghrib")),
    isha: new Date(b.isha + m("isha")),
    middleOfNight: new Date(b.middleOfNight),
    lastThird: new Date(b.lastThird),
    sehri: new Date(b.sehri + Math.min(0, m("fajr"))),
    iftar: new Date(b.iftar + Math.max(0, m("maghrib"))),
    ends: {
      fajr: end("sunrise", b.sunrise),
      dhuhr: end("asr", b.dhuhrEnd),
      asr: end("maghrib", b.asrEnd),
      maghrib: end("isha", b.maghribEnd),
      isha: new Date(b.middleOfNight),
    },
  };
}

/**
 * The sun at its height (its transit, solar noon) on `ymd`, astronomically, without any method's or the user's
 * minutes (a method's Dhuhr is a minute or more after it): at the place, or with the district method at the
 * district's latest edge, as its Dhuhr is; rounded up, so by the minute shown the sun has passed its height
 * everywhere the times hold.
 */
export function sunTransit(s: TimeSettings, ymd: YMD): Date {
  const params = CalculationMethod.Other();
  params.rounding = Rounding.None;
  params.polarCircleResolution = PolarCircleResolution.AqrabYaum;
  const date = adhanDate(ymd);
  const at = (lat: number, lng: number) => new PrayerTimes(new Coordinates(lat, lng), date, params).dhuhr.getTime();
  const district = districtSource(s);
  const exact = district ? Math.max(...district.edge.map((p) => at(p.lat, p.lng))) : at(s.place.lat, s.place.lng);
  return new Date(up(exact));
}

/**
 * When each prayer's time runs out (used for the follow-up reminder): sunrise, the next prayer's start, the
 * middle of the night for Isha; never later than calculated (dayTimes). `t` saves recomputing that day's times.
 */
export function prayerEnds(s: TimeSettings, ymd: YMD, t: DayTimes = dayTimes(s, ymd)): Record<PrayerName, Date> {
  return t.ends;
}

export function previousDayTimes(s: TimeSettings, ymd: YMD) {
  return dayTimes(s, addDays(ymd, -1));
}

/**
 * The prayer day at `now`, as the home's prayer card shows it: until today's Fajr the prayers are still last
 * night's (Isha's time lasts until Fajr), so before it, yesterday. Without a place, the calendar day in the
 * device's zone. The automatic qada count (qada-auto.ts) closes a prayer day at the same Fajr.
 */
export function prayerDayOf(settings: Pick<Settings, "place" | "method" | "madhab" | "hijriAdjust" | "adjust" | "timeSource">, now: Date): YMD {
  const place = settings.place;
  const today = ymdIn(now, place?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  return place && now < dayTimes(timeSettings(settings, place), today).fajr ? addDays(today, -1) : today;
}
