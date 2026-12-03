"use client";

/**
 * The khatm plan (/quran/khatm): started by how many days and from which para; then today's paras with where each
 * begins in the reader, every para marked read or taken back, and plainly when the khatm is complete. Its line on
 * the home while a plan goes on, and on the Quran page. No streak, no count of days missed (lib/khatm.ts).
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { endKhatm, markKhatm, startKhatm, useAppState, type AppState } from "@/lib/store";
import {
  KHATM_HREF,
  KHATM_MAX_DAYS,
  PARAS,
  PARA_START,
  endAfter,
  khatmDay,
  khatmLine,
  khatmOf,
  newKhatm,
  ordinalBn,
  paceBn,
  planDays,
  type Khatm,
} from "@/lib/khatm";
import { dateKey } from "@/lib/settings";
import { bn } from "@/lib/bn";
import { quranHref } from "@/lib/hrefs";
import { gregorianLabel } from "@/lib/hijri";
import { parseYmd, ymdIn, ymdKey } from "@/lib/time";
import { ReadLink } from "./quran-reader";
import { IconChevron } from "./icons";

/** Today's date where the user lives ("2026-12-03"), moving on at midnight while the page stays open. */
function useToday(tz: string | undefined): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    const back = () => document.visibilityState === "visible" && setNow(new Date());
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);
  return ymdKey(ymdIn(now, tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone));
}

/** "২ জানুয়ারি ২০২৭" */
function dayLabel(day: string): string {
  const { y, m, d } = parseYmd(day);
  return gregorianLabel(new Date(Date.UTC(y, m - 1, d, 12)), "UTC");
}

export function KhatmPage() {
  const app = useAppState();
  const today = useToday(app?.settings.place?.tz);
  if (!app) return <div className="min-h-dvh" aria-busy />;
  const k = khatmOf(app.khatm);
  return (
    <div className="rise mx-auto max-w-2xl gutter pt-8 pb-10 sm:px-6">
      <h1 className="display text-[1.9rem] text-ink">কুরআন খতম</h1>
      {k ? <Plan k={k} today={today} /> : <Start today={today} />}
    </div>
  );
}

type Length = "30" | "60" | "date";
const LENGTHS: [Length, string][] = [
  ["30", "৩০ দিনে"],
  ["60", "৬০ দিনে"],
  ["date", "তারিখ বেছে নিন"],
];

/** A new plan: in 30 or 60 days or by a date, from para 1 or another. */
function Start({ today }: { today: string }) {
  const [length, setLength] = useState<Length>("30");
  const [date, setDate] = useState(() => endAfter(today, 30));
  const [from, setFrom] = useState(1);
  const last = endAfter(today, KHATM_MAX_DAYS);
  const picked = dateKey(date);
  const end = length === "date" ? (picked && picked >= today && picked <= last ? picked : null) : endAfter(today, Number(length));
  return (
    <form
      className="mt-6 space-y-7"
      onSubmit={(e) => {
        e.preventDefault();
        if (end) startKhatm(newKhatm(today, end, from));
      }}
    >
      <div>
        <h2 id="khatm-length" className="font-semibold text-ink">
          কত দিনে শেষ করবেন?
        </h2>
        <div role="radiogroup" aria-labelledby="khatm-length" className="mt-3 flex flex-wrap gap-2">
          {LENGTHS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={length === id}
              onClick={() => setLength(id)}
              className={`chip ${length === id ? "!border-green !bg-green !text-on-green" : ""}`}
            >
              {label}
            </button>
          ))}
        </div>
        {length === "date" && (
          <label className="mt-4 block">
            <span className="block text-[0.95rem] text-ink-2">যে তারিখের মধ্যে শেষ করবেন</span>
            <input type="date" className="field mt-1.5 max-w-xs" min={today} max={last} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        )}
      </div>

      <div>
        <label htmlFor="khatm-from" className="block font-semibold text-ink">
          কোন পারা থেকে শুরু করবেন?
        </label>
        <select id="khatm-from" className="field mt-3 max-w-xs" value={from} onChange={(e) => setFrom(Number(e.target.value))}>
          {Array.from({ length: PARAS }, (_, i) => i + 1).map((p) => (
            <option key={p} value={p}>
              {ordinalBn(p)} পারা
            </option>
          ))}
        </select>
        {/* otherwise the earlier paras could be taken to come at the end */}
        {from > 1 && <p className="mt-2 text-[0.95rem] text-ink-3">আগের {bn(from - 1)}টি পারা পড়া হয়েছে ধরা হবে।</p>}
      </div>

      <div className="space-y-3">
        {end && <p className="text-ink-2">{paceBn(from, planDays(today, end))}</p>}
        <button type="submit" className="btn btn-primary" disabled={!end}>
          শুরু করুন
        </button>
      </div>
    </form>
  );
}

/** Where a para begins, a link into the reader: "সূরা আল-বাকারা, আয়াত ১৪২ থেকে পড়ুন". */
function ParaStart({ para, title }: { para: number; title: string }) {
  const [surah, ayah] = PARA_START[para - 1];
  return (
    <ReadLink surah={surah} href={quranHref(surah, ayah > 1 ? ayah : undefined)} className="group flex min-h-12 min-w-0 flex-1 basis-[12rem] items-center justify-between gap-3 py-1">
      <span className="min-w-0">
        <span className="block font-semibold text-ink group-hover:text-green">{title}</span>
        <span className="block text-[0.95rem] text-ink-2">
          সূরা {SURAH_NAMES_BN[surah - 1]}, আয়াত {bn(ayah)} থেকে পড়ুন
        </span>
      </span>
      <IconChevron size={18} className="shrink-0 text-ink-3" />
    </ReadLink>
  );
}

