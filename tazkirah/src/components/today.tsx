"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LibraryPassage } from "@/content/library-types";
import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
import { SURAH_NAMES_BN, AYAH_COUNTS } from "@/content/surah-names";
import { pausedOn, setPause, toggleDone, toggleTrack, useAppState, type AppState } from "@/lib/store";
import { dayTimes, prayerDayOf, timeSettings, type DayTimes } from "@/lib/prayer";
import { addDays, parseYmd, weekday, ymdIn, ymdKey, type YMD } from "@/lib/time";
import { gregorianLabel, hijriLabel, hijriOf } from "@/lib/hijri";
import { banglaDate, banglaLabel, showsBanglaDate } from "@/lib/bangla-date";
import { BN_WEEKDAYS, BN_WEEKDAYS_SHORT, bn, bnClock, bnTime } from "@/lib/bn";
import { PRAYERS, PRAYER_BN, type Settings, type Translation } from "@/lib/settings";
import { FOLLOW_UP_MIN, doneKey, fastSehriAhead, isDone, occurrencesOn } from "@/lib/schedule";
import { passageBn, reminderTitle, reminderUrl } from "@/lib/message";
import { localDayIndex } from "@/lib/daily";
import { deliveryState } from "@/lib/delivery";
import { activePause, dayMonthBn, pauseLine } from "@/lib/pause";
import { durationBn, fromSlim, nextReminders, prayerHeadline, sunMoments, todaysReminders, type DayReminder, type Headline, type Lib, type SlimPassage } from "@/lib/home";
import { hadithHref, quranHref } from "@/lib/hrefs";
import { Quote } from "./passage";
import { IS_APP } from "@/lib/target";
import { Divider, Star } from "./ornament";
import { IconBell, IconCheck, IconChevron, IconClose, IconPin } from "./icons";
import { EnglishToggleText } from "./client-bits";
import { excerptQuote } from "./reminder-view";
import { RamadanCard } from "./ramadan";
import { QadaHome } from "./qada";
import { qadaHeadsUp } from "@/lib/qada-auto";
import { ReadLink } from "./quran-reader";
import { isAyah } from "./quran-index";
import { DUA_HREF, HomeDuaRows } from "./dua-links";
// the khatm plan's line
import { KhatmHomeLine } from "./khatm";

// the voice mic (the Android app's only): its bridge to the phone never loads on the website's home
const HomeVoiceButton = dynamic(() => import("./voice/voice-button").then((m) => m.HomeVoiceButton), { ssr: false });

type Daily = { deedTitle: string; passage: LibraryPassage; citation: string; href: string } | null;
type Epigraph = { ar: string; bn: string; citation: string; href: string };

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const timesOf = (s: Settings, ymd: YMD) => dayTimes(timeSettings(s, s.place!), ymd);

function useNow(step = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), step);
    // back from the background: the clock moved on meanwhile
    const back = () => document.visibilityState === "visible" && setNow(new Date());
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, [step]);
  return now;
}

// one rule with the setup's last step (lib/delivery.ts); kept importable from here too
export { deliveryState };
// the day's reminders (lib/home.ts); kept importable from here too
export { todaysReminders };

// the prayer-day (lib/prayer.ts): until today's Fajr, the prayers are still last night's; kept importable from here too
export { prayerDayOf };

/** The home's quote of a passage: an ayah's whole meaning in the chosen translation (under its whole Arabic); a hadith's marked excerpt. */
export function dailyQuote(p: LibraryPassage, translation: Translation): string {
  return p.kind === "quran" ? passageBn(p, translation) : excerptQuote(p);
}

/** "Fajr and Isha" with the locative ending: "ফজর ও এশায়". */
const PRAYER_IN: Record<PrayerName, string> = { fajr: "ফজরে", dhuhr: "যোহরে", asr: "আসরে", maghrib: "মাগরিবে", isha: "এশায়" };

/** The prayer card's line on the second reminder, for the prayers that get one that day; "" when none do. */
export function followUpLine(prayers: PrayerName[]): string {
  const list = PRAYERS.filter((p) => prayers.includes(p));
  if (!list.length) return "";
  const last = PRAYER_IN[list[list.length - 1]];
  const which = list.length === PRAYERS.length ? "" : `${list.length > 1 ? `${list.slice(0, -1).map((p) => PRAYER_BN[p]).join(", ")} ও ` : ""}${last} `;
  // Isha's second reminder comes before half the night, not before its time ends
  const before = !list.includes("isha")
    ? "ওয়াক্ত শেষ হওয়ার"
    : list.length === 1
      ? "রাতের অর্ধেক হওয়ার"
      : "ওয়াক্ত শেষ হওয়ার (এশায় রাতের অর্ধেক হওয়ার)";
  return `${which}টিক না থাকলে ${before} ${bn(FOLLOW_UP_MIN)} মিনিট আগে আবার মনে করানো হবে।`;
}

