"use client";

/**
 * Android app only: the surah's recitation kept on the phone, for the reciter chosen in the reader, so it
 * plays without internet (the phone's player plays a downloaded ayah before any server). How much it takes
 * before the tap (mobile data is dear: content/recitation-sizes.ts), then progress, cancel, delete, and the
 * space it takes. The download itself is the phone's (SurahDownloads.java): each ayah is written whole or
 * not at all, a failing server gives way to the next, and no network or a full disk stops it with a word on
 * what to do. One download at a time: a tap while another runs says which, with a way to cancel that one.
 */
import { useEffect, useRef, useState } from "react";
import { AYAH_COUNTS, SURAH_NAMES_BN } from "@/content/surah-names";
import { RECITATION_KB } from "@/content/recitation-sizes";
import { bn } from "@/lib/bn";
import { RECITERS, reciterOf, type ReciterId } from "@/lib/recitation";
import { useAppState } from "@/lib/store";
import { IS_APP } from "@/lib/target";
import type { DownloadEvent, DownloadStatus, OtherDownload } from "@/lib/recitation-native";

/** "৪২.৫ MB" (under a megabyte: "০.৪ MB"). */
export function sizeBn(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${bn(mb >= 100 ? Math.round(mb) : mb.toFixed(1))} MB`;
}

/** About how much a surah's recitation by a reciter takes (the server's own per-surah sizes); 0 if not known. */
export function surahBytes(reciter: ReciterId, surah: number): number {
  return (RECITATION_KB[reciter]?.[surah - 1] ?? 0) * 1024;
}

const WHY: Record<NonNullable<DownloadEvent["error"]>, string> = {
  offline: "ইন্টারনেট নেই। সংযোগ চালু করে আবার চেষ্টা করুন।",
  space: "ফোনে জায়গা নেই। কিছু জায়গা খালি করে আবার চেষ্টা করুন।",
  server: "সার্ভার থেকে আনা গেল না। একটু পরে আবার চেষ্টা করুন।",
};

// the label wraps rather than push the page sideways when the phone's text is at its largest
const BTN = "inline-flex min-h-12 max-w-full items-center justify-center gap-2 rounded-full border px-4 py-1.5 text-center text-[0.95rem] leading-snug font-medium transition";

type View = {
  status: DownloadStatus | null;
  running: { done: number; total: number } | null;
  error: DownloadEvent["error"] | null;
  busy: boolean;
  /** Another download that kept this one from starting, while it goes on. */
  other: OtherDownload | null;
};

export function SurahDownload({ surah }: { surah: number }) {
  const app = useAppState();
  const reciter = reciterOf(app?.reciter);
  const total = AYAH_COUNTS[surah - 1] ?? 0;
  const [view, setView] = useState<View>({ status: null, running: null, error: null, busy: false, other: null });
  // the other download, for the events (they come for every download)
  const other = useRef<OtherDownload | null>(null);
  useEffect(() => {
    other.current = view.other;
  }, [view.other]);

  useEffect(() => {
    if (!IS_APP || !total) return;
    let alive = true;
    let off = () => {};
    const refresh = () =>
      import("@/lib/recitation-native")
        .then((m) => m.downloadStatus(reciter, surah, total))
        .then((status) => {
          if (!alive) return;
          setView((v) => ({ ...v, status, running: status?.running ? { done: status.done, total } : null }));
        })
        .catch(() => {});
    void import("@/lib/recitation-native").then((m) => {
      if (!alive) return;
      off = m.onDownload((e) => {
        if (e.surah !== surah || e.reciter !== reciter) {
          // the other one: its progress, or its end (this one can start now)
          const o = other.current;
          if (o && e.surah === o.surah && e.reciter === o.reciter) {
            setView((v) => ({ ...v, other: e.state === "running" ? { reciter: e.reciter, surah: e.surah, done: e.done, total: e.total } : null }));
          }
          return;
        }
        if (e.state === "running") setView((v) => ({ ...v, running: { done: e.done, total: e.total }, error: null }));
        else {
          setView((v) => ({ ...v, running: null, error: e.state === "error" ? (e.error ?? "server") : null }));
          void refresh();
        }
      });
    });
    void refresh();
    return () => {
      alive = false;
      off();
    };
  }, [reciter, surah, total]);

  if (!IS_APP || !view.status) return null;
  const { status, running, error } = view;
  const native = () => import("@/lib/recitation-native");
  const start = async () => {
    setView((v) => ({ ...v, error: null, busy: true }));
    const m = await native();
    const before = AYAH_COUNTS.slice(0, surah - 1).reduce((n, c) => n + c, 0);
    const r = await m.downloadSurah({ reciter, servers: RECITERS[reciter].servers, surah, total, before });
    setView((v) => ({
      ...v,
      busy: false,
      running: r.started ? { done: status.files, total } : null,
      error: r.started ? null : v.error,
      other: r.started ? null : (r.running ?? null),
    }));
  };
  const cancel = () => void native().then((m) => m.cancelDownload(reciter, surah));
  const cancelOther = (o: OtherDownload) => void native().then((m) => m.cancelDownload(o.reciter, o.surah));
  const remove = async () => {
    if (!window.confirm("এই সূরার ডাউনলোড করা তিলাওয়াত মুছে ফেলবেন?")) return;
    const m = await native();
    await m.deleteDownload(reciter, surah);
    setView((v) => ({ ...v, status: { ...status, files: 0, bytes: 0, complete: false, running: false, done: 0 }, running: null }));
    void m.downloadStatus(reciter, surah, total).then((s) => s && setView((v) => ({ ...v, status: s })));
  };
  const who = RECITERS[reciter].name;
  // what is still to come down, about (the whole surah's size less what is on the phone)
  const estimate = surahBytes(reciter, surah);
  const left = estimate > 0 ? Math.max(0, estimate - status.bytes) : 0;

  return (
    <div className="mx-auto mt-4 max-w-sm space-y-2 text-[0.95rem]">
      {running ? (
        <>
          <p className="text-ink-2" role="status">
            ডাউনলোড হচ্ছে · {bn(running.done)}/{bn(running.total)} আয়াত
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-paper-sunk" aria-hidden>
            <div className="h-full rounded-full bg-green transition-[width]" style={{ width: `${Math.round((running.done / Math.max(1, running.total)) * 100)}%` }} />
          </div>
          <button type="button" onClick={cancel} className={`${BTN} border-rule-strong text-ink`}>
            বাতিল
          </button>
        </>
      ) : status.complete ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <p className="text-ink-2">
            ডাউনলোড করা আছে · {sizeBn(status.bytes)}
            <span className="block text-ink-3">{who}, ইন্টারনেট ছাড়াই শোনা যাবে</span>
          </p>
          <button type="button" onClick={() => void remove()} className={`${BTN} border-rule-strong text-ink-2`}>
            মুছুন
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" disabled={view.busy} onClick={() => void start()} className={`${BTN} border-rule-strong text-ink`}>
            {status.files > 0 ? "বাকিটা ডাউনলোড করুন" : "তিলাওয়াত ডাউনলোড করুন"}
          </button>
          {status.files > 0 && (
            <button type="button" onClick={() => void remove()} className={`${BTN} border-rule text-ink-3`}>
              মুছুন
            </button>
          )}
          <p className="w-full text-center text-ink-3">
            {status.files > 0 ? `${bn(status.files)}/${bn(total)} আয়াত আছে · ` : ""}
            {left > 0 ? `${status.files > 0 ? "বাকিটা " : ""}প্রায় ${sizeBn(left)} · ` : ""}
            {who}
          </p>
        </div>
      )}
      {view.other && !running && (
        <div className="rounded-xl bg-paper-sunk px-3.5 py-2.5 text-ink-2" role="status">
          <p>
            আরেকটি ডাউনলোড চলছে: সূরা {SURAH_NAMES_BN[view.other.surah - 1] ?? bn(view.other.surah)}, {RECITERS[reciterOf(view.other.reciter)].name} ·{" "}
            {bn(view.other.done)}/{bn(view.other.total)} আয়াত। সেটি শেষ হলে এটি শুরু করা যাবে।
          </p>
          <button type="button" onClick={() => view.other && cancelOther(view.other)} className={`${BTN} mt-2 border-rule-strong text-ink`}>
            সেটি বাতিল করুন
          </button>
        </div>
      )}
      {error && !running && (
        <p className="rounded-xl bg-madder-wash px-3.5 py-2.5 text-madder" role="alert">
          {WHY[error]}
        </p>
      )}
    </div>
  );
}
