import { CalculationMethod, Coordinates, Madhab, PrayerTimes, SunnahTimes } from "adhan";
import type { PrayerName } from "@/content/deeds";
import type { Settings } from "./settings";
import { adhanDate, addDays, type YMD } from "./time";

export const METHODS: Record<string, { label: string; make: () => ReturnType<typeof CalculationMethod.Karachi> }> = {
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
};

export type DayTimes = Record<PrayerName | "sunrise", Date> & { middleOfNight: Date; lastThird: Date };

type TimeSettings = Pick<Settings, "method" | "madhab"> & { place: NonNullable<Settings["place"]> };

export function dayTimes(s: TimeSettings, ymd: YMD): DayTimes {
  const params = (METHODS[s.method] ?? METHODS.karachi).make();
  params.madhab = s.madhab === "shafi" ? Madhab.Shafi : Madhab.Hanafi;
  const pt = new PrayerTimes(new Coordinates(s.place.lat, s.place.lng), adhanDate(ymd), params);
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

/** When each prayer's time runs out (used for the follow-up reminder). */
export function prayerEnds(s: TimeSettings, ymd: YMD): Record<PrayerName, Date> {
  const t = dayTimes(s, ymd);
  return { fajr: t.sunrise, dhuhr: t.asr, asr: t.maghrib, maghrib: t.isha, isha: t.middleOfNight };
}

export function previousDayTimes(s: TimeSettings, ymd: YMD) {
  return dayTimes(s, addDays(ymd, -1));
}
