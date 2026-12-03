"use client";

import { useEffect, useRef, useState } from "react";
import type { Occasion, PrayerName } from "@/content/deeds";
import { getAppState, markPrayed, toggleDone, toggleTrack, useAppState, type AppState } from "@/lib/store";
import { dayTimes, timeSettings } from "@/lib/prayer";
import { addDays, parseYmd, ymdIn, ymdKey, type YMD } from "@/lib/time";
import { bn, bnClock } from "@/lib/bn";
import { doneKey, fastSehriAhead, isDone } from "@/lib/schedule";
import { localToday } from "@/lib/pause";
import { PRAYER_BN, PRAYER_BN_OF, TRANSLATIONS, type Settings, type Translation } from "@/lib/settings";
import { IS_APP } from "@/lib/target";
import { IconCheck, IconCopy, IconShare } from "./icons";

const zoneOf = (s: Settings) => s.place?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
const timesOf = (s: Settings, ymd: YMD) =>
  dayTimes(timeSettings(s, s.place!), ymd);

/** A reminder link's `day=YYYY-MM-DD` if it names a real calendar day, else null. */
export function dayParam(v: string | null | undefined): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return ymdKey(addDays(parseYmd(v), 0)) === v ? v : null; // "2027-02-30" is no day
}

/**
 * The day "prayed" on a reminder page marks (contract C1): the reminder's own `day`. A link without one
 * (from version 1.0.9) marks today, or yesterday for Isha before today's Fajr, since Isha's time lasts
 * until Fajr. null when the reminder is for a day still to come: there is nothing to mark yet.
 */
export function markDay(prayer: PrayerName, param: string | null | undefined, settings: Settings, now: Date): string | null {
  const today = ymdIn(now, zoneOf(settings));
  const given = dayParam(param);
  if (given) return given <= ymdKey(today) ? given : null;
  if (prayer === "isha" && settings.place && now < timesOf(settings, today).fajr) return ymdKey(addDays(today, -1));
  return ymdKey(today);
}

/** "" when `day` is the prayer's current day, else the words that name it ("গতকালের ", "৩ ডিসেম্বর তারিখের "). */
export function markDayWords(prayer: PrayerName, day: string, settings: Settings, now: Date): string {
  const current = markDay(prayer, null, settings, now)!;
  if (day >= current) return "";
  // "গতকাল" is the calendar's, as on the home card: before Fajr, last night's Isha is still the current one (no words)
  if (day === ymdKey(addDays(ymdIn(now, zoneOf(settings)), -1))) return "গতকালের ";
  const { y, m, d } = parseYmd(day);
  const date = new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "long", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d));
  return `${date} তারিখের `;
}

/**
 * What "prayed" on a reminder page can do now: the day it marks (markDay), whether that prayer is
 * ticked there, and `early` while its time hasn't come (a reminder opened ahead of it, or a sample).
 * A tick already made can always be taken back.
 */
export function markState(prayer: PrayerName, param: string | null | undefined, app: Pick<AppState, "settings" | "tracks">, now: Date) {
  const s = app.settings;
  const day = markDay(prayer, param, s, now);
  const start = day !== null && s.place ? timesOf(s, parseYmd(day))[prayer] : null;
  const done = day !== null && (app.tracks[day] ?? []).includes(prayer);
  const early = day === null || (!done && start !== null && now < start);
  return { day, start, done, early };
}

/**
 * What "<prayer> আদায় করেছি" on the phone's own reminder (the notification's action, the full-screen
 * view's button) marks when it opens the reminder's link with `mark=1`: the day markState gives, once that
 * prayer's time has come. null: nothing to mark (ticked already: it never unticks; a day or a time still
 * to come).
 */
export function markOnOpen(prayer: PrayerName, param: string | null | undefined, app: Pick<AppState, "settings" | "tracks">, now: Date): string | null {
  const st = markState(prayer, param, app, now);
  return st.day !== null && !st.early && !st.done ? st.day : null;
}

/**
 * "Prayed" on a salah reminder: marks the reminder's own day (markDay), and only once that prayer's time
 * has come. `mark`: the link came with mark=1 (markOnOpen), so it is marked as the page opens.
 */
