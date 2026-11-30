"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { LibraryPassage } from "@/content/library-types";
import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
import { toggleTrack, useAppState, type AppState } from "@/lib/store";
import { dayTimes } from "@/lib/prayer";
import { addDays, ymdIn, ymdKey } from "@/lib/time";
import { gregorianLabel, hijriLabel, hijriOf } from "@/lib/hijri";
import { BN_WEEKDAYS, BN_WEEKDAYS_SHORT, bn, bnClock, bnTime } from "@/lib/bn";
import { PRAYERS, PRAYER_BN } from "@/lib/settings";
import { occurrencesOn } from "@/lib/schedule";
import { passageBn, reminderTitle } from "@/lib/message";
import { Quote } from "./passage";
import { IS_APP } from "@/lib/target";
import { Divider, Star } from "./ornament";
import { IconBell, IconCheck, IconChevron, IconPin } from "./icons";

type Daily = { deedTitle: string; passage: LibraryPassage; citation: string; href: string } | null;
type Epigraph = { ar: string; bn: string; citation: string; href: string };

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

export function Today({ daily, epigraph }: { daily: Daily; epigraph: Epigraph | null }) {
  const app = useAppState();
  if (!app) return <div className="mx-auto max-w-2xl px-4 py-10" aria-busy />;
  if (!app.onboarded) return <Welcome daily={daily} epigraph={epigraph} />;
  return <Dashboard app={app} daily={daily} />;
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
          আপনি বেছে নিন কোন আমলগুলো নিয়মিত করতে চান। নামাজের ওয়াক্তে বা আপনার বেছে নেওয়া সময়ে ফোনে নোটিফিকেশন বা
          ইমেইলে আসবে কুরআনের আয়াত ও হাদিস — হুবহু, রেফারেন্সসহ। আমরা নিজেদের কোনো কথা বা ব্যাখ্যা যোগ করি না।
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
          ["রিমাইন্ডারে শুধু সহীহ ও হাসান", "দুর্বল (যঈফ) হাদিস রিমাইন্ডারে কখনো পাঠানো হয় না।"],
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
function Dashboard({ app, daily }: { app: AppState; daily: Daily }) {
  const now = useNow();
  const s = app.settings;
  const place = s.place;
  const tz = place?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = ymdIn(now, tz);
  const dayKey = ymdKey(today);
  const hijri = hijriOf(now, tz, s.hijriAdjust);

  const times = useMemo(
    () => (place ? dayTimes({ method: s.method, madhab: s.madhab, place }, today) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [place, s.method, s.madhab, dayKey],
  );
  const tomorrowFajr = useMemo(
    () => (place ? dayTimes({ method: s.method, madhab: s.madhab, place }, addDays(today, 1)).fajr : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [place, s.method, s.madhab, dayKey],
  );

  const next = useMemo(() => {
    if (!times) return null;
    const upcoming = PRAYERS.map((p) => ({ p, at: times[p] })).find((x) => x.at > now);
    return upcoming ?? (tomorrowFajr ? { p: "fajr" as PrayerName, at: tomorrowFajr } : null);
  }, [times, tomorrowFajr, now]);

  const reminders = useMemo(() => occurrencesOn(s, today), [s, dayKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const doneToday = app.tracks[dayKey] ?? [];

  return (
    <div className="rise mx-auto max-w-2xl space-y-8 px-4 pt-6 sm:px-6 sm:pt-10">
      <header>
        <p className="eyebrow">{hijriLabel(hijri)}</p>
        <h1 className="display mt-1 text-[1.7rem] text-ink">
          {BN_WEEKDAYS[new Date(Date.UTC(today.y, today.m - 1, today.d)).getUTCDay()]}, {gregorianLabel(now, tz)}
        </h1>
        {place ? (
          <p className="mt-1 flex items-center gap-1.5 text-[0.9rem] text-ink-3">
            <IconPin size={16} /> {place.label}
          </p>
        ) : null}
      </header>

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
          <ul className="grid grid-cols-5 border-t border-rule">
            {PRAYERS.map((p) => {
              const started = times[p] <= now;
              const done = doneToday.includes(p);
              const isNext = next?.p === p && next.at.getTime() === times[p].getTime();
              return (
                <li key={p} className="border-r border-rule last:border-r-0">
                  <button
                    type="button"
                    disabled={!started}
                    onClick={() => void toggleTrack(dayKey, p)}
                    aria-pressed={done}
                    aria-label={`${PRAYER_BN[p]} ${done ? "আদায় হয়েছে" : started ? "আদায় করেছি হিসেবে চিহ্নিত করুন" : "এখনো সময় হয়নি"}`}
                    className={`flex w-full flex-col items-center gap-1.5 py-3.5 transition ${isNext ? "bg-green-wash/60" : ""} ${started ? "hover:bg-paper-sunk" : "cursor-default"}`}
                  >
                    <span className={`text-[0.85rem] font-semibold ${isNext ? "text-green" : "text-ink-2"}`}>{PRAYER_BN[p]}</span>
                    <span className="text-[0.8rem] text-ink-3">{bnTime(times[p], tz)}</span>
                    <span
                      className={`grid size-6 place-items-center rounded-full border transition ${
                        done ? "border-green bg-green text-on-green" : started ? "border-rule-strong text-transparent" : "border-dashed border-rule text-transparent"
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
            আদায় করা ওয়াক্তে টিক দিন — টিক না থাকলে ওয়াক্ত শেষ হওয়ার {bn(20)} মিনিট আগে আবার মনে করানো হবে।
          </p>
        </section>
      )}

      <section aria-labelledby="todays-reminders">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="todays-reminders" className="display text-[1.3rem]">
            আজকের রিমাইন্ডার
          </h2>
          <Link href="/amal" className="text-[0.88rem] font-medium text-green-2">
            আমল বদলান
          </Link>
        </div>
        {reminders.length === 0 ? (
          <p className="sunk px-4 py-5 text-[0.92rem] text-ink-3">
            আজ কোনো রিমাইন্ডার নেই।{" "}
            <Link href="/amal" className="link">
              আমল বেছে নিন
            </Link>
          </p>
        ) : (
          <ol className="relative space-y-0">
            {reminders.map((r) => {
              const past = r.at <= now;
              const deed = DEED_BY_ID[r.deedId];
              return (
                <li key={r.slot} className="relative flex gap-4 pb-1">
                  <span className={`w-[4.6rem] shrink-0 pt-3 text-right text-[0.85rem] tabular-nums ${past ? "text-ink-3" : "text-ink"}`}>
                    {bnClock(r.at, tz).split(" ").slice(1).join(" ")}
                    <span className="block text-[0.72rem] text-ink-3">{bnClock(r.at, tz).split(" ")[0]}</span>
                  </span>
                  <span className="relative flex flex-col items-center">
                    <span className={`mt-4 size-2.5 rotate-45 ${past ? "bg-rule-strong" : r.kind === "followup" ? "bg-madder" : "bg-green"}`} />
                    <span className="w-px flex-1 bg-rule" />
                  </span>
                  <span className={`flex-1 border-b border-rule/60 py-2.5 ${past ? "opacity-60" : ""}`}>
                    <span className="block font-medium text-ink">{reminderTitle(r)}</span>
                    {r.kind === "followup" ? (
                      <span className="text-[0.84rem] text-ink-3">আদায় করে টিক না দিলে</span>
                    ) : deed && deed.title !== reminderTitle(r) ? (
                      <span className="text-[0.84rem] text-ink-3">{deed.title}</span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {!app.push && app.emailStatus !== "verified" && (
          <Link href="/amal#channels" className="mt-4 flex items-center gap-3 rounded-xl bg-madder-wash px-4 py-3 text-[0.9rem] text-madder">
            <IconBell size={20} />
            <span className="flex-1">{IS_APP ? "নোটিফিকেশন চালু নেই — রিমাইন্ডার আসবে না।" : "নোটিফিকেশন বা ইমেইল চালু নেই — রিমাইন্ডার পৌঁছাবে না।"}</span>
            <IconChevron size={18} />
          </Link>
        )}
      </section>

      <WeekStrip app={app} tz={tz} />

      {daily && <DailyPassage daily={daily} translation={s.translation} />}
    </div>
  );
}

function WeekStrip({ app, tz }: { app: AppState; tz: string }) {
  const today = ymdIn(new Date(), tz);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const total = days.reduce((n, d) => n + (app.tracks[ymdKey(d)]?.length ?? 0), 0);
  return (
    <section aria-labelledby="week" className="leaf p-5">
      <div className="flex items-baseline justify-between">
        <h2 id="week" className="display text-[1.15rem]">
          গত ৭ দিনের নামাজ
        </h2>
        <span className="text-[0.85rem] text-ink-3">
          {bn(total)}/{bn(35)} ওয়াক্ত
        </span>
      </div>
      <div className="mt-4 grid grid-cols-7 gap-2">
        {days.map((d) => {
          const done = app.tracks[ymdKey(d)] ?? [];
          return (
            <div key={ymdKey(d)} className="flex flex-col items-center gap-1.5">
              <div className="flex flex-col gap-1">
                {PRAYERS.map((p) => (
                  <span
                    key={p}
                    title={PRAYER_BN[p]}
                    className={`block size-[0.7rem] rotate-45 rounded-[2px] ${done.includes(p) ? "bg-green" : "bg-rule"}`}
                  />
                ))}
              </div>
              <span className="text-[0.7rem] text-ink-3">{BN_WEEKDAYS_SHORT[new Date(Date.UTC(d.y, d.m - 1, d.d)).getUTCDay()]}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function DailyPassage({ daily, translation }: { daily: NonNullable<Daily>; translation: AppState["settings"]["translation"] }) {
  const p = daily.passage;
  return (
    <section aria-labelledby="daily" className="pt-2 pb-4">
      <Divider className="mb-6" />
      <p id="daily" className="eyebrow mb-4 text-center">
        আজকের পাঠ · {daily.deedTitle}
      </p>
      <Quote
        text={p.excerpt && (p.kind === "hadith" || translation === "zakaria") ? p.excerpt : passageBn(p, translation)}
        citation={daily.citation}
        href={daily.href}
        arabic={p.kind === "quran" ? p.ar : undefined}
        arabicKind="quran"
        tone={p.tone}
      />
    </section>
  );
}