export function Today({ daily, epigraph, library = null }: { daily: Daily; epigraph: Epigraph | null; library?: Lib | null }) {
  const app = useAppState();
  if (!app) return <div className="mx-auto max-w-2xl px-4 py-10" aria-busy />;
  if (!app.onboarded) return <Welcome daily={daily} epigraph={epigraph} />;
  return <Dashboard app={app} daily={daily} library={library} />;
}

/**
 * Web home: the server can't know the reader's zone, so it sends the passages for the days around Dhaka's;
 * this shows the reader's own day's. `refs`: the reminder library's refs, so each reminder on the list opens
 * the passage it brings (lib/home.ts slimLibrary).
 */
export function WebHome({ dailies, epigraph, refs }: { dailies: (NonNullable<Daily> & { day: number })[]; epigraph: Epigraph | null; refs?: Record<string, SlimPassage[]> }) {
  const app = useAppState();
  const now = useNow();
  const day = localDayIndex(now, app?.settings.place?.tz ?? deviceZone());
  const daily = dailies.find((d) => d.day === day) ?? dailies[Math.floor(dailies.length / 2)] ?? null;
  const library = useMemo(() => (refs ? fromSlim(refs) : null), [refs]);
  return <Today daily={daily} epigraph={epigraph} library={library} />;
}

/* ───────────────────────────── first visit ───────────────────────────── */
function Welcome({ daily, epigraph }: { daily: Daily; epigraph: Epigraph | null }) {
  return (
    <div className="rise mx-auto max-w-2xl gutter sm:px-6">
      <section className="pt-10 pb-8 sm:pt-16">
        {epigraph && (
          <figure className="mb-10 border-y border-rule py-6 text-center">
            <p className="ar-quran !text-center !text-[1.9rem]" lang="ar">
              {epigraph.ar}
            </p>
            <blockquote className="bn-text mt-1 text-ink-2">“{epigraph.bn}”</blockquote>
            <figcaption className="eyebrow mt-2">
              <Link href={epigraph.href} className="inline-flex min-h-12 items-center hover:text-ink">
                {epigraph.citation}
              </Link>
            </figcaption>
          </figure>
        )}
        <h1 className="display text-[2.05rem] leading-[1.3] text-ink sm:text-[2.6rem]">
          যে আমলগুলো বাদ পড়ে যায়, ঠিক সময়ে মনে করিয়ে দেবে কুরআন ও হাদিস।
        </h1>
        <p className="mt-5 max-w-xl text-[1.05rem] leading-8 text-ink-2">
          কোন কোন বিষয়ে মনে করাতে হবে, আপনি বেছে নিন। নামাজের ওয়াক্তে বা আপনার বেছে নেওয়া সময়ে ফোনে নোটিফিকেশন বা
          ইমেইলে আসবে কুরআনের আয়াত ও হাদিস, হুবহু ও রেফারেন্সসহ। আমরা নিজেদের কোনো কথা বা ব্যাখ্যা যোগ করি না।
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/start" className="btn btn-primary px-7">
            শুরু করুন
          </Link>
          <Link href="/quran" className="btn btn-quiet">
            কুরআন পড়ুন
          </Link>
          <Link href={DUA_HREF} className="btn btn-quiet">
            দোয়া ও যিকির
          </Link>
        </div>
      </section>

      <section className="grid gap-px overflow-hidden rounded-2xl border border-rule bg-rule sm:grid-cols-3">
        {[
          ["শুধু কুরআন ও হাদিস", "সম্পূর্ণ কুরআন ও ১৭টি হাদিস গ্রন্থ। এর বাইরে কোনো উৎস বা মতামত নয়।"],
          ["প্রতিটি উদ্ধৃতি রেফারেন্সসহ", "সূরা-আয়াত বা গ্রন্থ-নম্বর দেওয়া থাকে; এক চাপে মূল পাঠ খুলে যায়।"],
          ["রিমাইন্ডারে শুধু সহীহ ও হাসান", "বুখারী-মুসলিমের হাদিস, আর অন্য গ্রন্থের যে হাদিসকে উৎসে দেওয়া মুহাদ্দিসদের বেশির ভাগ সহীহ বা হাসান বলেছেন, শুধু সেগুলোই রিমাইন্ডারে আসে।"],
        ].map(([t, d]) => (
          <div key={t} className="bg-leaf p-5">
            <Star size={22} className="text-gold" />
            <h2 className="mt-3 font-semibold text-ink">{t}</h2>
            <p className="mt-1 text-[0.95rem] leading-7 text-ink-2">{d}</p>
          </div>
        ))}
      </section>

      {daily && <DailyPassage daily={daily} translation="zakaria" divider />}
    </div>
  );
}

