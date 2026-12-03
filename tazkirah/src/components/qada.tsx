"use client";

/**
 * The private make-up (qada) counter: opt-in in আমল, where the user types what was left of each prayer and
 * of the fasts before; one line on the home, with "+১ আদায় করেছি" a tap away. With its switch "টিক না দেওয়া
 * নামাজ নিজে থেকে যোগ হবে" (on unless turned off), a prayer left unticked is added once its day is over
 * (lib/qada-auto.ts): the home says so before Fajr and after, a day the app wasn't opened on is asked about
 * first (the answer can be taken back while the page is open), and each one added can be reviewed and taken
 * back here. No reminder, no linked text.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { PrayerName } from "@/content/deeds";
import { answerQada, putBackQada, qadaMadeUp, setQadaSwitch, takeBackQada, unanswerQada, updateQada, type AppState, type QadaKind, type QadaState } from "@/lib/store";
import { QADA_BN, QADA_KINDS, parseCount, qadaEstimateLine, qadaLine, qadaOf } from "@/lib/qada";
import { qadaAddedDays, qadaAddedLine, qadaAnsweredLine, qadaAsk, qadaAutoHelp, qadaDayBn, type QadaAnswer, type QadaAsk } from "@/lib/qada-auto";
import { PRAYERS, PRAYER_BN } from "@/lib/settings";
import { IS_APP } from "@/lib/target";
import { bn } from "@/lib/bn";
import { IconChevron } from "./icons";
import { useJumpTarget } from "./jump-target";

/** আমল → কাযা হিসাব: off unless turned on. `today`: the date it is where the user lives. */
export function QadaSettings({ app, today }: { app: AppState; today: string }) {
  const q = qadaOf(app.qada);
  const ask = q.on ? qadaAsk(q, app.tracks, today) : null;
  const [answered, setAnswered] = useState<{ answer: QadaAnswer; back: boolean } | null>(null);
  return (
    <div className="leaf gutter py-4 !shadow-none">
      <button
        type="button"
        role="switch"
        aria-checked={q.on}
        onClick={() => setQadaSwitch({ on: !q.on })}
        className="flex min-h-12 w-full items-center justify-between gap-4 text-left"
      >
        <span>
          <span className="block font-medium text-ink">কাযা নামাজ ও রোজার হিসাব রাখুন</span>
          <span className="text-[0.95rem] leading-6 text-ink-3">
            আগের বাকি সংখ্যা নিজে লিখুন; আদায় করলে হোম পেজ থেকে কমান। শুধু এই {IS_APP ? "ফোনে" : "ডিভাইসে"} থাকে।
          </span>
        </span>
        <span className="switch shrink-0" aria-checked={q.on} />
      </button>
      {q.on && (
        <>
          <ul className="mt-3 divide-y divide-rule border-y border-rule">
            {QADA_KINDS.map((k) => (
              <QadaCount key={k} kind={k} value={q.left[k] ?? 0} />
            ))}
          </ul>
          <button
            type="button"
            role="switch"
            aria-checked={q.estimate}
            onClick={() => updateQada((x) => ({ ...x, estimate: !x.estimate }))}
            className="mt-3 flex min-h-12 w-full items-center justify-between gap-4 text-left"
          >
            <span>
              <span className="block font-medium text-ink">আনুমানিক কবে শেষ হবে, তা দেখান</span>
              <span className="text-[0.95rem] leading-6 text-ink-3">যে হারে আদায় করছেন, সেই হারে</span>
            </span>
            <span className="switch shrink-0" aria-checked={q.estimate} />
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={q.auto}
            onClick={() => setQadaSwitch({ auto: !q.auto })}
            className="mt-3 flex min-h-12 w-full items-center justify-between gap-4 border-t border-rule pt-3 text-left"
          >
            <span>
              <span className="block font-medium text-ink">টিক না দেওয়া নামাজ নিজে থেকে যোগ হবে</span>
              <span className="text-[0.95rem] leading-6 text-ink-3">{qadaAutoHelp(q, app.settings.place, today)}</span>
            </span>
            <span className="switch shrink-0" aria-checked={q.auto} />
          </button>
          {ask ? (
            <QadaQuestion ask={ask} focus={answered?.back ?? false} onAnswer={(answer) => setAnswered({ answer, back: false })} className="mt-3 sunk px-4 py-3" />
          ) : (
            answered &&
            !answered.back && <QadaAnswered answer={answered.answer} onBack={() => setAnswered({ ...answered, back: true })} className="mt-3 sunk px-4 py-3" />
          )}
          <QadaAdded q={q} today={today} />
        </>
      )}
    </div>
  );
}

