"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { IS_APP } from "@/lib/target";
import { CATEGORY_LABELS, DEEDS, type Deed, type DeedCategory, type PrayerName } from "@/content/deeds";
import { PLACES, type PlaceOption } from "@/content/places";
import { METHODS, dayTimes, methodOf, timeSettings } from "@/lib/prayer";
import { chosenPrayers, FOLLOW_UP_MIN, typicalDay } from "@/lib/schedule";
import { PRAYERS, PRAYER_BN, dateKey, type Pause, type Settings, type Tone } from "@/lib/settings";
import { getAppState, setPause, syncProfile, update, updateSettings, type AppState } from "@/lib/store";
import { coversScreen } from "@/lib/notify-plan";
import { PAUSE_DAYS, PAUSE_MAX_DAYS, PAUSE_SCOPE_BN, activePause, dayMonthBn, localToday, pauseUntil } from "@/lib/pause";
import { enablePush, disablePush, PUSH_MESSAGES, isIos, isStandalone } from "@/lib/push";
import { ymdIn } from "@/lib/time";
import { BN_WEEKDAYS, bn, bnClock, bnTime } from "@/lib/bn";
import { IconBell, IconCheck, IconMail, IconPin } from "./icons";
import { DeedOptions, deedLine } from "./deed-options";
import { districtAt, districtOf } from "@/lib/district";
import { Adjustments, TimeSource, adjustLine, pointLine } from "./area-settings";

/** A chip keeps its 36px look; its tap area reaches 44px, upward and downward only (the chips are 8px apart). */
const TALL = "relative after:absolute after:inset-x-0 after:-inset-y-1";

/** "21:00" → "রাত ৯:০০": a clock time with the part of the day, as Bengali says it (no AM/PM). */
export function clockBn(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return bnClock(new Date(Date.UTC(2000, 0, 1, h, m)), "UTC");
}

/**
 * When a deed is reminded of. A clock-time deed says its days and the time in effect, so the line
 * follows the time the user sets below it ("প্রতিদিন রাত ৮:৩০", "প্রতি শুক্রবার সকাল ৯:৩০"); a deed
 * at the prayers or at night keeps its own line, unless the user's choices (`s`) change it: zakat's
 * date, the fasts, the Ramadan nights, the mosque's jamaat times (deed-options.tsx deedLine).
 */
export function deedWhen(d: Deed, times: Settings["times"], s?: Partial<Settings>): string {
  const sc = d.schedule;
  const time = sc.type === "time" || sc.type === "monthly" || sc.type === "hijri" ? (Object.prototype.hasOwnProperty.call(times, d.id) ? times[d.id] : sc.time) : null;
  const clock = time ? clockBn(time) : "";
  const own = deedLine(d, clock, s);
  if (own) return own;
  if (sc.type !== "time" && sc.type !== "monthly") return d.blurb;
  if (sc.type === "monthly") return `প্রতি মাসের ${bn(sc.day)} তারিখ, ${clock}`;
  const days = sc.days?.length ? `প্রতি ${sc.days.map((i) => BN_WEEKDAYS[i]).join(" ও ")}` : "প্রতিদিন";
  return `${days} ${clock}`;
}

/** When the second reminder of an unticked prayer comes, for the prayers it is on. */
export function followUpWhen(prayers: PrayerName[]): string {
  const min = bn(FOLLOW_UP_MIN);
  // Isha's comes before half the night: not every school ends Isha's time there
  if (prayers.length === 1 && prayers[0] === "isha") return `রাতের অর্ধেক হওয়ার ${min} মিনিট আগে`;
  return `ওয়াক্ত শেষ হওয়ার ${min} মিনিট আগে${prayers.includes("isha") ? " (এশায় রাতের অর্ধেক হওয়ার আগে)" : ""}`;
}

/* ───────────────────────────── deeds ───────────────────────────── */
/**
 * The deed picker's line: how many deeds, and what a typical day of them brings (schedule.ts typicalDay),
 * "৫টি আমল · দিনে ১৫টি রিমাইন্ডার, ১০টি পুরো স্ক্রিনে". Only the app covers the screen (`screen`: its
 * full-screen choice); without a place the reminders can't be counted.
 */
export function deedCostLine(settings: Settings, screen: { overlay?: boolean; screen?: unknown } | null, now: Date, app = IS_APP): string {
  const n = settings.deeds.length;
  if (!n || !settings.place) return `${bn(n)}টি আমল চালু আছে।`;
  const day = typicalDay(settings, ymdIn(now, settings.place.tz), (deedId) => app && screen !== null && coversScreen(screen, deedId));
  if (!day.all) return `${bn(n)}টি আমল`;
  return `${bn(n)}টি আমল · দিনে ${bn(day.all)}টি রিমাইন্ডার${day.screen ? `, ${bn(day.screen)}টি পুরো স্ক্রিনে` : ""}`;
}

