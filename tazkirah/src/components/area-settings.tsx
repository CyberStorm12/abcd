"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { PrayerName } from "@/content/deeds";
import { TIME_KEYS, adjustOf, dayTimes, methodOf, timeSettings, type DayTimes } from "@/lib/prayer";
import { districtByLabel, districtOf } from "@/lib/district";
import { JAMAAT_LEAD_MIN, JUMUAH_LEAD_MIN } from "@/lib/schedule";
import { PRAYERS, PRAYER_BN, PRAYER_BN_OF, type Settings, type TimeKey } from "@/lib/settings";
import { updateSettings } from "@/lib/store";
import { ymdIn, zonedTime, type YMD } from "@/lib/time";
import { bn, bnClock, bnTime } from "@/lib/bn";
import { IconChevron } from "./icons";

/* Settings of the area section (আমল → এলাকা ও নামাজের সময়) beyond the place and method: where the times
   come from, the user's own minutes, the mosque's jamaat times, and Ramadan. */

export const TIME_BN: Record<TimeKey, string> = { ...PRAYER_BN, sunrise: "সূর্যোদয়" };

/** "+২", "−৩" (a real minus sign, as the Hijri adjustment's). */
export const signedBn = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${bn(Math.abs(n))}`;

/** "আপনার সমন্বয়: ফজর −২, মাগরিব +৩ মিনিট": the user's own minutes, as theirs; null when there are none. */
export function adjustLine(adjust: Settings["adjust"] | undefined): string | null {
  const parts = TIME_KEYS.filter((k) => adjustOf(adjust, k) !== 0).map((k) => `${TIME_BN[k]} ${signedBn(adjustOf(adjust, k))}`);
  return parts.length ? `আপনার সমন্বয়: ${parts.join(", ")} মিনিট` : null;
}

/**
 * Which point in Bangladesh the times are for, in a few words: "ঢাকা জেলার প্রান্ত ধরে" (the district
 * method), "ঢাকা জেলা সদরের অবস্থান ধরে" (a district picked from the list, by the plain calculation: its
 * headquarters', whose dawn is a little later than in the district's east and sunset earlier than in its
 * west). null for a place found by GPS (the times are its own) and outside Bangladesh.
 */
export function pointLine(s: Pick<Settings, "place" | "timeSource">): string | null {
  const district = s.place ? districtOf(s.place) : null;
  if (!s.place || !district) return null;
  if (s.timeSource === "ifb") return `${district.label} জেলার প্রান্ত ধরে`;
  return districtByLabel(s.place.label) ? `${district.label} জেলা সদরের অবস্থান ধরে` : null;
}

/** Where the times come from, in one line: the point they are for (pointLine), and the calculation method. */
export function sourceLine(s: Pick<Settings, "place" | "timeSource" | "method">): string {
  const method = `হিসাব পদ্ধতি: ${methodOf(s.method).label.split(" (")[0]}`;
  const point = pointLine(s);
  return point ? `${point} · ${method}` : method;
}

/**
 * The district method's line. Only its sehri and iftar are the Islamic Foundation's (its Ramadan
 * timetables reproduce, prayer.ts); the year's prayer times by the same edges are not its printed ones.
 */
export const IFB_NOTE = (district: string) =>
  `${district} জেলার প্রান্তগুলো ধরে, যাতে জেলার সব জায়গায় চলে। ইসলামিক ফাউন্ডেশন রমজানের সাহরি-ইফতার এভাবে হিসাব করে; সারা বছরের নামাজের সময় তাদের ছাপা সময়সূচি থেকে কয়েক মিনিট আলাদা হতে পারে।`;

/**
 * সময়ের উৎস: the plain calculation at the place, or the Islamic Foundation's district method. Only for a
 * place in Bangladesh; elsewhere the method does nothing, so the choice isn't shown.
 */
export function TimeSource({ settings }: { settings: Settings }) {
  const district = settings.place ? districtOf(settings.place) : null;
  if (!district || !settings.place) return null;
  const options: { id: Settings["timeSource"]; title: string; desc: string }[] = [
    { id: "calc", title: "সাধারণ হিসাব", desc: districtByLabel(settings.place.label) ? `${district.label} জেলা সদরের অবস্থান ধরে` : "আপনার অবস্থান ধরে" },
    { id: "ifb", title: "জেলার প্রান্ত ধরে (ইসলামিক ফাউন্ডেশনের রমজান সময়সূচির নিয়ম)", desc: IFB_NOTE(district.label) },
  ];
  return (
    <div>
      <p id="time-source-l" className="eyebrow mb-1.5">
        সময়ের উৎস
      </p>
      <div role="radiogroup" aria-labelledby="time-source-l" className="leaf divide-y divide-rule overflow-hidden !shadow-none">
        {options.map((o) => {
          const on = settings.timeSource === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => updateSettings({ timeSource: o.id })}
              className={`flex w-full items-start gap-3 gutter py-3 text-left transition ${on ? "bg-green-wash/55" : "hover:bg-paper-sunk/60"}`}
            >
              <span className={`mt-1 grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] ${on ? "border-green" : "border-ink-3"}`}>
                {on && <span className="size-2.5 rounded-full bg-green" />}
              </span>
              <span>
                <span className="block font-semibold text-ink">{o.title}</span>
                <span className="block text-[0.95rem] leading-6 text-ink-3">{o.desc}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The fold's one line: the minutes are for when each waqt begins, as a printed calendar or the mosque's
 * list gives it, not the adhan (later in Bangladesh), which would show a waqt as beginning late.
 */
export const ADJUST_NOTE =
  "ক্যালেন্ডার বা মসজিদের তালিকায় ওয়াক্ত শুরুর সময় কয়েক মিনিট আলাদা হলে মেলান। আজানের সময় নয়, কারণ আজান ওয়াক্ত শুরুর পরে হয়; জামাতের সময় নিচে আলাদা দিন।";

/** The user's own minutes for each time (−30…+30), each shown with the time it gives today; folded until opened. */
export function Adjustments({ settings }: { settings: Settings }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" className="btn btn-text !px-0" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        ওয়াক্ত শুরুর সময় মেলান
      </button>
      {open && (
        <>
          <p className="text-[0.95rem] leading-6 text-ink-3">{ADJUST_NOTE}</p>
          <AdjustRows settings={settings} />
        </>
      )}
    </div>
  );
}

function AdjustRows({ settings }: { settings: Settings }) {
  const place = settings.place;
  const today = useMemo(() => (place ? dayTimes(timeSettings(settings, place), ymdIn(new Date(), place.tz)) : null), [settings, place]);
  const set = (k: TimeKey, v: number) => {
    const next = { ...settings.adjust };
    if (v === 0) delete next[k];
    else next[k] = Math.max(-30, Math.min(30, v));
    updateSettings({ adjust: next });
  };
  const any = TIME_KEYS.some((k) => adjustOf(settings.adjust, k) !== 0);
  const step =
    "inline-flex min-h-12 shrink-0 items-center gap-1 rounded-full border border-rule-strong px-3 text-[0.95rem] leading-none text-ink transition hover:bg-paper-sunk disabled:opacity-40";
  return (
    <div className="mt-1">
      <ul className="divide-y divide-rule border-y border-rule">
        {TIME_KEYS.map((k) => {
          const v = adjustOf(settings.adjust, k);
          return (
            <li key={k} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
              <span className="min-w-[8rem] flex-1">
                <span className="font-medium text-ink">{TIME_BN[k]}</span>
                {today && place && <span className="ml-2 text-[0.95rem] text-ink-3 tabular-nums">{bnTime(today[k], place.tz)}</span>}
              </span>
              <span className="flex items-center gap-2">
                <button type="button" className={step} aria-label={`${TIME_BN[k]} এক মিনিট আগে`} disabled={v <= -30} onClick={() => set(k, v - 1)}>
                  <span aria-hidden className="text-[1.2rem]">−</span> আগে
                </button>
                <span className={`w-10 text-center tabular-nums ${v ? "font-semibold text-green" : "text-ink-3"}`} aria-live="polite">
                  {signedBn(v)}
                </span>
                <button type="button" className={step} aria-label={`${TIME_BN[k]} এক মিনিট পরে`} disabled={v >= 30} onClick={() => set(k, v + 1)}>
                  পরে <span aria-hidden className="text-[1.2rem]">+</span>
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {any && (
        <button type="button" className="btn btn-text !px-0" onClick={() => updateSettings({ adjust: {} })}>
          সব সমন্বয় মুছুন
        </button>
      )}
    </div>
  );
}

/** "13:30" → "দুপুর ১:৩০". */
const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return bnClock(new Date(Date.UTC(2000, 0, 1, h, m)), "UTC");
};

type JamaatKey = PrayerName | "jumuah";
const JAMAAT_KEYS: JamaatKey[] = [...PRAYERS, "jumuah"];
const JAMAAT_BN: Record<JamaatKey, string> = { ...PRAYER_BN, jumuah: "জুমা" };
const JAMAAT_BN_OF: Record<JamaatKey, string> = { ...PRAYER_BN_OF, jumuah: "জুমার" };

/** What a mosque time does, in one line (the reminders are schedule.ts's). */
export const JAMAAT_NOTE = `সময় দিলে “মসজিদে জামাতে নামাজ”-এর রিমাইন্ডার জামাতের ${bn(JAMAAT_LEAD_MIN)} মিনিট আগে আসবে, আর “জুমার নামাজ”-এর রিমাইন্ডার জুমার ${bn(JUMUAH_LEAD_MIN)} মিনিট আগে।`;

/**
 * Whether a jamaat time falls inside its prayer's time on a day with `t`'s times (Jumu'ah in Dhuhr's).
 * An Isha jamaat after midnight, before Fajr, is that night's.
 */
export function jamaatInWaqt(k: JamaatKey, hhmm: string, day: YMD, tz: string, t: DayTimes): boolean {
  const at = zonedTime(day, hhmm, tz);
  const p: PrayerName = k === "jumuah" ? "dhuhr" : k;
  if (p === "isha") return at >= t.isha || at < t.fajr;
  return at >= t[p] && at < t.ends[p];
}

/** The local mosque's jamaat times, each optional (Settings.jamaat). */
export function MosqueTimes({ settings }: { settings: Settings }) {
  const jamaat = settings.jamaat ?? {};
  const count = JAMAAT_KEYS.filter((k) => jamaat[k]).length;
  const [open, setOpen] = useState(false);
  const place = settings.place;
  const day = place ? ymdIn(new Date(), place.tz) : null;
  const today = useMemo(() => (place && day ? dayTimes(timeSettings(settings, place), day) : null), [settings, place]); // eslint-disable-line react-hooks/exhaustive-deps
  const setTime = (k: JamaatKey, v: string) => {
    const next = { ...jamaat };
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) next[k] = v;
    else delete next[k];
    updateSettings({ jamaat: next });
  };
  return (
    <div>
      <button type="button" className="btn btn-text !px-0 py-1 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        মসজিদের জামাতের সময় (ঐচ্ছিক){count ? ` · ${bn(count)}টি দেওয়া আছে` : ""}
      </button>
      {open && (
        <div className="mt-1">
          <p className="text-[0.95rem] leading-6 text-ink-3">{JAMAAT_NOTE}</p>
          <ul className="mt-2 divide-y divide-rule border-y border-rule">
            {JAMAAT_KEYS.map((k) => {
              const v = jamaat[k];
              const outside = v && place && day && today ? !jamaatInWaqt(k, v, day, place.tz, today) : false;
              return (
                <li key={k} className="py-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label htmlFor={`jamaat-${k}`} className="w-16 shrink-0 font-medium text-ink">
                      {JAMAAT_BN[k]}
                    </label>
                    <input
                      id={`jamaat-${k}`}
                      type="time"
                      className="field !w-auto !py-1"
                      value={v ?? ""}
                      onChange={(e) => setTime(k, e.target.value)}
                    />
                    {v && <span className="flex-1 text-[0.95rem] text-ink-2">{clock(v)}</span>}
                    {v && (
                      <button
                        type="button"
                        className="btn btn-text !px-2"
                        aria-label={`${JAMAAT_BN_OF[k]} সময় মুছুন`}
                        onClick={() => setTime(k, "")}
                      >
                        মুছুন
                      </button>
                    )}
                  </div>
                  {outside && (
                    <p className="mt-1 text-[0.95rem] text-madder">
                      আজ এই সময়টি {k === "jumuah" ? "যোহরের" : JAMAAT_BN_OF[k]} ওয়াক্তের মধ্যে নয়।
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The Ramadan timetable's link (the sehri reminder's own choices are under the Ramadan deed, deed-options.tsx). */
export function RamadanSettings() {
  return (
    <div className="leaf overflow-hidden !shadow-none">
      <Link href="/ramadan" className="flex min-h-14 items-center justify-between gap-4 gutter py-3 hover:bg-paper-sunk/60">
        <span className="font-semibold text-ink">রমজানের সময়সূচি</span>
        <IconChevron size={18} className="shrink-0 text-ink-3" />
      </Link>
    </div>
  );
}

/** What the area section adds under the place and the Hijri date: the mosque's times and Ramadan. */
export function AreaExtras({ settings }: { settings: Settings }) {
  return (
    <div className="mt-5 space-y-4">
      <MosqueTimes settings={settings} />
      <RamadanSettings />
    </div>
  );
}