export function MarkPrayed({ prayer, day, mark = false }: { prayer: PrayerName; day?: string; mark?: boolean }) {
  const app = useAppState();
  if (!app) return null;
  return <MarkPrayedButton app={app} prayer={prayer} param={day} mark={mark} />;
}

function MarkPrayedButton({ app, prayer, param, mark }: { app: AppState; prayer: PrayerName; param?: string; mark: boolean }) {
  const [now, setNow] = useState(() => new Date());
  const { day, start, done, early } = markState(prayer, param, app, now);
  const startMs = start?.getTime() ?? NaN;
  useEffect(() => {
    // look again when the prayer's time comes (to the second), else every half minute (the day can change)
    const wait = startMs - Date.now();
    const t = setTimeout(() => setNow(new Date()), wait > 0 && wait < 30_000 ? wait + 250 : 30_000);
    return () => clearTimeout(t);
  }, [now, startMs]);

  // mark=1: marked once per opening (the store re-arranges the phone's reminders, dropping the follow-up);
  // then the link is the reminder's own again, so going back to it or reloading marks nothing
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!mark) {
      handled.current = null;
      return;
    }
    const opening = `${prayer}|${param ?? ""}`;
    if (handled.current === opening) return;
    handled.current = opening;
    const d = markOnOpen(prayer, param, getAppState(), new Date());
    if (d) void markPrayed(d, prayer);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("mark") !== null) {
        url.searchParams.delete("mark");
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      /* the address can't be changed: the tick is made all the same */
    }
  }, [mark, prayer, param]);

  if (day === null || early) {
    return (
      <button type="button" disabled className="btn btn-quiet w-full !text-ink-3 !opacity-100">
        এখনো {PRAYER_BN_OF[prayer]} সময় হয়নি
      </button>
    );
  }
  const which = markDayWords(prayer, day, app.settings, now);
  return (
    <button
      type="button"
      onClick={() => void toggleTrack(day, prayer)}
      aria-pressed={done}
      className={`btn w-full ${done ? "btn-quiet !border-green !text-green" : "btn-primary"}`}
    >
      {done ? (
        <>
          <IconCheck size={18} strokeWidth={2.2} /> {`${which}${PRAYER_BN[prayer]} আদায় হয়েছে`}
        </>
      ) : (
        `${which}${PRAYER_BN[prayer]} আদায় করেছি`
      )}
    </button>
  );
}

/**
 * The day "আজ করেছি" on a reminder page marks: today where the user lives, except that last night's
 * reminder (its link's `day` is yesterday) opened before today's Fajr marks its own day — the night isn't
 * over, and the new day's reminder of it must still come. Without a place, or a link without a day, today.
 */
export function doneDay(param: string | null | undefined, settings: Settings, now: Date): string {
  const today = localToday(settings, now);
  const given = dayParam(param);
  if (!given || given === today || !settings.place) return today;
  const t = parseYmd(today);
  return given === ymdKey(addDays(t, -1)) && now < timesOf(settings, t).fajr ? given : today;
}

/**
 * "আজ করেছি" on a deed's reminder page (schedule.ts DONE_DEEDS): marks the deed done on the day it is
 * where the user lives (doneDay: last night's, before Fajr, for last night's reminder), so that day's
 * reminders of it still to come are not sent. It says only that. `day`: the reminder link's.
 */
export function DoneToday({ deedId, prayer, day: param }: { deedId: string; prayer?: PrayerName; day?: string }) {
  const app = useAppState();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // the day can change while the page is open
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const key = doneKey({ deedId, prayer });
  if (!app || !key) return null;
  const day = doneDay(param, app.settings, now);
  const done = isDone(app.done, day, { deedId, prayer });
  return (
    <button
      type="button"
      onClick={() => void toggleDone(day, key)}
      aria-pressed={done}
      className={`btn w-full ${done ? "btn-quiet !border-green !text-green" : "btn-primary"}`}
    >
      {done && <IconCheck size={18} strokeWidth={2.2} />} আজ করেছি
    </button>
  );
}

/**
 * On a voluntary fast's reminder page: when sehri ends for that fast while it is still ahead (the evening
 * before, or the night of it), as the home shows it; with the district method or the user's minutes it is
 * before the Fajr the app shows. Nothing at other times, nor for another fast.
 */