/**
 * "রিমাইন্ডার বিরতি": the prayers' reminders, or all of them, stop through a day the user picks — on every
 * channel, the full screen and the audio too — and come back by themselves after it. No reason is asked.
 * `sehriAlarm`: the app's sehri alarm is on; a pause of the prayers' reminders leaves it ringing (it goes
 * with the fasts: wake-plan.ts), which is said while that scope is chosen.
 */
export function PauseRow({ settings, sehriAlarm = false }: { settings: Settings; sehriAlarm?: boolean }) {
  const today = localToday(settings, new Date());
  const active = activePause(settings.pause, today);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Pause["scope"]>(active?.scope ?? "salah");
  const scope = active?.scope ?? picked;
  const last = pauseUntil(today, PAUSE_MAX_DAYS);
  const pauseTo = (until: string) => setPause({ until, scope }, today);
  const chooseScope = (s: Pause["scope"]) => {
    setPicked(s);
    if (active) setPause({ ...active, scope: s }, today);
  };
  return (
    <div id="pause" className="leaf mb-6 !shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <span>
          <span className="block font-semibold text-ink">রিমাইন্ডার বিরতি</span>
          {active && (
            <span className="block text-[0.85rem] text-ink-2" role="status">
              {dayMonthBn(active.until)} পর্যন্ত · {PAUSE_SCOPE_BN[active.scope]}
            </span>
          )}
        </span>
        <span className="flex flex-wrap gap-2">
          {active && (
            <button type="button" className="btn btn-quiet !min-h-11 !px-3.5 !text-[0.88rem]" onClick={() => setPause(null, today)}>
              এখনই চালু করুন
            </button>
          )}
          <button type="button" className="btn btn-text !min-h-11 !px-2 text-[0.88rem]" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {active ? "বদলান" : "বিরতি দিন"}
          </button>
        </span>
      </div>
      {open && (
        <div className="space-y-3 border-t border-rule px-4 pt-3 pb-4">
          <div role="group" aria-labelledby="pause-scope-l" className="flex flex-wrap items-center gap-2">
            <span id="pause-scope-l" className="mr-1 text-[0.82rem] text-ink-2">
              কোনগুলো
            </span>
            {(["salah", "all"] as const).map((s) => (
              <button key={s} type="button" className={`chip !min-h-9 ${TALL}`} aria-pressed={scope === s} onClick={() => chooseScope(s)}>
                {PAUSE_SCOPE_BN[s]}
              </button>
            ))}
          </div>
          {sehriAlarm && scope === "salah" && <p className="text-[0.82rem] leading-6 text-ink-2">সাহরির অ্যালার্ম বন্ধ থাকবে শুধু “সব” বেছে নিলে।</p>}
          <div role="group" aria-labelledby="pause-days-l" className="flex flex-wrap items-center gap-2">
            <span id="pause-days-l" className="mr-1 text-[0.82rem] text-ink-2">
              কত দিন
            </span>
            {PAUSE_DAYS.map((n) => (
              <button
                key={n}
                type="button"
                className={`chip !min-h-9 ${TALL}`}
                aria-pressed={active?.until === pauseUntil(today, n)}
                aria-label={`${bn(n)} দিন, ${dayMonthBn(pauseUntil(today, n))} পর্যন্ত`}
                onClick={() => {
                  pauseTo(pauseUntil(today, n));
                  setOpen(false);
                }}
              >
                {bn(n)} দিন
              </button>
            ))}
          </div>
          <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-[0.82rem] text-ink-2">অথবা যে তারিখ পর্যন্ত</span>
            <input
              type="date"
              className="field !min-h-11 !w-auto !py-1"
              min={today}
              max={last}
              value={active?.until ?? ""}
              onChange={(e) => {
                const until = dateKey(e.target.value);
                if (until && until >= today && until <= last) pauseTo(until);
              }}
            />
          </label>
        </div>
      )}
    </div>
  );
}

