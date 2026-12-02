"use client";

/**
 * The private make-up (qada) counter: opt-in in আমল, where the user types what is left of each prayer and
 * of the fasts; one line on the home, with "+১ আদায় করেছি" a tap away. No reminder, no linked text, and
 * no number the user didn't type or tap (lib/qada.ts).
 */
import { useState } from "react";
import { qadaMadeUp, updateQada, type AppState, type QadaKind } from "@/lib/store";
import { QADA_BN, QADA_KINDS, parseCount, qadaEstimateLine, qadaLine, qadaOf } from "@/lib/qada";
import { IS_APP } from "@/lib/target";
import { bn } from "@/lib/bn";
import { IconChevron } from "./icons";

/** আমল → কাযা হিসাব: off unless turned on. */
export function QadaSettings({ app }: { app: AppState }) {
  const q = qadaOf(app.qada);
  return (
    <div className="leaf p-4 !shadow-none">
      <button
        type="button"
        role="switch"
        aria-checked={q.on}
        onClick={() => updateQada((x) => ({ ...x, on: !x.on }))}
        className="flex min-h-11 w-full items-center justify-between gap-4 text-left"
      >
        <span>
          <span className="block font-medium text-ink">কাযা নামাজ ও রোজার হিসাব রাখুন</span>
          <span className="text-[0.85rem] leading-6 text-ink-3">
            সংখ্যা নিজে লিখুন; আদায় করলে হোম পেজ থেকে কমান। শুধু এই {IS_APP ? "ফোনে" : "ডিভাইসে"} থাকে।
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
            className="mt-3 flex min-h-11 w-full items-center justify-between gap-4 text-left"
          >
            <span>
              <span className="block font-medium text-ink">আনুমানিক কবে শেষ হবে, তা দেখান</span>
              <span className="text-[0.85rem] leading-6 text-ink-3">যে হারে আদায় করছেন, সেই হারে</span>
            </span>
            <span className="switch shrink-0" aria-checked={q.estimate} />
          </button>
        </>
      )}
    </div>
  );
}

/** One count, typed in Bengali or Latin digits; it is saved as it is typed. */
function QadaCount({ kind, value }: { kind: QadaKind; value: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = `qada-${kind}`;
  return (
    <li className="flex items-center justify-between gap-3 py-1.5">
      <label htmlFor={id} className="font-medium text-ink">
        {QADA_BN[kind]}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        className="field !min-h-11 !w-28 !py-1 text-right tabular-nums"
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
 * taken back. `today`: the date it is where the user lives (the pace counts by it).
 */
export function QadaHome({ app, today }: { app: AppState; today: string }) {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState<QadaKind | null>(null);
  const q = qadaOf(app.qada);
  const line = q.on ? qadaLine(q) : null;
  if (!line && last === null) return null;
  const estimate = q.estimate ? qadaEstimateLine(q, today) : null;
  const shown = QADA_KINDS.filter((k) => (q.left[k] ?? 0) > 0 || k === last);
  return (
    <section aria-label="কাযা হিসাব" className="leaf overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-12 w-full items-center justify-between gap-3 px-5 py-3 text-left transition hover:bg-paper-sunk/60"
      >
        <span>
          <span className="block text-[0.92rem] text-ink-2">{line ?? "কাযা বাকি নেই"}</span>
          {estimate && <span className="block text-[0.82rem] text-ink-3">{estimate}</span>}
        </span>
        <IconChevron size={16} className={`shrink-0 text-ink-3 transition ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ul className="divide-y divide-rule border-t border-rule">
          {shown.map((k) => {
            const left = q.left[k] ?? 0;
            return (
              <li key={k} className="flex items-center justify-between gap-3 px-5 py-1.5">
                <span>
                  <span className="font-medium text-ink">{QADA_BN[k]}</span>{" "}
                  <span className="text-ink-2 tabular-nums" aria-live="polite">
                    {bn(left)}
                  </span>
                </span>
                <span className="flex items-center gap-1">
                  {last === k && (
                    <button
                      type="button"
                      className="btn btn-text !min-h-11 !px-2 text-[0.85rem]"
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
                    className="btn btn-quiet !min-h-11 !px-3 !text-[0.86rem]"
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