export function FastSehri({ occasion }: { occasion: Occasion }) {
  const app = useAppState();
  const [now] = useState(() => new Date());
  const place = app?.settings.place;
  const fast = app && place ? fastSehriAhead(app.settings, now) : null;
  if (!fast || !place || fast.occasion !== occasion) return null;
  return (
    <p className="mt-2 text-[0.95rem] text-ink-2">
      সাহরি শেষ: <span className="font-semibold text-ink tabular-nums">{bnClock(fast.sehri, place.tz)}</span>
    </p>
  );
}

type AyahText = { n: number; ar: string; zakaria: string; taisirul: string; muhiuddin: string; en: string };

/** Quran ayahs in the reader's chosen translation. */
export function AyahTexts({ ayahs, surah }: { ayahs: AyahText[]; surah: number }) {
  const app = useAppState();
  const chosen = app?.settings.translation;
  // a value saved by an older version that isn't a translation reads as the default
  const t: Translation = chosen === "taisirul" || chosen === "muhiuddin" ? chosen : "zakaria";
  const en = app?.settings.showEnglish ?? false;
  return (
    <div className="space-y-6">
      {ayahs.map((a) => (
        <div key={a.n} className="space-y-2">
          <p className="ar-quran" lang="ar">
            {a.ar} <span className="font-sans text-[0.95rem] text-gold">﴿{a.n.toLocaleString("ar-EG")}﴾</span>
          </p>
          <p className="bn-quote">
            <span className="mr-1 align-top text-[0.95rem] text-ink-3">
              {bn(surah)}:{bn(a.n)}
            </span>
            {t === "taisirul" ? a.taisirul : t === "muhiuddin" ? a.muhiuddin : a.zakaria}
          </p>
          {en && <p className="en-text">{a.en}</p>}
        </div>
      ))}
      <p className="text-[0.95rem] text-ink-3">অনুবাদ: {TRANSLATIONS[t].label}</p>
    </div>
  );
}

export function EnglishToggleText({ text }: { text: string | null }) {
  const app = useAppState();
  if (!text || !app?.settings.showEnglish) return null;
  return <p className="en-text mt-4 border-t border-rule pt-4">{text}</p>;
}

/** A small text button, 48px tall so it is easy to tap. */
const PILL = "inline-flex min-h-12 items-center gap-1.5 rounded-full px-3 text-[0.95rem] text-ink-2 transition hover:bg-paper-sunk hover:text-ink";

export function CopyButton({ text, label = "কপি" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={PILL}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? <IconCheck size={15} /> : <IconCopy size={15} />}
      {done ? "কপি হয়েছে" : label}
    </button>
  );
}

/**
 * The share sheet. In the app it is Android's own, with the text alone: the app has no public address
 * to link to. On the web, the browser's, with the page's link; where there is none, it copies.
 */
export function ShareButton({ text, path }: { text: string; path: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async (t: string) => {
    try {
      await navigator.clipboard.writeText(t);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <button
      type="button"
      className={PILL}
      onClick={async () => {
        if (IS_APP) {
          try {
            const { Share } = await import("@capacitor/share");
            await Share.share({ text, dialogTitle: "শেয়ার করুন" });
          } catch (e) {
            // closing the sheet rejects too ("Share canceled"); copy only when there was no sheet
            if (!/cancel|in progress/i.test(e instanceof Error ? e.message : String(e))) await copy(text);
          }
          return;
        }
        const withLink = `${text}\n\n${new URL(path, location.origin).href}`;
        try {
          if (navigator.share) await navigator.share({ text: withLink });
          else await copy(withLink);
        } catch {
          /* dismissed */
        }
      }}
    >
      <IconShare size={15} />
      {copied ? "কপি হয়েছে" : "শেয়ার"}
    </button>
  );
}

/** কপি and শেয়ার for a reminder's passage, in the translation the page shows (`texts`: one per Quran translation). */
export function PassageShare({ texts, citation, path }: { texts: Record<Translation, string>; citation: string; path: string }) {
  const t = useAppState()?.settings.translation;
  const text = t === "taisirul" ? texts.taisirul : t === "muhiuddin" ? texts.muhiuddin : texts.zakaria;
  return (
    <>
      <CopyButton text={`${text}\n— ${citation}`} />
      <ShareButton text={`“${text}”\n— ${citation}`} path={path} />
    </>
  );
}