export function DeedPicker({ settings }: { settings: Settings }) {
  const selected = new Set(settings.deeds);
  const toggle = (id: string) => {
    const deeds = selected.has(id) ? settings.deeds.filter((d) => d !== id) : [...settings.deeds, id];
    updateSettings({ deeds });
  };
  const categories = Object.keys(CATEGORY_LABELS) as DeedCategory[];
  return (
    <div className="space-y-8">
      {categories.map((cat) => (
        <section key={cat} aria-labelledby={`cat-${cat}`}>
          <div className="mb-2.5 flex items-baseline gap-2">
            <h3 id={`cat-${cat}`} className="display text-[1.15rem] text-ink">
              {CATEGORY_LABELS[cat].title}
            </h3>
            <span className="text-[0.82rem] text-ink-3">{CATEGORY_LABELS[cat].sub}</span>
          </div>
          <ul className="leaf divide-y divide-rule overflow-hidden !shadow-none">
            {DEEDS.filter((d) => d.category === cat).map((d) => {
              const on = selected.has(d.id);
              const picks = d.schedule.type === "prayer" && d.schedule.userPicksPrayers;
              const clock = d.schedule.type === "time" || d.schedule.type === "monthly" || d.schedule.type === "hijri" ? d.schedule.time : null;
              return (
                <li key={d.id} id={`deed-${d.id}`}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(d.id)}
                    className={`flex w-full items-center gap-4 px-4 py-3.5 text-left transition ${on ? "bg-green-wash/55" : "hover:bg-paper-sunk/60"}`}
                  >
                    <span className="flex-1">
                      <span className="flex flex-wrap items-baseline gap-x-2 font-semibold text-ink">
                        {d.title}
                        {d.note && <span className="text-[0.8rem] font-medium text-ink-3">({d.note})</span>}
                      </span>
                      <span className="mt-0.5 block text-[0.85rem] text-ink-3">{deedWhen(d, settings.times, settings)}</span>
                    </span>
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-full border-[1.5px] transition ${
                        on ? "border-green bg-green text-on-green" : "border-ink-3 text-transparent"
                      }`}
                      aria-hidden
                    >
                      <IconCheck size={15} strokeWidth={2.4} />
                    </span>
                  </button>
                  {on && picks && <PrayerChips deedId={d.id} settings={settings} />}
                  {on && d.id === "salah" && <FollowUp settings={settings} />}
                  {on && <DeedOptions deed={d} settings={settings} />}
                  {on && clock && <TimePick deedId={d.id} fallback={clock} settings={settings} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function PrayerChips({ deedId, settings }: { deedId: string; settings: Settings }) {
  const current = settings.prayers[deedId]?.length ? settings.prayers[deedId] : PRAYERS;
  const toggle = (p: PrayerName) => {
    const next = current.includes(p) ? current.filter((x) => x !== p) : [...current, p];
    if (!next.length) return;
    updateSettings({ prayers: { ...settings.prayers, [deedId]: PRAYERS.filter((x) => next.includes(x)) } });
  };
  return (
    <div className="bg-green-wash/55 px-4 pb-4">
      <p className="mb-2 text-[0.82rem] text-ink-2">কোন ওয়াক্তগুলোতে মনে করাবো?</p>
      <div className="flex flex-wrap gap-2">
        {PRAYERS.map((p) => (
          <button key={p} type="button" className={`chip !min-h-9 aria-[pressed=false]:bg-leaf ${TALL}`} aria-pressed={current.includes(p)} onClick={() => toggle(p)}>
            {PRAYER_BN[p]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The second reminder of a prayer that hasn't been ticked as prayed: under the prayers, only while salah is chosen. */
function FollowUp({ settings }: { settings: Settings }) {
  const on = settings.followUp;
  return (
    <div className="bg-green-wash/55 px-4 pb-3">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => updateSettings({ followUp: !on })}
        className="flex min-h-11 w-full items-center justify-between gap-4 border-t border-rule pt-3 text-left"
      >
        <span>
          <span className="block text-[0.92rem] font-medium text-ink">আদায় করে টিক না দিলে আবার মনে করাবে</span>
          <span className="block text-[0.82rem] leading-6 text-ink-2">{followUpWhen(chosenPrayers(settings, "salah"))}</span>
        </span>
        <span className="switch shrink-0" aria-checked={on} />
      </button>
    </div>
  );
}

/** The clock time of a deed reminded at a set time (its default until changed). */
function TimePick({ deedId, fallback, settings }: { deedId: string; fallback: string; settings: Settings }) {
  return (
    <div className="flex items-center justify-between gap-3 bg-green-wash/55 px-4 pb-3.5">
      <label htmlFor={`t-${deedId}`} className="text-[0.82rem] text-ink-2">
        কখন মনে করাবো?
      </label>
      <input
        id={`t-${deedId}`}
        type="time"
        className="field !min-h-11 !w-auto !py-1"
        value={settings.times[deedId] ?? fallback}
        onChange={(e) => e.target.value && updateSettings({ times: { ...settings.times, [deedId]: e.target.value } })}
      />
    </div>
  );
}

/* ───────────────────────────── tone ───────────────────────────── */
export type ToneExample = { text: string; citation: string };

/**
 * What a tone brings, as rotationOrder (schedule.ts) chooses: only that tone, unless a deed has too few
 * of it (MIN_TONED); then warnings are joined by virtues and virtues by guidance, never by warnings.
 */
export const TONE_NOTE: Record<Tone, string | null> = {
  warning:
    "শুধু সেই আয়াত-হাদিস আসবে, যেখানে শাস্তি বা ভয়াবহ পরিণামের কথা সরাসরি আছে। কোনো আমলে এমন বর্ণনা কম থাকলে সেগুলো কম দিন পরপর ঘুরে আসবে; যে আমলে প্রায় নেই (যেমন তাহাজ্জুদ), সেখানে সাথে তার ফজিলতও আসবে।",
  virtue:
    "শুধু সেই আয়াত-হাদিস আসবে, যেখানে আমলটির পুরস্কার বা উপকারের কথা আছে। যে আমলে এমন বর্ণনা খুব কম (যেমন প্রতিবেশীর হক), সেখানে সাথে সরাসরি নির্দেশনাও আসবে, সতর্কবাণী নয়।",
  both: null,
};

export function TonePicker({ tone, examples }: { tone: Tone; examples: Record<"warning" | "virtue", ToneExample | null> }) {
  const options: { id: Tone; title: string; desc: string; ex?: ToneExample | null }[] = [
    { id: "warning", title: "সতর্কবাণী", desc: "শাস্তি ও পরিণাম নিয়ে কুরআন ও হাদিসে যা এসেছে", ex: examples.warning },
    { id: "virtue", title: "ফজিলত", desc: "পুরস্কার ও উপকার নিয়ে কুরআন ও হাদিসে যা এসেছে", ex: examples.virtue },
    { id: "both", title: "সব ধরনের, পালাক্রমে", desc: "সতর্কবাণী, ফজিলত ও কুরআন-হাদিসের সরাসরি নির্দেশনা" },
  ];
  return (
    <div>
      <div className="space-y-3" role="radiogroup" aria-label="রিমাইন্ডারের ধরন">
        {options.map((o) => {
          const on = tone === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => updateSettings({ tone: o.id })}
              className={`leaf block w-full p-4 text-left !shadow-none transition ${on ? "!border-green ring-1 ring-green" : "hover:!border-rule-strong"}`}
            >
              <span className="flex items-center gap-3">
                <span className={`grid size-5 place-items-center rounded-full border-[1.5px] ${on ? "border-green" : "border-ink-3"}`}>
                  {on && <span className="size-2.5 rounded-full bg-green" />}
                </span>
                <span className="font-semibold text-ink">{o.title}</span>
              </span>
              <span className="mt-1 block pl-8 text-[0.88rem] text-ink-3">{o.desc}</span>
              {o.ex && (
                <span className="mt-3 ml-8 block border-l-2 border-rule-strong pl-3">
                  <span className="bn-text block text-[0.95rem] leading-7 text-ink-2">“{o.ex.text}”</span>
                  <span className="mt-1 block text-[0.8rem] text-ink-3">— {o.ex.citation}</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      {TONE_NOTE[tone] && <p className="mt-3 text-[0.82rem] leading-6 text-ink-3">{TONE_NOTE[tone]}</p>}
    </div>
  );
}

/* ───────────────────────────── place ───────────────────────────── */
/** Latin spellings of every place (the labels are Bengali; many people type in English letters), old names too. */
const LATIN = new Map<string, string[]>(
  Object.entries({
    ঢাকা: ["Dhaka", "Dacca"],
    চট্টগ্রাম: ["Chattogram", "Chittagong", "Ctg"],
    সিলেট: ["Sylhet"],
    রাজশাহী: ["Rajshahi"],
    খুলনা: ["Khulna"],
    বরিশাল: ["Barishal", "Barisal"],
    রংপুর: ["Rangpur"],
    ময়মনসিংহ: ["Mymensingh", "Maymansingh"],
    কুমিল্লা: ["Cumilla", "Comilla"],
    গাজীপুর: ["Gazipur"],
    নারায়ণগঞ্জ: ["Narayanganj"],
    কক্সবাজার: ["Cox's Bazar", "Coxsbazar"],
    বগুড়া: ["Bogura", "Bogra"],
    যশোর: ["Jashore", "Jessore"],
    দিনাজপুর: ["Dinajpur"],
    নোয়াখালী: ["Noakhali"],
    ফরিদপুর: ["Faridpur"],
    টাঙ্গাইল: ["Tangail"],
    পাবনা: ["Pabna"],
    কুষ্টিয়া: ["Kushtia"],
    ফেনী: ["Feni"],
    ব্রাহ্মণবাড়িয়া: ["Brahmanbaria", "B. Baria"],
    চাঁদপুর: ["Chandpur"],
    সুনামগঞ্জ: ["Sunamganj"],
    হবিগঞ্জ: ["Habiganj"],
    মৌলভীবাজার: ["Moulvibazar", "Maulvibazar"],
    জামালপুর: ["Jamalpur"],
    নেত্রকোনা: ["Netrokona", "Netrakona"],
    কিশোরগঞ্জ: ["Kishoreganj", "Kishorganj"],
    শেরপুর: ["Sherpur"],
    পটুয়াখালী: ["Patuakhali"],
    ভোলা: ["Bhola"],
    বরগুনা: ["Barguna"],
    ঝালকাঠি: ["Jhalokathi", "Jhalakathi", "Jhalakati"],
    পিরোজপুর: ["Pirojpur"],
    সাতক্ষীরা: ["Satkhira"],
    বাগেরহাট: ["Bagerhat"],
    ঝিনাইদহ: ["Jhenaidah", "Jhenidah"],
    মাগুরা: ["Magura"],
    নড়াইল: ["Narail"],
    মেহেরপুর: ["Meherpur"],
    চুয়াডাঙ্গা: ["Chuadanga"],
    রাঙামাটি: ["Rangamati"],
    বান্দরবান: ["Bandarban"],
    খাগড়াছড়ি: ["Khagrachhari", "Khagrachari"],
    লক্ষ্মীপুর: ["Lakshmipur", "Laxmipur"],
    ঠাকুরগাঁও: ["Thakurgaon"],
    পঞ্চগড়: ["Panchagarh"],
    নীলফামারী: ["Nilphamari"],
    লালমনিরহাট: ["Lalmonirhat"],
    কুড়িগ্রাম: ["Kurigram"],
    গাইবান্ধা: ["Gaibandha"],
    জয়পুরহাট: ["Joypurhat", "Jaipurhat"],
    নওগাঁ: ["Naogaon"],
    চাঁপাইনবাবগঞ্জ: ["Chapai Nawabganj", "Chapainawabganj", "Nawabganj"],
    নাটোর: ["Natore"],
    সিরাজগঞ্জ: ["Sirajganj"],
    মানিকগঞ্জ: ["Manikganj"],
    মুন্সীগঞ্জ: ["Munshiganj"],
    নরসিংদী: ["Narsingdi", "Narshingdi"],
    গোপালগঞ্জ: ["Gopalganj"],
    মাদারীপুর: ["Madaripur"],
    শরীয়তপুর: ["Shariatpur"],
    রাজবাড়ী: ["Rajbari"],
    মক্কা: ["Makkah", "Mecca", "Makka"],
    মদিনা: ["Madinah", "Medina", "Madina"],
    রিয়াদ: ["Riyadh"],
    জেদ্দা: ["Jeddah", "Jiddah", "Jedda"],
    দুবাই: ["Dubai"],
    আবুধাবি: ["Abu Dhabi"],
    দোহা: ["Doha"],
    "কুয়েত সিটি": ["Kuwait City", "Kuwait"],
    মাস্কাট: ["Muscat"],
    কুয়ালালামপুর: ["Kuala Lumpur"],
    সিঙ্গাপুর: ["Singapore"],
    কলকাতা: ["Kolkata", "Calcutta"],
    লন্ডন: ["London"],
    রোম: ["Rome", "Roma"],
    "নিউ ইয়র্ক": ["New York", "NYC"],
    টরন্টো: ["Toronto"],
    সিডনি: ["Sydney"],
    টোকিও: ["Tokyo"],
  }).map(([label, latin]) => [label.normalize("NFC"), latin]),
);

/** The Latin spellings of a place's label (none for an unknown one). */
export const latinOf = (label: string): string[] => LATIN.get(label.normalize("NFC")) ?? [];

/**
 * For matching: one form of each Bengali letter (NFC writes ড়, ঢ় and য় as the letter and its nukta,
 * as the labels do, whichever way a keyboard types them), lower case, without spaces or punctuation.
 */
const fold = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s'’.,-]+/g, "");

/** The places whose Bengali label or a Latin spelling contains `query` (at most `max`). */
export function findPlaces(query: string, max = 24): PlaceOption[] {
  const q = fold(query);
  if (!q) return [];
  return PLACES.filter((p) => fold(p.label).includes(q) || latinOf(p.label).some((e) => fold(e).includes(q))).slice(0, max);
}

/** Abroad, shown before anything is typed. */
const ABROAD = ["মক্কা", "মদিনা", "রিয়াদ", "জেদ্দা", "দুবাই", "দোহা", "কুয়েত সিটি", "লন্ডন"].map((l) => l.normalize("NFC"));

const inBangladesh = (tz: string) => tz === "Asia/Dhaka" || tz === "Asia/Dacca";

/**
 * What a new place changes besides itself. The first place, or one in another time zone (another
 * country), brings its own calculation method and moon-sighting adjustment: in Bangladesh the months
 * usually begin a day after Umm al-Qura. Another district in the same zone keeps what the user chose.
 */
export function placeDefaults(
  current: Pick<Settings, "place" | "method" | "hijriAdjust">,
  tz: string,
  p?: Pick<PlaceOption, "method" | "group">,
): Pick<Settings, "method" | "hijriAdjust"> {
  if (current.place && current.place.tz === tz) return { method: current.method, hijriAdjust: current.hijriAdjust };
  const bd = inBangladesh(tz);
  return { method: p?.method ?? (bd || p?.group === "bd" ? "karachi" : current.method), hijriAdjust: bd ? -1 : 0 };
}

/** Why the location wasn't found: refused, or (no fix in time, location off) unavailable. */
export function locateError(code: number): string {
  // 1: GeolocationPositionError.PERMISSION_DENIED
  return code === 1
    ? "লোকেশনের অনুমতি পাওয়া যায়নি। নিচের তালিকা থেকে জেলা বেছে নিন।"
    : "অবস্থান পাওয়া যায়নি। ফোনের লোকেশন (GPS) চালু আছে কি না দেখে আবার চেষ্টা করুন, অথবা নিচের তালিকা থেকে জেলা বেছে নিন।";
}

function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/**
 * The place and how its prayer times are computed. `full` (the settings page, not the setup) adds the
 * time source (in Bangladesh) and the user's own minutes.
 */
export function PlacePicker({ settings, full = false }: { settings: Settings; full?: boolean }) {
  const [query, setQuery] = useState("");
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMethod, setShowMethod] = useState(false);

  const choose = (p: PlaceOption) => {
    updateSettings({ place: { lat: p.lat, lng: p.lng, label: p.label, tz: p.tz }, ...placeDefaults(settings, p.tz, p) });
    setQuery("");
  };

  const locate = () => {
    if (!("geolocation" in navigator)) return setError("এই ডিভাইসে লোকেশন পাওয়া যাচ্ছে না।");
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here = { lat: Number(pos.coords.latitude.toFixed(4)), lng: Number(pos.coords.longitude.toFixed(4)) };
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        // in Bangladesh, the district the phone is in; elsewhere the nearest listed city
        const district = districtAt(here.lat, here.lng, tz);
        const nearest = district
          ? PLACES.find((p) => p.label === district.label)
          : [...PLACES].sort((a, b) => distanceKm(here, a) - distanceKm(here, b))[0];
        const near = nearest && (district !== null || distanceKm(here, nearest) < 60) ? nearest : undefined;
        updateSettings({
          place: { ...here, tz, label: near ? `${near.label} (বর্তমান অবস্থান)` : "বর্তমান অবস্থান" },
          // the settings as they are now: others may have changed while the phone looked
          ...placeDefaults(getAppState().settings, tz, near),
        });
        setLocating(false);
      },
      (err) => {
        setError(locateError(err.code));
        setLocating(false);
      },
      { timeout: 10_000, maximumAge: 600_000 },
    );
  };

  const list = useMemo(() => (query.trim() ? findPlaces(query) : PLACES.filter((p) => p.group === "bd").slice(0, 10)), [query]);
  const abroad = useMemo(() => PLACES.filter((p) => ABROAD.includes(p.label.normalize("NFC"))), []);

  const preview = useMemo(() => {
    if (!settings.place) return null;
    const t = dayTimes(timeSettings(settings, settings.place), ymdIn(new Date(), settings.place.tz));
    return PRAYERS.map((p) => ({ p, time: bnTime(t[p], settings.place!.tz) }));
  }, [settings]);

  return (
    <div className="space-y-4">
      {settings.place && (
        <div className="leaf p-4 !shadow-none">
          <p className="flex items-center gap-2 font-semibold text-ink">
            <IconPin size={18} className="text-green" /> {settings.place.label}
          </p>
          {preview && (
            <dl className="mt-3 grid grid-cols-5 gap-1 text-center">
              {preview.map(({ p, time }) => (
                <div key={p}>
                  <dt className="text-[0.8rem] text-ink-3">{PRAYER_BN[p]}</dt>
                  <dd className="text-[0.88rem] font-semibold text-ink tabular-nums">{time}</dd>
                </div>
              ))}
            </dl>
          )}
          {settings.timeSource === "ifb" && districtOf(settings.place) && (
            <p className="mt-2 text-center text-[0.8rem] text-ink-3">সময়: {pointLine(settings)}</p>
          )}
        </div>
      )}

      <button type="button" onClick={locate} className="btn btn-quiet w-full" disabled={locating}>
        <IconPin size={18} /> {locating ? "লোকেশন খোঁজা হচ্ছে…" : "বর্তমান লোকেশন ব্যবহার করুন"}
      </button>
      {error && <p className="text-[0.85rem] text-madder">{error}</p>}

      <div>
        <label htmlFor="place-q" className="eyebrow mb-1.5 block">
          অথবা জেলা / শহর খুঁজুন
        </label>
        <input
          id="place-q"
          className="field"
          placeholder="যেমন: সিলেট, Rajshahi, দুবাই…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
        <PlaceChips places={list} current={settings.place?.label} choose={choose} />
        {query.trim() !== "" && list.length === 0 && (
          <p className="mt-2 text-[0.88rem] text-ink-3">পাওয়া যায়নি। উপরের “বর্তমান লোকেশন ব্যবহার করুন” চেপে দেখুন।</p>
        )}
        {!query.trim() && (
          <>
            <p className="eyebrow mt-4 mb-1">দেশের বাইরে</p>
            <PlaceChips places={abroad} current={settings.place?.label} choose={choose} />
          </>
        )}
      </div>

      {full && <TimeSource settings={settings} />}

      <div>
        <button type="button" className="btn-text btn !min-h-11 !px-0 text-[0.88rem]" onClick={() => setShowMethod((v) => !v)} aria-expanded={showMethod}>
          হিসাব পদ্ধতি: {methodOf(settings.method).label.split(" (")[0]} · আসর: {settings.madhab === "hanafi" ? "হানাফি" : "শাফেয়ি/অন্যান্য"}
        </button>
        {adjustLine(settings.adjust) && <p className="text-[0.82rem] text-ink-3">{adjustLine(settings.adjust)}</p>}
        {showMethod && (
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="eyebrow mb-1 block">পদ্ধতি</span>
              <select className="field" value={settings.method} onChange={(e) => updateSettings({ method: e.target.value })}>
                {Object.entries(METHODS).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="eyebrow mb-1 block">আসরের হিসাব</span>
              <select className="field" value={settings.madhab} onChange={(e) => updateSettings({ madhab: e.target.value as Settings["madhab"] })}>
                <option value="hanafi">হানাফি (দ্বিগুণ ছায়া)</option>
                <option value="shafi">শাফেয়ি, মালিকি, হাম্বলি (একগুণ ছায়া)</option>
              </select>
            </label>
          </div>
        )}
        {full && <Adjustments settings={settings} />}
      </div>
    </div>
  );
}

function PlaceChips({ places, current, choose }: { places: PlaceOption[]; current?: string; choose: (p: PlaceOption) => void }) {
  if (!places.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {places.map((p) => (
        <li key={p.label}>
          <button type="button" className={`chip ${TALL}`} aria-pressed={current === p.label} onClick={() => choose(p)}>
            {p.label}
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ───────────────────────────── delivery ───────────────────────────── */
const AppNotifications = dynamic(() => import("./app-notify-ui"), { ssr: false });

/** Where reminders arrive. In the app, `fullScreen={false}` leaves out the full-screen card (the setup gives it a step of its own). */
export function Channels({ app, fullScreen = true }: { app: AppState; fullScreen?: boolean }) {
  if (IS_APP) return <AppNotifications fullScreen={fullScreen} />;
  return <WebChannels app={app} />;
}

/** The server couldn't be reached, or is too busy to take a new profile now. */
const UNREACHABLE = "সার্ভারে পৌঁছানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।";

function WebChannels({ app }: { app: AppState }) {
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<"push" | "email" | "test" | null>(null);
  const [email, setEmail] = useState(app.email ?? "");
  const [emailMsg, setEmailMsg] = useState<string | null>(null);
  const [testMsg, setTestMsg] = useState<string | null>(null);

  const turnOnPush = async () => {
    setBusy("push");
    setPushMsg(null);
    if (!(await syncProfile(true))) {
      setPushMsg(UNREACHABLE);
      setBusy(null);
      return;
    }
    const r = await enablePush(app.id);
    if (r === "granted") update((s) => ({ ...s, push: true }));
    else setPushMsg(PUSH_MESSAGES[r]);
    setBusy(null);
  };
  const turnOffPush = async () => {
    setBusy("push");
    await disablePush();
    update((s) => ({ ...s, push: false }));
    setBusy(null);
  };

  const sendVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("email");
    setEmailMsg(null);
    if (!(await syncProfile(true))) {
      setEmailMsg(UNREACHABLE);
      setBusy(null);
      return;
    }
    const res = await fetch("/api/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: app.id, email }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { status?: string; error?: string } | null;
    if (res?.ok && data?.status) {
      update((s) => ({ ...s, email, emailStatus: data.status === "verified" ? "verified" : "pending" }));
      setEmailMsg(data.status === "verified" ? "এই ইমেইল আগেই যাচাই করা হয়েছে।" : "যাচাই লিংক পাঠানো হয়েছে। ইনবক্স (বা স্প্যাম) দেখুন।");
    } else setEmailMsg(data?.error ?? "পাঠানো যায়নি, আবার চেষ্টা করুন।");
    setBusy(null);
  };

  const stopEmail = async () => {
    setBusy("email");
    await fetch("/api/email", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: app.id }) }).catch(() => null);
    update((s) => ({ ...s, emailStatus: "none" }));
    setBusy(null);
  };

  const sendTest = async () => {
    setBusy("test");
    setTestMsg(null);
    if (!(await syncProfile(true))) {
      setTestMsg(UNREACHABLE);
      setBusy(null);
      return;
    }
    const res = await fetch("/api/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: app.id }) }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { push?: number; email?: boolean; error?: string } | null;
    setTestMsg(
      res?.ok
        ? `পাঠানো হয়েছে। নোটিফিকেশন: ${bn(data?.push ?? 0)}টি ডিভাইসে${data?.email ? ", ইমেইল: ১টি" : ""}।`
        : data?.error ?? "পাঠানো যায়নি।",
    );
    setBusy(null);
  };

  const iosNeedsInstall = typeof window !== "undefined" && isIos() && !isStandalone();

  return (
    <div className="space-y-4">
      <div className="leaf p-4 !shadow-none">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-green-wash text-green">
            <IconBell size={19} />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-ink">এই ডিভাইসে নোটিফিকেশন</p>
            <p className="text-[0.86rem] text-ink-3">
              {app.push ? "চালু আছে। নির্ধারিত সময়ে এই ফোন/কম্পিউটারে আসবে।" : "নামাজের ওয়াক্তে ও বেছে নেওয়া সময়ে লক স্ক্রিনে আসবে।"}
            </p>
            {iosNeedsInstall && !app.push && <p className="mt-2 text-[0.84rem] text-madder">{PUSH_MESSAGES["ios-install"]}</p>}
            {pushMsg && <p className="mt-2 text-[0.84rem] text-madder">{pushMsg}</p>}
          </div>
        </div>
        <div className="mt-3 flex justify-end">
          {app.push ? (
            <button type="button" className="btn btn-quiet !min-h-10" onClick={turnOffPush} disabled={busy === "push"}>
              বন্ধ করুন
            </button>
          ) : (
            <button type="button" className="btn btn-primary !min-h-10" onClick={turnOnPush} disabled={busy === "push"}>
              {busy === "push" ? "চালু হচ্ছে…" : "চালু করুন"}
            </button>
          )}
        </div>
      </div>

      <div className="leaf p-4 !shadow-none">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-green-wash text-green">
            <IconMail size={19} />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-ink">ইমেইল</p>
            <p className="text-[0.86rem] text-ink-3">
              {app.emailStatus === "verified"
                ? `${app.email} — যাচাই করা, চালু আছে।`
                : app.emailStatus === "pending"
                  ? `${app.email} — যাচাই লিংকে ক্লিক করার অপেক্ষায়।`
                  : "প্রতিটি রিমাইন্ডার পূর্ণ আয়াত/হাদিসসহ ইমেইলেও আসবে।"}
            </p>
          </div>
        </div>
        {app.emailStatus === "verified" ? (
          <div className="mt-3 flex justify-end">
            <button type="button" className="btn btn-quiet !min-h-10" onClick={stopEmail} disabled={busy === "email"}>
              ইমেইল বন্ধ করুন
            </button>
          </div>
        ) : (
          <form onSubmit={sendVerification} className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="email"
              required
              className="field flex-1"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              inputMode="email"
            />
            <button type="submit" className="btn btn-primary" disabled={busy === "email"}>
              {busy === "email" ? "পাঠানো হচ্ছে…" : app.emailStatus === "pending" ? "আবার পাঠান" : "যাচাই লিংক পাঠান"}
            </button>
          </form>
        )}
        {emailMsg && <p className="mt-2 text-[0.84rem] text-ink-2">{emailMsg}</p>}
      </div>

      {(app.push || app.emailStatus === "verified") && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-quiet !min-h-10" onClick={sendTest} disabled={busy === "test"}>
            {busy === "test" ? "পাঠানো হচ্ছে…" : "একটি পরীক্ষামূলক রিমাইন্ডার পাঠান"}
          </button>
          {testMsg && <span className="text-[0.85rem] text-ink-2">{testMsg}</span>}
        </div>
      )}
    </div>
  );
}
