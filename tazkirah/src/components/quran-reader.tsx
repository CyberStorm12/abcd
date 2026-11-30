"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { update, useAppState } from "@/lib/store";
import { bn } from "@/lib/bn";
import { ayahHadithUrl, hadithHref, surahDataUrl } from "@/lib/hrefs";
import { getJson } from "@/lib/app-data";
import { GRADE_CLASS_BN, type GradeClass } from "@/lib/grades";
import { IconBookmark, IconCopy, IconPause, IconPlay, IconScroll, IconCheck } from "./icons";

type Alt = Record<string, string[]>; // field → texts indexed by ayah-1
type Ctx = {
  surah: number;
  alt: Alt;
  playing: number | null;
  play: (ayah: number) => void;
  stop: () => void;
};
const ReaderCtx = createContext<Ctx | null>(null);
const useReader = () => useContext(ReaderCtx)!;

const pad = (n: number) => String(n).padStart(3, "0");
const audioUrl = (s: number, a: number) => `https://everyayah.com/data/Alafasy_128kbps/${pad(s)}${pad(a)}.mp3`;

export function ReaderProvider({ surah, total, children, observeKey = 0 }: { surah: number; total: number; children: React.ReactNode; observeKey?: number }) {
  const app = useAppState();
  const t = app?.settings.translation ?? "zakaria";
  const en = app?.settings.showEnglish ?? false;
  const [alt, setAlt] = useState<Alt>({});
  const [playing, setPlaying] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  // fetch only what the default HTML doesn't already contain
  useEffect(() => {
    const need = [t !== "zakaria" ? t : null, en ? "en" : null].filter((f): f is string => Boolean(f) && !alt[f!]);
    if (!need.length) return;
    getJson<Alt>(surahDataUrl(surah, need))
      .then((d) => setAlt((prev) => ({ ...prev, ...d })))
      .catch(() => {});
  }, [t, en, surah]); // eslint-disable-line react-hooks/exhaustive-deps

  // remember reading position
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-ayah]"));
    let timer: ReturnType<typeof setTimeout>;
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (!top) return;
        const ayah = Number(top.target.getAttribute("data-ayah"));
        clearTimeout(timer);
        timer = setTimeout(() => update((s) => ({ ...s, lastRead: { surah, ayah } })), 800);
      },
      { rootMargin: "-20% 0px -60% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      clearTimeout(timer);
    };
  }, [surah, observeKey]);

  const stop = useCallback(() => {
    audio.current?.pause();
    setPlaying(null);
  }, []);

  const play = useCallback(
    (ayah: number) => {
      if (!audio.current) audio.current = new Audio();
      const el = audio.current;
      el.src = audioUrl(surah, ayah);
      el.onended = () => {
        if (ayah < total) {
          play(ayah + 1);
          document.getElementById(String(ayah + 1))?.scrollIntoView({ behavior: "smooth", block: "center" });
        } else setPlaying(null);
      };
      el.onerror = () => setPlaying(null);
      void el.play().catch(() => setPlaying(null));
      setPlaying(ayah);
    },
    [surah, total],
  );

  useEffect(() => () => audio.current?.pause(), []);

  return (
    <ReaderCtx.Provider value={{ surah, alt, playing, play, stop }}>
      <div style={{ ["--ar-scale" as string]: app?.settings.arScale ?? 1 }}>{children}</div>
    </ReaderCtx.Provider>
  );
}

/** Translation line: server-rendered Zakaria text, swapped if the reader chose another. */
export function AyahTr({ n, children }: { n: number; children: React.ReactNode }) {
  const app = useAppState();
  const { alt } = useReader();
  const t = app?.settings.translation ?? "zakaria";
  const text = t !== "zakaria" ? alt[t]?.[n - 1] : null;
  const en = app?.settings.showEnglish ? alt.en?.[n - 1] : null;
  return (
    <>
      <p className="bn-text">{text ?? children}</p>
      {en && <p className="en-text mt-2">{en}</p>}
    </>
  );
}

