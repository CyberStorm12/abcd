"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LibraryPassage } from "@/content/library-types";
import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
import { pausedOn, setPause, toggleDone, toggleTrack, useAppState, type AppState } from "@/lib/store";
import { dayTimes, timeSettings, type DayTimes } from "@/lib/prayer";
import { addDays, parseYmd, weekday, ymdIn, ymdKey, type YMD } from "@/lib/time";
import { gregorianLabel, hijriLabel, hijriOf } from "@/lib/hijri";
import { BN_WEEKDAYS, BN_WEEKDAYS_SHORT, bn, bnClock, bnTime } from "@/lib/bn";
import { PRAYERS, PRAYER_BN, type Settings, type Translation } from "@/lib/settings";
import { FOLLOW_UP_MIN, doneKey, fastSehriAhead, isDone, occurrencesOn, passagesForDay, type Occurrence } from "@/lib/schedule";
import { passageBn, reminderTitle, reminderUrl } from "@/lib/message";
import { localDayIndex } from "@/lib/daily";
import { deliveryState } from "@/lib/delivery";
import { activePause, dayMonthBn, pauseLine } from "@/lib/pause";
import { Quote } from "./passage";
import { IS_APP } from "@/lib/target";
import { Divider, Star } from "./ornament";
import { IconBell, IconCheck, IconChevron, IconClose, IconPin } from "./icons";
import { EnglishToggleText } from "./client-bits";
import { excerptQuote } from "./reminder-view";
import { RamadanCard } from "./ramadan";
import { QadaHome } from "./qada";

type Daily = { deedTitle: string; passage: LibraryPassage; citation: string; href: string } | null;
type Epigraph = { ar: string; bn: string; citation: string; href: string };
/** The reminder library's passages by deed (the app has it on the phone; the web home doesn't). */
type Lib = Record<string, LibraryPassage[]>;

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const timesOf = (s: Settings, ymd: YMD) =>
  dayTimes(timeSettings(s, s.place!), ymd);

function useNow(step = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), step);
    return () => clearInterval(t);
  }, [step]);
  return now;
}