/* ───────────────────────────── returning user ───────────────────────────── */
function Dashboard({ app, daily, library }: { app: AppState; daily: Daily; library: Lib | null }) {
  const now = useNow();
  const minute = Math.floor(now.getTime() / 60_000);
  const s = app.settings;
  const place = s.place;
  const tz = place?.tz ?? deviceZone();
  const today = ymdIn(now, tz);
  const todayKey = ymdKey(today);
  const hijri = hijriOf(now, tz, s.hijriAdjust);
  // the Bangla date too, for a place in Bangladesh
  const bangla = showsBanglaDate(place?.tz) ? banglaDate(today) : null;

  // the prayer card shows the prayer-day: before today's Fajr, last night's prayers can still be ticked
  const prayerDay = prayerDayOf(s, now);
  const dayKey = ymdKey(prayerDay);
  const late = dayKey !== todayKey;
  const times = useMemo(
    () => (place ? timesOf(s, prayerDay) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [place, s.method, s.madhab, s.hijriAdjust, s.adjust, s.timeSource, dayKey],
  );
  const nextFajr = useMemo(
    () => (place ? timesOf(s, addDays(prayerDay, 1)).fajr : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [place, s.method, s.madhab, s.hijriAdjust, s.adjust, s.timeSource, dayKey],
  );
  // the sun's moments are the calendar day's (before Fajr, the ones still to come), from its own times: never a
  // sunset before the iftar or Maghrib shown (lib/home.ts sunMoments)
  const sun = useMemo(
    () => (place ? sunMoments(timeSettings(s, place), today) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [place, s.method, s.madhab, s.hijriAdjust, s.adjust, s.timeSource, todayKey],
  );
  // the pause going on (its last day not yet past): the card then names no prayer due now (lib/home.ts prayerHeadline)
  const pause = activePause(s.pause, todayKey);

  const doneToday = PRAYERS.filter((p) => (app.tracks[dayKey] ?? []).includes(p));
  const head = times && nextFajr ? prayerHeadline(times, nextFajr, doneToday, now, Boolean(pause)) : null;
  // the prayers whose second reminder comes that day (none with follow-ups off; far north, a night can drop one)
  const followUps = useMemo(
    () => occurrencesOn(s, prayerDay).flatMap((o) => (o.kind === "followup" && o.prayer ? [o.prayer] : [])),
    [s, dayKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // the line on ticks and the second reminder: only until the first tick ever
  const everTicked = Object.values(app.tracks ?? {}).some((l) => Array.isArray(l) && l.length > 0);

  const todays = useMemo(
    () => todaysReminders(s, app.tracks, today, library),
    [s, app.tracks, todayKey, library], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const next = useMemo(
    () => nextReminders(s, app.tracks, today, now, library, undefined, todays),
    [s, app.tracks, todayKey, library, todays, minute], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // a voluntary fast of the user's ahead (the evening before it, or its night): when its sehri ends, which
  // the Fajr shown below may not be (the district method's Fajr is the district's latest, the user's minutes)
  const fastAhead = useMemo(() => fastSehriAhead(s, now), [s, minute]); // eslint-disable-line react-hooks/exhaustive-deps

  const delivery = deliveryState(app, IS_APP, typeof Notification === "undefined" ? undefined : Notification.permission);
  // where the reader stopped in the Quran
  const last = isAyah(app.lastRead, AYAH_COUNTS) ? app.lastRead : null;

  return (
    <>
      <div className="rise mx-auto max-w-2xl space-y-[min(2rem,32px)] gutter pt-[min(1.5rem,24px)] sm:px-6 sm:pt-10">
        <header>
          <p className="eyebrow">
            {hijriLabel(hijri)}
            {bangla && ` · ${banglaLabel(bangla)}`}
          </p>
          <h1 className="display mt-1 text-[max(min(1.7rem,7vw),0.95rem)] text-ink">
            {BN_WEEKDAYS[weekday(today)]}, {gregorianLabel(now, tz)}
          </h1>
          {place ? (
            <p className="mt-1 flex items-center gap-1.5 text-[0.95rem] text-ink-2">
              <IconPin size={16} /> {place.label}
            </p>
          ) : null}
        </header>

        {pause && (
          <p className="flex flex-wrap items-center gap-x-2 rounded-xl bg-paper-sunk px-4 py-1 text-[0.95rem] text-ink-2">
            <span>{pauseLine(pause)}</span>
            <span aria-hidden>·</span>
            <button
              type="button"
              className="inline-flex min-h-12 items-center font-medium text-green-2 underline underline-offset-2"
              onClick={() => setPause(null, todayKey, dayKey)}
            >
              এখনই চালু করুন
            </button>
          </p>
        )}

        {delivery !== "on" && (
          <Link href="/amal#channels" className="flex min-h-12 items-center gap-3 rounded-xl bg-madder-wash px-4 py-3 text-[0.95rem] text-madder">
            <IconBell size={20} />
            <span className="flex-1">
              {delivery === "pending-email"
                ? "ইমেইল যাচাই বাকি। লিংকে ক্লিক না করা পর্যন্ত রিমাইন্ডার পৌঁছাবে না।"
                : IS_APP
                  ? "নোটিফিকেশন চালু নেই, তাই রিমাইন্ডার আসবে না।"
                  : "নোটিফিকেশন বা ইমেইল চালু নেই, তাই রিমাইন্ডার পৌঁছাবে না।"}
            </span>
            <IconChevron size={18} />
          </Link>
        )}

        {place && <RamadanCard settings={s} now={now} />}

        {!place || !times ? (
          <Link href="/amal#location" className="leaf flex items-center justify-between gap-4 gutter-5 py-5">
            <span>
              <span className="block font-semibold">নামাজের সময়ের জন্য এলাকা দিন</span>
              <span className="text-[0.95rem] text-ink-2">এলাকা ছাড়া ওয়াক্তভিত্তিক রিমাইন্ডার পাঠানো যায় না।</span>
            </span>
            <IconChevron />
          </Link>
        ) : (
          // a container: with a large font the five prayers stand one under another (without container queries,
          // in an older WebView, they stay side by side)
          <section className="leaf @container overflow-hidden" aria-labelledby="prayer-head">
            {head && <PrayerHead head={head} tz={tz} now={now} paused={Boolean(pause)} onPrayed={(p) => void toggleTrack(dayKey, p)} />}
            {fastAhead && (
              <p className="border-t border-rule gutter-5 py-2 text-[0.95rem] text-ink-2">
                {ymdKey(fastAhead.ymd) === todayKey ? "" : "আগামীকাল "}
                {reminderTitle({ deedId: "fasting-sunnah", kind: "main", occasion: fastAhead.occasion, hijri: fastAhead.hijri })}: সাহরি শেষ{" "}
                <span className="font-semibold text-ink tabular-nums">{bnTime(fastAhead.sehri, tz)}</span>
              </p>
            )}
            {late && (
              <p className="border-t border-rule gutter-5 py-2 text-[0.95rem] text-ink-2">
                ফজরের আগ পর্যন্ত গতকালের ওয়াক্তে টিক দেওয়া যাবে।
                {/* the automatic qada count (lib/qada-auto.ts), only while some of them would be added */}
                {qadaHeadsUp(app, dayKey, now) ? " টিক না দিলে ফজরের পর এগুলো কাযার হিসাবে যোগ হবে।" : ""}
              </p>
            )}
            <ul className="grid grid-cols-5 border-t border-rule @max-2xs:grid-cols-1">
              {PRAYERS.map((p) => {
                const started = times[p] <= now;
                const done = doneToday.includes(p);
                const isHead = head?.prayer === p && (head.kind === "now" || head.at.getTime() === times[p].getTime());
                // a tick made before its time (by an older version) can still be taken back
                const open = started || done;
                return (
                  <li key={p} className="border-r border-rule last:border-r-0 @max-2xs:border-r-0 @max-2xs:border-b @max-2xs:last:border-b-0">
                    <button
                      type="button"
                      disabled={!open}
                      onClick={() => void toggleTrack(dayKey, p)}
                      aria-pressed={done}
                      aria-label={`${late ? "গতকালের " : ""}${PRAYER_BN[p]} ${bnTime(times[p], tz)}, ${done ? "আদায় হয়েছে" : started ? "আদায় করেছি হিসেবে চিহ্নিত করুন" : "এখনো সময় হয়নি"}`}
                      className={`flex min-h-12 w-full flex-col items-center justify-center gap-1 py-2.5 transition @max-2xs:flex-row @max-2xs:justify-between @max-2xs:gap-3 @max-2xs:gutter @max-2xs:py-2 ${isHead ? "bg-green-wash/60" : ""} ${open ? "hover:bg-paper-sunk" : "cursor-default"}`}
                    >
                      <span className="flex min-w-0 flex-col items-center gap-1 @max-2xs:flex-row @max-2xs:flex-wrap @max-2xs:items-baseline @max-2xs:gap-x-3 @max-2xs:gap-y-0">
                        <span className={`text-[0.95rem] font-semibold ${isHead ? "text-green" : "text-ink"}`}>{PRAYER_BN[p]}</span>
                        <span className="text-[0.95rem] text-ink-2 tabular-nums">{bnTime(times[p], tz)}</span>
                      </span>
                      <span
                        className={`grid size-7 shrink-0 place-items-center rounded-full border transition ${
                          done ? "border-green bg-green text-on-green" : started ? "border-ink-3 text-transparent" : "border-dashed border-rule-strong text-transparent"
                        }`}
                      >
                        <IconCheck size={15} strokeWidth={2.4} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* today's passage right under the card, on the first screen */}
        {daily && <DailyPassage daily={daily} translation={s.translation} />}

        {last && (
          <ReadLink
            surah={last.surah}
            href={quranHref(last.surah, last.ayah)}
            className="leaf flex min-h-14 items-center justify-between gap-4 gutter-5 py-3 !shadow-none transition hover:!border-rule-strong"
          >
            <span className="font-medium text-ink">
              কুরআন: সূরা {SURAH_NAMES_BN[last.surah - 1]} {bn(last.ayah)} থেকে পড়ুন
            </span>
            <IconChevron size={18} className="shrink-0 text-ink-3" />
          </ReadLink>
        )}

        {/* the khatm plan, only while one goes on: "খতম: ১২/৩০ পারা · আজ ১৩তম পারা" (khatm.tsx) */}
        <KhatmHomeLine app={app} today={todayKey} />

        {/* দোয়া ও যিকির, and the morning and evening amal at those times by the clock (dua-links.tsx) */}
        <HomeDuaRows now={now} tz={tz} />

        {sun && <SunMoments sun={sun} tz={tz} />}

        <NextReminders app={app} next={next} todays={todays} now={now} tz={tz} paused={Boolean(pause)} />

        <QadaHome app={app} today={todayKey} day={dayKey} />

        <WeekStrip app={app} today={today} prayerDay={dayKey} times={times} now={now} />

        {/* until the first tick ever, and only with the second reminders on */}
        {!everTicked && followUps.length > 0 && (
          <p className="sunk gutter-5 py-2.5 text-[0.95rem] text-ink-2">আদায় করা ওয়াক্তে টিক দিন। {followUpLine(followUps)}</p>
        )}
      </div>
      {/* "বলুন" over the tab bar, with room under the last card (voice-button.tsx); outside the entrance animation,
          whose transform would hold a fixed button to the page while it runs */}
      {IS_APP && <HomeVoiceButton />}
    </>
  );
}

/**
 * The three moments named in Muslim 831 (lib/home.ts sunMoments), without any minutes around them, and the
 * hadith itself.
 */
function SunMoments({ sun, tz }: { sun: { sunrise: Date; noon: Date; sunset: Date }; tz: string }) {
  return (
    <section aria-label="সূর্যের সময়" className="sunk gutter-5 pt-2.5 text-[0.95rem] text-ink-2">
      <p className="flex flex-wrap gap-x-4 gap-y-0.5">
        <span>
          সূর্যোদয় <span className="font-semibold text-ink tabular-nums">{bnTime(sun.sunrise, tz)}</span>
        </span>
        <span>
          ঠিক দুপুর <span className="font-semibold text-ink tabular-nums">{bnTime(sun.noon, tz)}</span>
        </span>
        <span>
          সূর্যাস্ত <span className="font-semibold text-ink tabular-nums">{bnTime(sun.sunset, tz)}</span>
        </span>
      </p>
      <Link href={hadithHref("muslim", "831")} className="inline-flex min-h-12 items-center gap-1 font-medium text-green-2">
        নিষিদ্ধ সময় (মুসলিম ৮৩১) <IconChevron size={16} />
      </Link>
    </section>
  );
}

/**
 * The card's headline: the prayer due now with what is left of its time, and "<prayer> আদায় করেছি" beside it
 * (under it where the two don't fit side by side); or, once it is ticked or between sunrise and Dhuhr, the next
 * prayer and when it begins. Isha's end is never named (lib/home.ts prayerHeadline): only the middle of the
 * night, as "মধ্যরাত", while it is ahead. `paused`: the prayers' reminders are paused, so only the next prayer
 * and its time, with no count of the wait either.
 */
function PrayerHead({ head, tz, now, paused, onPrayed }: { head: Headline; tz: string; now: Date; paused: boolean; onPrayed: (p: PrayerName) => void }) {
  if (head.kind === "next") {
    return (
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 gutter-5 pt-4 pb-4">
        <h2 id="prayer-head" className="flex flex-col">
          <span className="eyebrow">পরবর্তী</span>
          <span className="display mt-1 text-[min(2.3rem,12vw)] leading-none text-green">{PRAYER_BN[head.prayer]}</span>
        </h2>
        <p className="flex flex-col items-end">
          <span className="display text-[min(1.5rem,8vw)] leading-none text-ink tabular-nums">{bnTime(head.at, tz)}</span>
          {!paused && <span className="mt-1.5 text-[0.95rem] text-ink-2">{durationBn(head.at.getTime() - now.getTime(), "up")} পর</span>}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-3 gutter-5 pt-4 pb-4">
      <h2 id="prayer-head" className="min-w-0 grow basis-[7.5rem]">
        <span className="eyebrow block">এখন</span>
        <span className="display mt-1 block text-[min(2.3rem,12vw)] leading-none text-green">{PRAYER_BN[head.prayer]}</span>
        {head.ends ? (
          <span className="mt-2 block text-[0.95rem] text-ink-2">
            শেষ হতে <span className="font-semibold whitespace-nowrap text-ink">{durationBn(head.ends.getTime() - now.getTime(), "down")}</span>
          </span>
        ) : head.midnight ? (
          <span className="mt-2 block text-[0.95rem] text-ink-2">
            মধ্যরাত <span className="font-semibold text-ink tabular-nums">{bnTime(head.midnight, tz)}</span>
          </span>
        ) : null}
      </h2>
      <button type="button" className="btn btn-primary max-w-full text-center" onClick={() => onPrayed(head.prayer)}>
        {PRAYER_BN[head.prayer]} আদায় করেছি
      </button>
    </div>
  );
}

/** A sheet from the bottom of the screen; a tap on the dimmed page around it, Esc or Android's back closes it. */
function useSheet() {
  const ref = useRef<HTMLDialogElement>(null);
  return {
    ref,
    open: () => {
      const d = ref.current;
      if (d && !d.open) d.showModal();
    },
    close: () => ref.current?.close(),
  };
}

function Sheet({ sheet, labelledBy, onClose, children }: { sheet: ReturnType<typeof useSheet>; labelledBy: string; onClose?: () => void; children: React.ReactNode }) {
  return (
    <dialog
      ref={sheet.ref}
      aria-labelledby={labelledBy}
      onClick={(e) => {
        if (e.target === e.currentTarget) sheet.close(); // the dimmed page around the sheet
      }}
      onClose={onClose}
      className="mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl border border-b-0 border-rule bg-leaf p-0 text-ink shadow-xl backdrop:bg-[rgb(0_0_0/0.25)]"
    >
      {children}
    </dialog>
  );
}

function SheetHead({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 id={id} className="text-[1.05rem] font-semibold">
        {title}
      </h2>
      <button
        type="button"
        onClick={onClose}
        className="-mr-2 inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full px-3 text-[0.95rem] font-medium text-ink-2 transition hover:bg-paper-sunk hover:text-ink"
      >
        <IconClose size={18} /> বন্ধ
      </button>
    </div>
  );
}

/**
 * The next reminders still to come, each opening the passage it brings, with "আজ করেছি" on a deed done at one
 * sitting; "আজকের সব" opens the whole day's list, where the ones gone by reopen what they brought.
 */
function NextReminders({ app, next, todays, now, tz, paused }: { app: AppState; next: (DayReminder & { tomorrow: boolean })[]; todays: DayReminder[]; now: Date; tz: string; paused: boolean }) {
  const sheet = useSheet();
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="next-reminders">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="next-reminders" className="display text-[1.3rem]">
          পরের রিমাইন্ডার
        </h2>
        <Link href="/amal#deeds" className="inline-flex min-h-12 items-center text-[0.95rem] font-medium text-green-2">
          আমল ও সময় বদলান
        </Link>
      </div>
      {next.length === 0 ? (
        <p className="sunk px-4 py-5 text-[0.95rem] text-ink-2">
          সামনে কোনো রিমাইন্ডার নেই।
          {!paused && (
            <>
              {" "}
              <Link href="/amal" className="link">
                আমল বেছে নিন
              </Link>
            </>
          )}
        </p>
      ) : (
        <ul className="leaf @container divide-y divide-rule overflow-hidden !shadow-none">
          {next.map((r) => (
            <ReminderRow key={r.o.slot} r={r} app={app} now={now} tz={tz} tomorrow={r.tomorrow} />
          ))}
        </ul>
      )}
      {todays.length > 0 && (
        <button
          type="button"
          aria-haspopup="dialog"
          className="btn btn-text mt-1 !px-1"
          onClick={() => {
            setOpen(true);
            sheet.open();
          }}
        >
          আজকের সব <IconChevron size={16} />
        </button>
      )}
      <Sheet sheet={sheet} labelledBy="day-list-h" onClose={() => setOpen(false)}>
        {open && (
          <div className="gutter-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <SheetHead id="day-list-h" title="আজকের সব রিমাইন্ডার" onClose={sheet.close} />
            <ul className="@container mt-1 divide-y divide-rule">
              {todays.map((r) => (
                <ReminderRow key={r.o.slot} r={r} app={app} now={now} tz={tz} flush />
              ))}
            </ul>
          </div>
        )}
      </Sheet>
    </section>
  );
}

/**
 * One reminder: its time, title and deed, opening the passage it brings (or brought: a reminder gone by
 * reopens what arrived), and "আজ করেছি" for a deed done at one sitting, today's only: its reminders still to
 * come that day are then not sent. A follow-up comes only for a prayer left unticked; it says no more. In a
 * narrow list (a large font) the time stands over the title. `flush`: in the sheet, which has its own margins.
 */
function ReminderRow({ r, app, now, tz, tomorrow = false, flush = false }: { r: DayReminder; app: AppState; now: Date; tz: string; tomorrow?: boolean; flush?: boolean }) {
  const { o, passage } = r;
  const key = o.kind === "main" && !tomorrow ? doneKey(o) : null;
  const marked = key !== null && isDone(app.done, o.day, o);
  const quiet = o.at <= now || marked;
  const title = reminderTitle(o);
  const deed = DEED_BY_ID[o.deedId];
  const sub = o.kind === "main" && deed && deed.title !== title ? deed.title : null;
  const side = flush ? "" : "gutter";
  const body = (
    <>
      <span className="flex min-w-0 flex-1 items-baseline gap-3 @max-2xs:flex-col @max-2xs:gap-0.5">
        <span className={`w-[5.5rem] shrink-0 text-[0.95rem] tabular-nums @max-2xs:w-auto ${quiet ? "text-ink-3" : "text-ink-2"}`}>
          {tomorrow && "আগামীকাল "}
          {bnClock(o.at, tz)}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block font-medium ${quiet ? "text-ink-2" : "text-ink"}`}>{title}</span>
          {sub && <span className="block text-[0.95rem] text-ink-3">{sub}</span>}
        </span>
      </span>
      {passage && <IconChevron size={18} className="shrink-0 text-ink-3" />}
    </>
  );
  return (
    <li>
      {passage ? (
        // opens what the reminder brought (or will bring), even after its notification is gone
        <Link href={reminderUrl(o, passage.ref)} className={`flex min-h-14 items-center gap-3 py-2.5 transition hover:bg-paper-sunk/60 ${side}`}>
          {body}
        </Link>
      ) : (
        <div className={`flex min-h-14 items-center gap-3 py-2.5 ${side}`}>{body}</div>
      )}
      {key !== null && (
        // under the title (under the time too, in a narrow list)
        <div className={`pb-3 ${flush ? "pl-[6.25rem] @max-2xs:pl-0" : "pr-4 pl-[calc(min(1rem,4vw)+6.25rem)] @max-2xs:gutter"}`}>
          <button
            type="button"
            aria-pressed={marked}
            aria-label={`${title}: আজ করেছি`}
            onClick={() => void toggleDone(o.day, key)}
            className={`inline-flex min-h-12 items-center gap-1 rounded-full border px-4 text-[0.95rem] font-medium transition ${
              marked ? "border-green bg-green text-on-green" : "border-rule-strong text-ink-2 hover:border-ink-3 hover:text-ink"
            }`}
          >
            {marked && <IconCheck size={15} strokeWidth={2.4} />}
            আজ করেছি
          </button>
        </div>
      )}
    </li>
  );
}

/**
 * The week's count: the prayers ticked, of those that count. A day reminders were paused counts only its
 * ticks, so a prayer not ticked then is never one missed.
 */
export function weekCount(days: string[], doneOn: (day: string) => PrayerName[], paused: (day: string) => boolean): { done: number; of: number } {
  let done = 0;
  let of = 0;
  for (const d of days) {
    const n = doneOn(d).length;
    done += n;
    of += paused(d) ? n : PRAYERS.length;
  }
  return { done, of };
}

/** A day's line for screen readers: its ticks, or on a paused day the pause and what was ticked. */
export function weekDayLabel(day: YMD, done: PrayerName[], paused: boolean): string {
  const names = done.map((p) => PRAYER_BN[p]).join(", ");
  if (paused) return `${BN_WEEKDAYS[weekday(day)]}: রিমাইন্ডার বিরতি${done.length ? `; আদায়: ${names}` : ""}`;
  return `${BN_WEEKDAYS[weekday(day)]}: ${bn(done.length)}/${bn(PRAYERS.length)} ওয়াক্ত${done.length ? ` (${names})` : ""}`;
}

/**
 * The last seven days' ticks: a green diamond for a prayer ticked, an outline for one whose time came
 * without a tick, a faint one for one still to come or on a day reminders were paused (greyed, never
 * counted as missed). A day opens a sheet of its five prayers, so a day gone by can be ticked too.
 * Screen readers get each day's count instead.
 */
function WeekStrip({ app, today, prayerDay, times, now }: { app: AppState; today: YMD; prayerDay: string; times: DayTimes | null; now: Date }) {
  const sheet = useSheet();
  const [picked, setPicked] = useState<string | null>(null);
  const todayKey = ymdKey(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const doneOn = (key: string) => PRAYERS.filter((p) => (app.tracks[key] ?? []).includes(p));
  const came = (key: string, p: PrayerName) => key < prayerDay || (key === prayerDay && times !== null && times[p] <= now);
  const paused = (key: string) => pausedOn(app, key, todayKey);
  const count = weekCount(days.map(ymdKey), doneOn, paused);
  const open = (key: string) => {
    setPicked(key);
    sheet.open();
  };
  return (
    <section aria-labelledby="week" className="leaf @container/week gutter-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="week" className="display text-[1.15rem]">
          গত ৭ দিনের নামাজ
        </h2>
        {count.of > 0 && (
          <span className="text-[0.95rem] text-ink-2">
            {bn(count.done)}/{bn(count.of)} ওয়াক্ত
          </span>
        )}
      </div>
      <div className="mt-3 grid grid-cols-7 gap-2 @max-2xs/week:grid-cols-1 @max-2xs/week:gap-0 @max-2xs/week:divide-y @max-2xs/week:divide-rule">
        {days.map((d) => {
          const key = ymdKey(d);
          const done = doneOn(key);
          const off = paused(key);
          return (
            <button
              key={key}
              type="button"
              aria-haspopup="dialog"
              onClick={() => open(key)}
              className="@container flex min-w-0 flex-col items-center gap-1.5 rounded-lg py-1.5 transition hover:bg-paper-sunk @max-2xs/week:min-h-12 @max-2xs/week:flex-row @max-2xs/week:justify-between @max-2xs/week:rounded-none @max-2xs/week:py-2"
            >
              <span className="sr-only">{weekDayLabel(d, done, off)}</span>
              <span className="flex flex-col gap-1 @max-2xs/week:flex-row @max-2xs/week:gap-2 @max-2xs/week:pr-1" aria-hidden>
                {PRAYERS.map((p) => (
                  <span
                    key={p}
                    className={`block size-[0.7rem] rotate-45 rounded-[2px] ${
                      done.includes(p) ? "bg-green" : off ? "bg-rule opacity-60" : came(key, p) ? "border border-ink-3" : "bg-rule"
                    }`}
                  />
                ))}
              </span>
              {/* as large as seven fit across the card: never over 0.95rem, smaller only where the column is too narrow */}
              <span className={`max-w-full text-[0.95rem] text-[length:min(0.95rem,46cqw)] leading-tight whitespace-nowrap @max-2xs/week:order-first ${off ? "text-ink-3" : "text-ink-2"}`} aria-hidden>
                {BN_WEEKDAYS_SHORT[weekday(d)]}
              </span>
            </button>
          );
        })}
      </div>
      <Sheet sheet={sheet} labelledBy="day-sheet-h" onClose={() => setPicked(null)}>
        {picked && (
          <div className="gutter-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <SheetHead id="day-sheet-h" title={`${BN_WEEKDAYS[weekday(parseYmd(picked))]}, ${dayMonthBn(picked)}`} onClose={sheet.close} />
            <ul className="mt-1 divide-y divide-rule">
              {PRAYERS.map((p) => {
                const done = doneOn(picked).includes(p);
                // a tick already made can always be taken back; a prayer still to come can't be ticked
                const can = done || came(picked, p);
                return (
                  <li key={p}>
                    <button
                      type="button"
                      disabled={!can}
                      aria-pressed={done}
                      aria-label={`${PRAYER_BN[p]} ${done ? "আদায় হয়েছে" : can ? "আদায় করেছি হিসেবে চিহ্নিত করুন" : "এখনো সময় হয়নি"}`}
                      onClick={() => void toggleTrack(picked, p)}
                      className="flex min-h-12 w-full items-center justify-between gap-4 py-1 text-left disabled:opacity-50"
                    >
                      <span className="font-medium text-ink">{PRAYER_BN[p]}</span>
                      <span
                        className={`grid size-7 place-items-center rounded-full border transition ${
                          done ? "border-green bg-green text-on-green" : can ? "border-ink-3 text-transparent" : "border-dashed border-rule-strong text-transparent"
                        }`}
                        aria-hidden
                      >
                        <IconCheck size={15} strokeWidth={2.4} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Sheet>
    </section>
  );
}

/** `divider`: a rule above it (the welcome page, where it follows the app's own words). */
function DailyPassage({ daily, translation, divider = false }: { daily: NonNullable<Daily>; translation: Translation; divider?: boolean }) {
  const p = daily.passage;
  return (
    <section aria-labelledby="daily" className="pb-2">
      {divider && <Divider className="mb-5" />}
      <h2 id="daily" className="eyebrow mb-3 text-center">
        আজকের পাঠ · {daily.deedTitle}
      </h2>
      <Quote
        text={dailyQuote(p, translation)}
        citation={daily.citation}
        href={daily.href}
        arabic={p.kind === "quran" ? p.ar : undefined}
        arabicKind="quran"
        tone={p.tone}
      />
      {p.kind === "quran" && <EnglishToggleText text={p.en} />}
    </section>
  );
}