type Linked = { collection: string; ref: string; citation: string; grade: GradeClass; coverage: number; bn: string | null; en: string | null };

export function AyahActions({ n, id, arabic, linkCount, lead }: { n: number; id: number; arabic: string; linkCount: number; lead?: React.ReactNode }) {
  const app = useAppState();
  const { surah, playing, play, stop } = useReader();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Linked[] | null>(null);
  const [copied, setCopied] = useState(false);
  const key = `q:${surah}:${n}`;
  const marked = app?.bookmarks.includes(key) ?? false;
  const isPlaying = playing === n;

  const toggleHadith = () => {
    setOpen((v) => !v);
    if (!items) {
      fetch(ayahHadithUrl(id))
        .then((r) => r.json())
        .then((d: { items: Linked[] }) => setItems(d.items))
        .catch(() => setItems([]));
    }
  };

  const copy = async () => {
    const tr = document.querySelector(`[data-ayah="${n}"] .bn-text`)?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(`${arabic}\n\n${tr}\n— সূরা ${surah}:${n}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* blocked */
    }
  };

  const btn = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[0.8rem] font-medium text-ink-3 transition hover:bg-paper-sunk hover:text-ink";
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between gap-3">
        {lead}
        <div className="flex flex-wrap items-center justify-end gap-0.5">
          <button type="button" className={`${btn} ${isPlaying ? "!text-green" : ""}`} onClick={() => (isPlaying ? stop() : play(n))} aria-label={isPlaying ? "থামান" : "তিলাওয়াত শুনুন"}>
            {isPlaying ? <IconPause size={16} /> : <IconPlay size={16} />}
            <span className="hidden sm:inline">{isPlaying ? "থামান" : "শুনুন"}</span>
          </button>
          {linkCount > 0 && (
            <button type="button" className={`${btn} ${open ? "!bg-green-wash !text-green" : ""}`} onClick={toggleHadith} aria-expanded={open}>
              <IconScroll size={16} />
              হাদিসে উদ্ধৃত · {bn(linkCount)}
            </button>
          )}
          <button
            type="button"
            className={`${btn} ${marked ? "!text-green" : ""}`}
            aria-pressed={marked}
            aria-label="বুকমার্ক"
            onClick={() => update((s) => ({ ...s, bookmarks: marked ? s.bookmarks.filter((b) => b !== key) : [...s.bookmarks, key] }))}
          >
            <IconBookmark size={16} filled={marked} />
          </button>
          <button type="button" className={btn} onClick={copy} aria-label="কপি">
            {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
          </button>
        </div>
      </div>
      {open && (
        <div className="mt-3 rounded-xl border border-rule bg-paper-sunk/60 p-4">
          <p className="text-[0.8rem] text-ink-3">
            যেসব হাদিসের আরবি পাঠে এই আয়াতের শব্দাবলি হুবহু এসেছে (স্বয়ংক্রিয়ভাবে মিলিয়ে বের করা; ব্যাখ্যা নয়):
          </p>
          {!items ? (
            <p className="mt-3 text-ink-3">…</p>
          ) : (
            <ul className="mt-3 space-y-4">
              {items.map((h) => (
                <li key={`${h.collection}:${h.ref}`} className="border-t border-rule pt-3 first:border-0 first:pt-0">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <Link href={hadithHref(h.collection, h.ref)} className="font-semibold text-green-2 hover:underline">
                      {h.citation}
                    </Link>
                    <span className={`rounded-full px-2 py-0.5 text-[0.7rem] font-semibold ${h.grade === "sahih" || h.grade === "hasan" ? "bg-green-wash text-green" : h.grade === "daif" ? "bg-madder-wash text-madder" : "bg-leaf text-ink-3"}`}>
                      {GRADE_CLASS_BN[h.grade]}
                    </span>
                  </div>
                  <p className={`line-clamp-4 ${h.bn ? "bn-text !text-[0.97rem]" : "en-text"}`}>{h.bn ?? h.en}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
