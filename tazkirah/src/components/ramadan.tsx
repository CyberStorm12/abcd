"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAppState } from "@/lib/store";
import { eidAhead, ramadanCard, ramadanDays } from "@/lib/ramadan";
import { gregorianLabel } from "@/lib/hijri";
import { BN_WEEKDAYS, BN_WEEKDAYS_SHORT, bn, bnTime } from "@/lib/bn";
import { weekday, ymdIn, ymdKey, zonedTime, type YMD } from "@/lib/time";
import type { Settings } from "@/lib/settings";
import { IS_APP } from "@/lib/target";
import { adjustLine, pointLine, sourceLine } from "./area-settings";
import { IconChevron, IconPin } from "./icons";

/** "২ ঘণ্টা ৫ মিনিট". */
function durationBn(ms: number) {
  const mins = Math.max(0, Math.ceil(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${bn(m)} মিনিট`;
  return m ? `${bn(h)} ঘণ্টা ${bn(m)} মিনিট` : `${bn(h)} ঘণ্টা`;
}

/** "৯ ফেব্রুয়ারি": a day's English date without its year (gregorianLabel's first two words). */
const dayMonth = (ymd: YMD, tz: string) => gregorianLabel(zonedTime(ymd, "12:00", tz), tz).split(" ").slice(0, 2).join(" ");

/** The link to the Hijri date's setting, on the evenings the moon decides a date. */
function MoonLink() {
  return (
    <Link href="/amal#location" className="link mt-0.5 inline-flex min-h-12 items-center text-[0.95rem]">
      চাঁদ দেখার ঘোষণা অনুযায়ী তারিখ বদলান
    </Link>
  );
}

/**
 * Where a district's times are its headquarters' (the plain calculation, a district picked from the list):
 * one line saying so (east of it dawn comes a little earlier, west of it sunset later), with the way to
 * the district method.
 */
function PointNote({ settings }: { settings: Settings }) {
  const point = settings.timeSource === "ifb" ? null : pointLine(settings);
  if (!point) return null;
  return (
    <p className="mt-1.5 text-[0.95rem] text-ink-3">
      {point} হিসাব ·{" "}
      <Link href="/amal#location" className="link inline-flex min-h-12 items-center">
        সময়ের উৎস
      </Link>
    </p>
  );
}

/**
 * The home's Ramadan card, during Ramadan and from a few days before it: today's sehri end and iftar
 * (after iftar the next day's), a quiet countdown to the next of the two, and on the odd nights of the
 * last ten which night it is. After the calendar's last iftar until Fajr, the day it makes Eid, and on the
 * evenings the moon decides a date, the way to change it.
 */
export function RamadanCard({ settings, now }: { settings: Settings; now: Date }) {
  const minute = Math.floor(now.getTime() / 60_000);
  const [c, eid] = useMemo(() => [ramadanCard(settings, now), eidAhead(settings, now)] as const, [settings, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!settings.place) return null;
  const tz = settings.place.tz;
  if (!c && eid) {
    return (
      <section className="leaf gutter-5 pt-4 pb-3.5" aria-labelledby="ramadan-h">
        <h2 id="ramadan-h" className="eyebrow">
          হিসাব অনুযায়ী ঈদুল ফিতর: {BN_WEEKDAYS[weekday(eid)]}, {dayMonth(eid, tz)}
        </h2>
        <MoonLink />
      </section>
    );
  }
  if (!c) return null;
  const heading =
    c.before > 0
      ? `হিসাব অনুযায়ী ১ রমজান: ${BN_WEEKDAYS[weekday(c.ymd)]}, ${dayMonth(c.ymd, tz)}`
      : `${c.tomorrow ? "আগামীকাল · " : ""}${bn(c.day)} রমজান`;
  return (
    <section className="leaf gutter-5 pt-4 pb-3.5" aria-labelledby="ramadan-h">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id="ramadan-h" className="eyebrow">
          {heading}
        </h2>
        <Link href="/ramadan" className="inline-flex min-h-12 shrink-0 items-center gap-1 text-[0.95rem] font-medium text-green-2">
          সময়সূচি <IconChevron size={14} />
        </Link>
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2 text-ink-2">
        <span>
          সাহরি শেষ <span className="display text-[1.55rem] leading-none text-ink tabular-nums">{bnTime(c.sehri, tz)}</span>
        </span>
        <span className="text-ink-3" aria-hidden>
          ·
        </span>
        <span>
          ইফতার <span className="display text-[1.55rem] leading-none text-ink tabular-nums">{bnTime(c.iftar, tz)}</span>
        </span>
      </p>
      {c.next && (
        <p className="mt-1.5 text-[0.95rem] text-ink-2">
          {c.next.what === "sehri"
            ? `সাহরি শেষ হতে ${durationBn(c.next.at.getTime() - now.getTime())}`
            : `ইফতার ${durationBn(c.next.at.getTime() - now.getTime())} পর`}
        </p>
      )}
      {c.oddNight !== null && <p className="mt-1.5 text-ink">আজ রাত: {bn(c.oddNight)} রমজানের রাত</p>}
      <PointNote settings={settings} />
      {(c.before > 0 || c.moon) && <MoonLink />}
      {IS_APP && (
        // the app's sehri alarm (phone-cards.tsx AlarmCard), otherwise found only at the end of আমল's notifications
        <Link href="/amal#alarm" className="mt-0.5 flex min-h-12 items-center gap-1 text-[0.95rem] font-medium text-green-2">
          সাহরির অ্যালার্ম <IconChevron size={14} />
        </Link>
      )}
    </section>
  );
}

function useToday(tz: string | undefined): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // the page can stay open across midnight
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, [tz]);
  return now;
}

/** The Ramadan timetable: its 30 days for the user's place, with sehri end and iftar, today marked. */
export function RamadanTimetable() {
  const app = useAppState();
  const s = app?.settings;
  const tz = s?.place?.tz;
  const now = useToday(tz);
  const todayKey = tz ? ymdKey(ymdIn(now, tz)) : "";
  const days = useMemo(() => (s?.place ? ramadanDays(s, ymdIn(now, s.place.tz)) : []), [s, todayKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app || !s) return <div className="min-h-dvh" aria-busy />;
  if (!s.place || !tz || !days.length) {
    return (
      <div className="mx-auto max-w-2xl gutter pt-8 sm:px-6">
        <h1 className="display text-[1.9rem] text-ink">রমজানের সময়সূচি</h1>
        <Link href="/amal#location" className="leaf mt-6 flex items-center justify-between gap-4 p-5">
          <span className="font-semibold">সাহরি ও ইফতারের সময়ের জন্য এলাকা দিন</span>
          <IconChevron />
        </Link>
      </div>
    );
  }
  const adjust = adjustLine(s.adjust);
  return (
    <div className="rise mx-auto max-w-2xl gutter pt-8 pb-10 sm:px-6">
      <h1 className="display text-[1.9rem] text-ink">রমজান {bn(days[0].hijri.year)}</h1>
      <p className="mt-1 flex items-center gap-1.5 text-[0.95rem] text-ink-2">
        <IconPin size={16} /> {s.place.label}
      </p>
      <p className="mt-1 text-[0.95rem] text-ink-3">
        {sourceLine(s)}
        {s.timeSource !== "ifb" && pointLine(s) && (
          <>
            {" · "}
            <Link href="/amal#location" className="link">
              সময়ের উৎস
            </Link>
          </>
        )}
      </p>
      {adjust && <p className="text-[0.95rem] text-ink-3">{adjust}</p>}

      {/* a container: with a large font the date goes under the day of Ramadan, so the four columns fit */}
      <div className="@container">
        <table className="mt-6 w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-rule-strong text-[0.95rem] text-ink-3">
              <th scope="col" className="py-2 pr-2 font-medium">
                রমজান
              </th>
              <th scope="col" className="py-2 pr-2 font-medium @max-2xs:hidden">
                তারিখ
              </th>
              <th scope="col" className="py-2 pr-2 text-right font-medium">
                সাহরি শেষ
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                ইফতার
              </th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => {
              const today = ymdKey(d.ymd) === todayKey;
              const date = (
                <>
                  {BN_WEEKDAYS_SHORT[weekday(d.ymd)]}, {dayMonth(d.ymd, tz)}
                  {/* a space before it, so in a narrow column it can go under the date rather than widen the table */}
                  {today && <span className="text-[0.95rem] text-green">{" "}আজ</span>}
                  {d.ifThirty && <span className="block text-[0.95rem] font-normal text-ink-3">মাস ৩০ দিনের হলে</span>}
                </>
              );
              return (
                <tr key={d.n} aria-current={today ? "date" : undefined} className={`border-b border-rule/70 ${today ? "bg-green-wash font-semibold" : ""}`}>
                  <th scope="row" className={`py-2.5 pr-2 pl-1 text-left font-medium tabular-nums ${today ? "text-green" : "text-ink"}`}>
                    {bn(d.n)}
                    <span className="hidden text-[0.95rem] font-normal text-ink-2 @max-2xs:block">{date}</span>
                  </th>
                  <td className="py-2.5 pr-2 text-[0.95rem] text-ink-2 @max-2xs:hidden">{date}</td>
                  <td className="py-2.5 pr-2 text-right tabular-nums text-ink">{bnTime(d.sehri, tz)}</td>
                  <td className="py-2.5 pr-1 text-right tabular-nums text-ink">{bnTime(d.iftar, tz)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Link href="/amal#location" className="mt-6 flex min-h-12 items-center justify-between gap-3 text-[0.95rem] text-ink-2">
        <span>চাঁদ দেখার ঘোষণার সাথে তারিখ না মিললে হিজরি তারিখ সমন্বয় বদলান</span>
        <IconChevron size={16} className="shrink-0 text-ink-3" />
      </Link>
    </div>
  );
}