/**
 * The one question about the days the app wasn't opened on (lib/qada-auto.ts qadaAsk), on the home and in
 * আমল: either answer settles those days for good; while the page is open, "ফেরান" takes it back
 * (QadaAnswered). `focus`: it is back after "ফেরান", so the focus comes to it.
 */
function QadaQuestion({ ask, className, focus, onAnswer }: { ask: QadaAsk; className: string; focus: boolean; onAnswer: (a: QadaAnswer) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus) first.current?.focus();
  }, [focus]);
  const answer = (yes: boolean) => {
    const a = answerQada(yes);
    if (a) onAnswer(a);
  };
  return (
    <div role="group" aria-label="কাযার হিসাব" className={className}>
      <p className="text-ink">{ask.text}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button ref={first} type="button" className="btn btn-quiet" onClick={() => answer(true)}>
          যোগ করুন
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => answer(false)}>
          যোগ করবেন না
        </button>
      </div>
    </div>
  );
}

/**
 * In the question's place once it is answered, while the page is open: what the answer did, and "ফেরান",
 * which takes exactly that back and asks again. The focus comes to it from the button that was pressed.
 */
function QadaAnswered({ answer, className, onBack }: { answer: QadaAnswer; className: string; onBack: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  const line = qadaAnsweredLine(answer);
  return (
    <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 ${className}`}>
      <p className="text-ink-2">{line}</p>
      <button
        ref={back}
        type="button"
        className="btn btn-text ml-auto !px-2"
        aria-label={`${line} ফেরান`}
        onClick={() => {
          unanswerQada(answer);
          onBack();
        }}
      >
        ফেরান
      </button>
    </div>
  );
}

/** How many days of the review list show before "আগের দিনগুলোও দেখুন". */
const ADDED_DAYS_SHOWN = 5;

/**
 * "নিজে থেকে যোগ হয়েছে": the prayers the count added, newest day first, each with "বাদ দিন" (one less, and off
 * the list; no tick is given). One taken back stays in its place with "ফেরান" while the page is open; that
 * puts it back as it was (a count the take back found at none stays at none).
 */
function QadaAdded({ q, today }: { q: QadaState; today: string }) {
  // what was taken back here: "day:prayer" → whether its count went down
  const [gone, setGone] = useState<Record<string, boolean>>({});
  const [all, setAll] = useState(false);
  // the days with what is on the list and what was taken back here, each in the day's order
  const byDay = new Map(qadaAddedDays(q));
  for (const g of Object.keys(gone)) {
    const [d, p] = g.split(":") as [string, PrayerName];
    byDay.set(d, [...(byDay.get(d) ?? []), p]);
  }
  const days = [...byDay.keys()].sort().reverse();
  // the home's "দেখুন" comes here ("/amal#qada-added")
  useJumpTarget("qada-added", days.length > 0);
  if (!days.length) return null;
  const shown = all ? days : days.slice(0, ADDED_DAYS_SHOWN);
  return (
    <div id="qada-added" className="mt-3 border-t border-rule pt-3">
      <h3 className="font-semibold text-ink">নিজে থেকে যোগ হয়েছে</h3>
      <p className="text-[0.95rem] leading-6 text-ink-3">পড়ে থাকলে, বা এ নামাজ আপনার ওপর না থাকলে, বাদ দিন।</p>
      <ul className="mt-2 divide-y divide-rule border-y border-rule">
        {shown.map((d) => {
          const date = qadaDayBn(d, today);
          return (
            <li key={d} className="py-1.5">
              <span className="block text-[0.95rem] text-ink-2">{date}</span>
              <ul className="flex flex-col gap-2">
                {PRAYERS.filter((p) => byDay.get(d)!.includes(p)).map((p) => {
                  const key = `${d}:${p}`;
                  const off = Object.prototype.hasOwnProperty.call(gone, key);
                  return (
                    <li key={p} className="flex flex-wrap items-center justify-between gap-x-3">
                      {/* "হিসাব থেকে": what it was taken out of ("নামাজ বাদ দেওয়া" alone reads as a prayer skipped) */}
                      <span className={off ? "text-ink-3" : "font-medium text-ink"}>
                        {PRAYER_BN[p]}
                        {off ? " — হিসাব থেকে বাদ দেওয়া হয়েছে" : ""}
                      </span>
                      <button
                        type="button"
                        className="btn btn-text ml-auto !px-2"
                        aria-label={`${date}, ${PRAYER_BN[p]}: ${off ? "হিসাবে ফেরান" : "হিসাব থেকে বাদ দিন"}`}
                        onClick={() => {
                          if (off) {
                            putBackQada(d, p, gone[key]);
                            setGone((g) => {
                              const next = { ...g };
                              delete next[key];
                              return next;
                            });
                          } else {
                            const lowered = takeBackQada(d, p);
                            setGone((g) => ({ ...g, [key]: lowered }));
                          }
                        }}
                      >
                        {off ? "ফেরান" : "বাদ দিন"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
      {!all && days.length > ADDED_DAYS_SHOWN && (
        <button type="button" className="btn btn-text mt-1 !px-0" onClick={() => setAll(true)}>
          আগের দিনগুলোও দেখুন ({bn(days.length - ADDED_DAYS_SHOWN)} দিন)
        </button>
      )}
    </div>
  );
}

/** One count, typed in Bengali or Latin digits; it is saved as it is typed. */
function QadaCount({ kind, value }: { kind: QadaKind; value: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = `qada-${kind}`;
  return (
    // with a large font on a narrow phone the box goes under its name, never off the screen
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5">
      <label htmlFor={id} className="font-medium text-ink">
        {QADA_BN[kind]}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className="field ml-auto !w-28 !py-1 text-right tabular-nums"
        value={draft ?? bn(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = parseCount(e.target.value);
          if (n !== null) updateQada((q) => ({ ...q, left: { ...q.left, [kind]: n } }));
        }}
        onBlur={() => setDraft(null)}
      />
    </li>
  );
}

/**
 * Home: "কাযা বাকি: ফজর ১২০ · যোহর ১১৮ …", which opens to "+১ আদায় করেছি" for each; the last tap can be
 * taken back. Under it, once the day just over added prayers by itself, which ones, with the way to the
 * review list; and the question about days the app wasn't opened on, while one waits. `today`: the date it
 * is where the user lives (the pace counts by it); `day`: the prayer day (lib/prayer.ts prayerDayOf).
 */
export function QadaHome({ app, today, day }: { app: AppState; today: string; day: string }) {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState<QadaKind | null>(null);
  const [answered, setAnswered] = useState<{ answer: QadaAnswer; back: boolean } | null>(null);
  const q = qadaOf(app.qada);
  const line = q.on ? qadaLine(q) : null;
  const added = q.on ? qadaAddedLine(q, day, today) : null;
  const ask = q.on ? qadaAsk(q, app.tracks, today) : null;
  const done = !ask && answered && !answered.back ? answered.answer : null;
  if (!line && !added && !ask && !done && last === null) return null;
  const estimate = q.estimate ? qadaEstimateLine(q, today) : null;
  const shown = QADA_KINDS.filter((k) => (q.left[k] ?? 0) > 0 || k === last);
  return (
    <section aria-label="কাযা হিসাব" className="leaf overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-12 w-full items-center justify-between gap-3 gutter-5 py-3 text-left transition hover:bg-paper-sunk/60"
      >
        <span>
          <span className="block text-ink-2">{line ?? "কাযা বাকি নেই"}</span>
          {estimate && <span className="block text-[0.95rem] text-ink-3">{estimate}</span>}
        </span>
        <IconChevron size={16} className={`shrink-0 text-ink-3 transition ${open ? "rotate-90" : ""}`} />
      </button>
      {added && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-rule gutter-5 py-2 text-[0.95rem] text-ink-2">
          <span>{added}</span>
          <Link href="/amal#qada-added" className="btn btn-text ml-auto !px-2" aria-label={`${added}: দেখুন`}>
            দেখুন
          </Link>
        </div>
      )}
      {ask && (
        <QadaQuestion
          ask={ask}
          focus={answered?.back ?? false}
          onAnswer={(answer) => setAnswered({ answer, back: false })}
          className="border-t border-rule gutter-5 py-3"
        />
      )}
      {done && <QadaAnswered answer={done} onBack={() => setAnswered({ answer: done, back: true })} className="border-t border-rule gutter-5 py-3" />}
      {open && (
        <ul className="divide-y divide-rule border-t border-rule">
          {shown.map((k) => {
            const left = q.left[k] ?? 0;
            return (
              <li key={k} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 gutter-5 py-1.5">
                <span>
                  <span className="font-medium text-ink">{QADA_BN[k]}</span>{" "}
                  <span className="text-ink-2 tabular-nums" aria-live="polite">
                    {bn(left)}
                  </span>
                </span>
                <span className="ml-auto flex items-center gap-2">
                  {last === k && (
                    <button
                      type="button"
                      className="btn btn-text !px-2"
                      onClick={() => {
                        qadaMadeUp(k, today, -1);
                        setLast(null);
                      }}
                    >
                      ফেরান
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-quiet !px-3"
                    disabled={left <= 0}
                    aria-label={`${QADA_BN[k]}: +১ আদায় করেছি`}
                    onClick={() => {
                      qadaMadeUp(k, today, 1);
                      setLast(k);
                    }}
                  >
                    +১ আদায় করেছি
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