function durationBn(ms: number) {
  const mins = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${bn(m)} মিনিট`;
  return m ? `${bn(h)} ঘণ্টা ${bn(m)} মিনিট` : `${bn(h)} ঘণ্টা`;
}

// one rule with the setup's last step (lib/delivery.ts); kept importable from here too
export { deliveryState };

/** The prayer-day: until today's Fajr, the prayers are still last night's (Isha's time lasts until Fajr). */
export function prayerDayOf(settings: Settings, now: Date): YMD {
  const today = ymdIn(now, settings.place?.tz ?? deviceZone());
  return settings.place && now < timesOf(settings, today).fajr ? addDays(today, -1) : today;
}

/**
 * The day's reminders by the clock, from midnight to midnight where the user lives. A night's reminders
 * can belong to the day before or after (Isha's follow-up after midnight, the last third before it), so
 * those days are looked at too. A ticked prayer's "time is running out" reminder is left out: the phone
 * and the server don't send it. `passage`: what each one brings, chosen as they choose it (only with the
 * library).
 */
export function todaysReminders(
  settings: Settings,
  tracks: AppState["tracks"],
  today: YMD,
  library: Lib | null,
): { o: Occurrence; passage: LibraryPassage | null }[] {
  if (!settings.place) return [];
  const tz = settings.place.tz;
  const key = ymdKey(today);
  const ticked = (o: Occurrence) => o.prayer !== undefined && (tracks[o.day] ?? []).includes(o.prayer);
  const out: { o: Occurrence; passage: LibraryPassage | null }[] = [];
  for (const day of [addDays(today, -1), today, addDays(today, 1)]) {
    // the passages are chosen from the day's whole list, as when it was scheduled
    const occ = occurrencesOn(settings, day);
    const chosen = library ? passagesForDay(occ, library, settings.tone, day) : [];
    occ.forEach((o, i) => {
      if (ymdKey(ymdIn(o.at, tz)) === key && !(o.kind === "followup" && ticked(o))) out.push({ o, passage: chosen[i] ?? null });
    });
  }
  return out.sort((a, b) => a.o.at.getTime() - b.o.at.getTime());
}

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

/** Web home: the server can't know the reader's zone, so it sends the passages for the days around Dhaka's; this shows the reader's own day's. */
export function WebHome({ dailies, epigraph }: { dailies: (NonNullable<Daily> & { day: number })[]; epigraph: Epigraph | null }) {
  const app = useAppState();
  const now = useNow();
  const day = localDayIndex(now, app?.settings.place?.tz ?? deviceZone());
  const daily = dailies.find((d) => d.day === day) ?? dailies[Math.floor(dailies.length / 2)] ?? null;
  return <Today daily={daily} epigraph={epigraph} />;
}

/* ───────────────────────────── first visit ───────────────────────────── */
function Welcome({ daily, epigraph }: { daily: Daily; epigraph: Epigraph | null }) {
  return (
    <div className="rise mx-auto max-w-2xl px-4 sm:px-6">
      <section className="pt-10 pb-8 sm:pt-16">
        {epigraph && (
          <figure className="mb-10 border-y border-rule py-6 text-center">
            <p className="ar-quran !text-center !text-[1.9rem]" lang="ar">
              {epigraph.ar}
            </p>
            <blockquote className="bn-text mt-1 text-ink-2">“{epigraph.bn}”</blockquote>
            <figcaption className="eyebrow mt-2">
              <Link href={epigraph.href} className="hover:text-ink">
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
            <p className="mt-1 text-[0.9rem] leading-7 text-ink-3">{d}</p>
          </div>
        ))}
      </section>

      {daily && <DailyPassage daily={daily} translation="zakaria" />}
    </div>
  );
}

/* ───────────────────────────── returning user ───────────────────────────── */
function Dashboard({ app, daily, library }: { app: AppState; daily: Daily; library: Lib | null }) {
  const now = useNow();
  const s = app.settings;
  const place = s.place;
  const tz = place?.tz ?? deviceZone();
  const today = ymdIn(now, tz);
  const todayKey = ymdKey(today);
  const hijri = hijriOf(now, tz, s.hijriAdjust);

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

  const next = useMemo(() => {
    if (!times) return null;
    const upcoming = PRAYERS.map((p) => ({ p, at: times[p] })).find((x) => x.at > now);
    return upcoming ?? (nextFajr ? { p: "fajr" as PrayerName, at: nextFajr } : null);
  }, [times, nextFajr, now]);

  const doneToday = PRAYERS.filter((p) => (app.tracks[dayKey] ?? []).includes(p));
  // the prayers whose second reminder comes that day (none with follow-ups off; far north, a night can drop one)
  const followUps = useMemo(
    () => occurrencesOn(s, prayerDay).flatMap((o) => (o.kind === "followup" && o.prayer ? [o.prayer] : [])),
    [s, dayKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const reminders = useMemo(
    () => todaysReminders(s, app.tracks, today, library),
    [s, app.tracks, todayKey, library], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // a voluntary fast of the user's ahead (the evening before it, or its night): when its sehri ends, which
  // the Fajr shown below may not be (the district method's Fajr is the district's latest, the user's minutes)
  const minute = Math.floor(now.getTime() / 60_000);
  const fastAhead = useMemo(() => fastSehriAhead(s, now), [s, minute]); // eslint-disable-line react-hooks/exhaustive-deps

  const delivery = deliveryState(app, IS_APP, typeof Notification === "undefined" ? undefined : Notification.permission);
  // the pause going on (its last day not yet past)
  const pause = activePause(s.pause, todayKey);

  return (
    <div className="rise mx-auto max-w-2xl space-y-8 px-4 pt-6 sm:px-6 sm:pt-10">
      <header>
        <p className="eyebrow">{hijriLabel(hijri)}</p>
        <h1 className="display mt-1 text-[1.7rem] text-ink">
          {BN_WEEKDAYS[weekday(today)]}, {gregorianLabel(now, tz)}
        </h1>
        {place ? (
          <p className="mt-1 flex items-center gap-1.5 text-[0.9rem] text-ink-3">
            <IconPin size={16} /> {place.label}
          </p>
        ) : null}
      </header>

      {pause && (
        <p className="flex flex-wrap items-center gap-x-2 rounded-xl bg-paper-sunk px-4 py-1.5 text-[0.9rem] text-ink-2">
          <span>{pauseLine(pause)}</span>
          <span aria-hidden>·</span>
          <button
            type="button"
            className="inline-flex min-h-11 items-center font-medium text-green-2 underline underline-offset-2"
            onClick={() => setPause(null, todayKey)}
          >
            এখনই চালু করুন
          </button>
        </p>
      )}

      {delivery !== "on" && (
        <Link href="/amal#channels" className="flex items-center gap-3 rounded-xl bg-madder-wash px-4 py-3 text-[0.9rem] text-madder">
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
        <Link href="/amal#location" className="leaf flex items-center justify-between gap-4 p-5">
          <span>
            <span className="block font-semibold">নামাজের সময়ের জন্য এলাকা দিন</span>
            <span className="text-[0.9rem] text-ink-3">এলাকা ছাড়া ওয়াক্তভিত্তিক রিমাইন্ডার পাঠানো যায় না।</span>
          </span>
          <IconChevron />
        </Link>
      ) : (
        <section className="leaf overflow-hidden" aria-label="নামাজের সময়">
          {next && (
            <div className="flex items-end justify-between gap-4 px-5 pt-5 pb-4">
              <div>
                <p className="eyebrow">পরবর্তী ওয়াক্ত</p>
                <p className="display mt-1 text-[2.3rem] leading-none text-green">{PRAYER_BN[next.p]}</p>
              </div>
              <div className="text-right">
                <p className="display text-[1.5rem] leading-none text-ink">{bnTime(next.at, tz)}</p>
                <p className="mt-1.5 text-[0.85rem] text-ink-3">{durationBn(next.at.getTime() - now.getTime())} পর</p>
              </div>
            </div>
          )}
          {fastAhead && (
            <p className="border-t border-rule px-5 py-2 text-[0.88rem] text-ink-2">
              {ymdKey(fastAhead.ymd) === todayKey ? "" : "আগামীকাল "}
              {reminderTitle({ deedId: "fasting-sunnah", kind: "main", occasion: fastAhead.occasion, hijri: fastAhead.hijri })}: সাহরি শেষ{" "}
              <span className="font-semibold text-ink tabular-nums">{bnTime(fastAhead.sehri, tz)}</span>
            </p>
          )}
          {late && <p className="border-t border-rule px-5 py-2 text-[0.8rem] text-ink-3">ফজরের আগ পর্যন্ত গতকালের ওয়াক্তে টিক দেওয়া যাবে।</p>}
          <ul className="grid grid-cols-5 border-t border-rule">
            {PRAYERS.map((p) => {
              const started = times[p] <= now;
              const done = doneToday.includes(p);
              const isNext = next?.p === p && next.at.getTime() === times[p].getTime();
              // a tick made before its time (by an older version) can still be taken back
              const open = started || done;
              return (
                <li key={p} className="border-r border-rule last:border-r-0">
                  <button
                    type="button"
                    disabled={!open}
                    onClick={() => void toggleTrack(dayKey, p)}
                    aria-pressed={done}
                    aria-label={`${late ? "গতকালের " : ""}${PRAYER_BN[p]} ${done ? "আদায় হয়েছে" : started ? "আদায় করেছি হিসেবে চিহ্নিত করুন" : "এখনো সময় হয়নি"}`}
                    className={`flex w-full flex-col items-center gap-1.5 py-3.5 transition ${isNext ? "bg-green-wash/60" : ""} ${open ? "hover:bg-paper-sunk" : "cursor-default"}`}
                  >
                    <span className={`text-[0.85rem] font-semibold ${isNext ? "text-green" : "text-ink-2"}`}>{PRAYER_BN[p]}</span>
                    <span className="text-[0.8rem] text-ink-3">{bnTime(times[p], tz)}</span>
                    <span
                      className={`grid size-6 place-items-center rounded-full border transition ${
                        done ? "border-green bg-green text-on-green" : started ? "border-ink-3 text-transparent" : "border-dashed border-rule text-transparent"
                      }`}
                    >
                      <IconCheck size={14} strokeWidth={2.4} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="border-t border-rule bg-paper-sunk/50 px-5 py-2.5 text-[0.8rem] text-ink-3">
            আদায় করা ওয়াক্তে টিক দিন।{followUps.length ? ` ${followUpLine(followUps)}` : ""}
          </p>
        </section>
      )}

      <QadaHome app={app} today={todayKey} />

      <section aria-labelledby="todays-reminders">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="todays-reminders" className="display text-[1.3rem]">
            আজকের রিমাইন্ডার
          </h2>
          <Link href="/amal#deeds" className="text-[0.88rem] font-medium text-green-2">
            আমল ও সময় বদলান
          </Link>
        </div>
        {reminders.length === 0 ? (
          <p className="sunk px-4 py-5 text-[0.92rem] text-ink-3">
            আজ কোনো রিমাইন্ডার নেই।
            {!pause && (
              <>
                {" "}
                <Link href="/amal" className="link">
                  আমল বেছে নিন
                </Link>
              </>
            )}
          </p>
        ) : (
          <ol className="relative space-y-0">
            {reminders.map(({ o, passage }) => {
              // "আজ করেছি" for a deed done at one sitting: its reminders still to come that day are then not sent
              const key = o.kind === "main" ? doneKey(o) : null;
              const marked = key !== null && isDone(app.done, o.day, o);
              const past = o.at <= now;
              const quiet = past || marked;
              const title = reminderTitle(o);
              const deed = DEED_BY_ID[o.deedId];
              const sub = o.kind === "followup" ? "আদায় করে টিক না দিলে" : deed && deed.title !== title ? deed.title : null;
              const [period, ...clock] = bnClock(o.at, tz).split(" ");
              const row = (
                <>
                  <span className={`w-[4.6rem] shrink-0 pt-3 text-right text-[0.85rem] tabular-nums ${quiet ? "text-ink-3" : "text-ink"}`}>
                    {clock.join(" ")}
                    <span className="block text-[0.8rem] text-ink-3">{period}</span>
                  </span>
                  <span className="relative flex flex-col items-center" aria-hidden>
                    <span className={`mt-4 size-2.5 rotate-45 ${quiet ? "bg-rule-strong" : o.kind === "followup" ? "bg-madder" : "bg-green"}`} />
                    <span className="w-px flex-1 bg-rule" />
                  </span>
                  <span className="flex flex-1 items-center gap-2 border-b border-rule/60 py-2.5">
                    <span className="flex-1">
                      <span className={`block font-medium ${quiet ? "text-ink-2" : "text-ink"}`}>{title}</span>
                      {sub && <span className="text-[0.84rem] text-ink-3">{sub}</span>}
                    </span>
                    {passage && <IconChevron size={16} className="shrink-0 text-ink-3" />}
                  </span>
                </>
              );
              return (
                <li key={o.slot} className="flex">
                  {passage ? (
                    // opens what the reminder brought (or will bring), even after its notification is gone
                    <Link href={reminderUrl(o, passage.ref)} className="flex flex-1 gap-4 rounded-lg pb-1 transition hover:bg-paper-sunk/60">
                      {row}
                    </Link>
                  ) : (
                    <div className="flex flex-1 gap-4 pb-1">{row}</div>
                  )}
                  {key !== null && (
                    <span className="mb-1 flex items-center border-b border-rule/60 pl-2">
                      <button
                        type="button"
                        aria-pressed={marked}
                        aria-label={`${title}: আজ করেছি`}
                        onClick={() => void toggleDone(o.day, key)}
                        className={`relative inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-[0.82rem] font-medium transition after:absolute after:inset-x-0 after:-inset-y-1 ${
                          marked ? "border-green bg-green text-on-green" : "border-rule-strong text-ink-2 hover:border-ink-3 hover:text-ink"
                        }`}
                      >
                        {marked && <IconCheck size={14} strokeWidth={2.4} />}
                        আজ করেছি
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <WeekStrip app={app} today={today} prayerDay={dayKey} times={times} now={now} />

      {daily && <DailyPassage daily={daily} translation={s.translation} />}
    </div>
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
  const sheet = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const todayKey = ymdKey(today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const doneOn = (key: string) => PRAYERS.filter((p) => (app.tracks[key] ?? []).includes(p));
  const came = (key: string, p: PrayerName) => key < prayerDay || (key === prayerDay && times !== null && times[p] <= now);
  const paused = (key: string) => pausedOn(app, key, todayKey);
  const count = weekCount(days.map(ymdKey), doneOn, paused);
  const open = (key: string) => {
    setPicked(key);
    const d = sheet.current;
    if (d && !d.open) d.showModal();
  };
  const close = () => sheet.current?.close();
  return (
    <section aria-labelledby="week" className="leaf p-5">
      <div className="flex items-baseline justify-between">
        <h2 id="week" className="display text-[1.15rem]">
          গত ৭ দিনের নামাজ
        </h2>
        {count.of > 0 && (
          <span className="text-[0.85rem] text-ink-3">
            {bn(count.done)}/{bn(count.of)} ওয়াক্ত
          </span>
        )}
      </div>
      <div className="mt-3 grid grid-cols-7 gap-1">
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
              className="flex flex-col items-center gap-1.5 rounded-lg py-1.5 transition hover:bg-paper-sunk"
            >
              <span className="sr-only">{weekDayLabel(d, done, off)}</span>
              <span className="flex flex-col gap-1" aria-hidden>
                {PRAYERS.map((p) => (
                  <span
                    key={p}
                    className={`block size-[0.7rem] rotate-45 rounded-[2px] ${
                      done.includes(p) ? "bg-green" : off ? "bg-rule opacity-60" : came(key, p) ? "border border-ink-3" : "bg-rule"
                    }`}
                  />
                ))}
              </span>
              <span className={`text-[0.8rem] ${off ? "text-ink-3/70" : "text-ink-3"}`} aria-hidden>
                {BN_WEEKDAYS_SHORT[weekday(d)]}
              </span>
            </button>
          );
        })}
      </div>
      <dialog
        ref={sheet}
        aria-labelledby="day-sheet-h"
        onClick={(e) => {
          if (e.target === e.currentTarget) close(); // the dimmed page around the sheet
        }}
        onClose={() => setPicked(null)}
        className="mx-auto mt-auto mb-0 w-full max-w-lg rounded-t-2xl border border-b-0 border-rule bg-leaf p-0 text-ink shadow-xl backdrop:bg-[rgb(0_0_0/0.25)]"
      >
        {picked && (
          <div className="px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between">
              <h2 id="day-sheet-h" className="text-[1.05rem] font-semibold">
                {BN_WEEKDAYS[weekday(parseYmd(picked))]}, {dayMonthBn(picked)}
              </h2>
              <button
                type="button"
                onClick={close}
                aria-label="বন্ধ করুন"
                className="-mr-2.5 grid size-11 place-items-center rounded-full text-ink-3 transition hover:bg-paper-sunk hover:text-ink"
              >
                <IconClose size={20} />
              </button>
            </div>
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
                          done ? "border-green bg-green text-on-green" : can ? "border-ink-3 text-transparent" : "border-dashed border-rule text-transparent"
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
      </dialog>
    </section>
  );
}

function DailyPassage({ daily, translation }: { daily: NonNullable<Daily>; translation: Translation }) {
  const p = daily.passage;
  return (
    <section aria-labelledby="daily" className="pt-2 pb-4">
      <Divider className="mb-6" />
      <p id="daily" className="eyebrow mb-4 text-center">
        আজকের পাঠ · {daily.deedTitle}
      </p>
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
