import { CalculationMethod, Coordinates, HighLatitudeRule, Madhab, PolarCircleResolution, PrayerTimes, SunnahTimes } from "adhan";
import type { PrayerName } from "@/content/deeds";
import type { MethodId, Place, Settings } from "./settings";
import { adhanDate, addDays, type YMD } from "./time";
import { hijriOfDay } from "./hijri";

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

/** A method by id; anything else (including names on Object.prototype, like "constructor") is Karachi. */
export function methodOf(id: string): Method {
  return Object.prototype.hasOwnProperty.call(METHODS, id) ? METHODS[id] : METHODS.karachi;
}

export type DayTimes = Record<PrayerName | "sunrise", Date> & { middleOfNight: Date; lastThird: Date };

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

export function dayTimes(s: TimeSettings, ymd: YMD): DayTimes {
  const coords = new Coordinates(s.place.lat, s.place.lng);
  const params = methodOf(s.method).make();
  params.madhab = s.madhab === "shafi" ? Madhab.Shafi : Madhab.Hanafi;
  // Beyond 48° a method's twilight can last all night in summer (Isha near or past the next Fajr): there Fajr
  // and Isha stay within the method's own share of the night (angle/60, adhan's TwilightAngle). On the other
  // nights the method's times are kept as they are (a seventh of the night would move them all year round).
  // Moonsighting has its own seasonal rule.
  params.highLatitudeRule = Math.abs(s.place.lat) > 48 ? HighLatitudeRule.TwilightAngle : HighLatitudeRule.MiddleOfTheNight;
  // inside the polar circles, a day without sunrise or sunset takes its times from the nearest day that has them
  params.polarCircleResolution = PolarCircleResolution.AqrabYaum;
  // Umm al-Qura's timetable puts Isha 30 minutes later in Ramadan (see adhan's METHODS.md)
  if (s.method === "ummalqura" && hijriOfDay(ymd, s.place.tz, s.hijriAdjust ?? 0).month === 9) params.adjustments.isha = 30;
  const pt = new PrayerTimes(coords, adhanDate(ymd), params);
  const sunnah = new SunnahTimes(pt);
  return {
    fajr: pt.fajr,
    sunrise: pt.sunrise,
    dhuhr: pt.dhuhr,
    asr: pt.asr,
    maghrib: pt.maghrib,
    isha: pt.isha,
    middleOfNight: sunnah.middleOfTheNight,
    lastThird: sunnah.lastThirdOfTheNight,
  };
}

/** When each prayer's time runs out (used for the follow-up reminder); `t` saves recomputing that day's times. */
export function prayerEnds(s: TimeSettings, ymd: YMD, t: DayTimes = dayTimes(s, ymd)): Record<PrayerName, Date> {
  return { fajr: t.sunrise, dhuhr: t.asr, asr: t.maghrib, maghrib: t.isha, isha: t.middleOfNight };
}

export function previousDayTimes(s: TimeSettings, ymd: YMD) {
  return dayTimes(s, addDays(ymd, -1));
}