function Plan({ k, today }: { k: Khatm; today: string }) {
  const [ending, setEnding] = useState(false);
  const d = khatmDay(k, today);
  const isRead = (p: number) => Boolean(k.read[String(p)]);
  return (
    <>
      <p className="mt-2 text-ink-2" aria-live="polite">
        {bn(d.done)}/{bn(PARAS)} পারা পড়া হয়েছে
      </p>
      {!d.complete && (
        <p className="text-[0.95rem] text-ink-3">
          {paceBn(k.from, planDays(k.start, k.end))}
          {d.ends && ` · ${dayLabel(d.ends)}-এর মধ্যে`}
        </p>
      )}

      {d.complete ? (
        <section className="leaf mt-6 gutter-5 py-5 !shadow-none" aria-labelledby="khatm-done">
          <h2 id="khatm-done" className="display text-[1.5rem] text-green">
            খতম সম্পূর্ণ হয়েছে
          </h2>
          <p className="mt-1 text-ink-2">৩০টি পারাই পড়া হয়েছে।</p>
          <button type="button" className="btn btn-primary mt-4" onClick={() => endKhatm()}>
            আরেকটি খতম শুরু করুন
          </button>
        </section>
      ) : (
        <section className="leaf mt-6 overflow-hidden !shadow-none" aria-labelledby="khatm-today">
          <h2 id="khatm-today" className="eyebrow gutter-5 pt-4">
            আজকের অংশ
          </h2>
          <ul className="mt-2 divide-y divide-rule border-t border-rule">
            {d.today.map((p) => (
              <li key={p} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 gutter-5 py-2">
                <ParaStart para={p} title={`${ordinalBn(p)} পারা`} />
                <button
                  type="button"
                  role="switch"
                  aria-checked={isRead(p)}
                  aria-label={`${ordinalBn(p)} পারা পড়া হয়েছে`}
                  onClick={() => markKhatm(p, !isRead(p), today)}
                  className="ml-auto flex min-h-12 items-center gap-3"
                >
                  <span className="text-[0.95rem] text-ink-2">পড়া হয়েছে</span>
                  <span className="switch" aria-checked={isRead(p)} />
                </button>
              </li>
            ))}
          </ul>
          {!d.left.length && (
            <div className="border-t border-rule gutter-5 py-3">
              <p className="text-ink-2">আজকের অংশ পড়া হয়েছে।</p>
              {d.next && <ParaStart para={d.next} title={`পরের পারা: ${ordinalBn(d.next)}`} />}
            </div>
          )}
        </section>
      )}

      <section className="mt-8" aria-labelledby="khatm-all">
        <h2 id="khatm-all" className="eyebrow">
          সব পারা
        </h2>
        <p className="mt-1 text-[0.95rem] text-ink-3">পড়া হলে পারায় চাপ দিন; ভুল হলে আবার চাপ দিন।</p>
        <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2">
          {Array.from({ length: PARAS }, (_, i) => i + 1).map((p) => (
            <li key={p}>
              <button
                type="button"
                aria-pressed={isRead(p)}
                aria-label={`${ordinalBn(p)} পারা, ${isRead(p) ? "পড়া হয়েছে" : "পড়া হয়নি"}`}
                onClick={() => markKhatm(p, !isRead(p), today)}
                className="chip w-full justify-center"
              >
                পারা {bn(p)}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {!d.complete && (
        <div className="mt-8">
          {ending ? (
            <div className="sunk gutter-5 py-4">
              <p className="text-ink-2">পরিকল্পনা আর পড়া পারার চিহ্ন মুছে যাবে।</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn btn-quiet" onClick={() => endKhatm()}>
                  হ্যাঁ, বন্ধ করুন
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => setEnding(false)}>
                  না
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-quiet" onClick={() => setEnding(true)}>
              পরিকল্পনা বন্ধ করুন
            </button>
          )}
        </div>
      )}
    </>
  );
}

function KhatmRow({ label }: { label: string }) {
  return (
    <Link href={KHATM_HREF} className="leaf flex min-h-14 items-center justify-between gap-4 gutter-5 py-3 !shadow-none transition hover:!border-rule-strong">
      <span className="text-ink-2">{label}</span>
      <IconChevron size={18} className="shrink-0 text-ink-3" />
    </Link>
  );
}

/** The home's quiet line, only while a plan goes on: "খতম: ১২/৩০ পারা · আজ ১৩তম পারা". */
export function KhatmHomeLine({ app, today }: { app: AppState; today: string }) {
  const line = khatmLine(khatmOf(app.khatm), today);
  return line ? <KhatmRow label={line} /> : null;
}

/** On the Quran page: the plan's line while one goes on, else the way to start one. */
export function KhatmQuranRow() {
  const app = useAppState();
  const today = useToday(app?.settings.place?.tz);
  if (!app) return null;
  return (
    <div className="mb-6">
      <KhatmRow label={khatmLine(khatmOf(app.khatm), today) ?? "কুরআন খতমের পরিকল্পনা"} />
    </div>
  );
}
