"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { update, useAppState } from "@/lib/store";
import { bn } from "@/lib/bn";
import { ayahHadithUrl, hadithHref, surahDataUrl } from "@/lib/hrefs";
import { getJson } from "@/lib/app-data";
import { GRADE_CLASS_BN, type GradeClass } from "@/lib/grades";
import { recitationUrls } from "@/lib/recitation";
import { IS_APP } from "@/lib/target";
import { IconBookmark, IconCopy, IconPause, IconPlay, IconScroll, IconCheck } from "./icons";

type Alt = Record<string, string[]>; // field → texts indexed by ayah-1
type Ctx = {
  surah: number;
  alt: Alt;
  playing: number | null;
  /** the ayah being played hasn't started sounding yet */
  loading: boolean;
  play: (ayah: number) => void;
  stop: () => void;
};
const ReaderCtx = createContext<Ctx | null>(null);
const useReader = () => useContext(ReaderCtx)!;

/** How long a server may take to start playing before the next one is tried. */
const STALL_MS = 12_000;
const OFFLINE = "তিলাওয়াত শুনতে ইন্টারনেট লাগবে — সংযোগ চালু করে আবার চাপুন।";
const FAILED = "তিলাওয়াত চালানো যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।";

/** For the rest of the session: the server that last worked, and whether the phone's own player was needed. */
let preferred = 0;
let nativeOnly = false;

export function ReaderProvider({ surah, total, children, observeKey = 0 }: { surah: number; total: number; children: React.ReactNode; observeKey?: number }) {
  const app = useAppState();
  const t = app?.settings.translation ?? "zakaria";
  const en = app?.settings.showEnglish ?? false;
  const [alt, setAlt] = useState<Alt>({});
  const [playing, setPlaying] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  /** Bumped by every play and stop, so the callbacks of an abandoned attempt do nothing. */
  const attempt = useRef(0);
  const advance = useRef<(ayah: number) => void>(() => {});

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

  // a problem message goes away by itself
  useEffect(() => {
    if (!problem) return;
    const timer = setTimeout(() => setProblem(null), 7000);
    return () => clearTimeout(timer);
  }, [problem]);

  const halt = useCallback(() => {
    audio.current?.pause();
    if (IS_APP) void import("@/lib/recitation-native").then((m) => m.stopNative()).catch(() => {});
  }, []);

  const fail = useCallback((id: number) => {
    if (id !== attempt.current) return;
    setPlaying(null);
    setLoading(false);
    setProblem(navigator.onLine === false ? OFFLINE : FAILED);
  }, []);

  /** Android app: the phone's own player, when the web view couldn't play the recitation from any server. */
  const playNatively = useCallback(
    async (ayah: number, urls: string[], id: number) => {
      try {
        const { playNative } = await import("@/lib/recitation-native");
        if (id !== attempt.current) return;
        audio.current?.pause();
        await playNative(urls, id, {
          playing: () => {
            if (id !== attempt.current) return;
            nativeOnly = true;
            setLoading(false);
          },
          ended: () => {
            if (id === attempt.current) advance.current(ayah);
          },
          error: () => fail(id),
        });
      } catch {
        fail(id);
      }
    },
    [fail],
  );

  const play = useCallback(
    (ayah: number) => {
      const id = ++attempt.current;
      setProblem(null);
      if (navigator.onLine === false) {
        halt();
        setPlaying(null);
        setLoading(false);
        setProblem(OFFLINE);
        return;
      }
      setPlaying(ayah);
      setLoading(true);
      const all = recitationUrls(surah, ayah);
      const base = preferred;
      const urls = [...all.slice(base), ...all.slice(0, base)];
      if (nativeOnly) return void playNatively(ayah, urls, id);
      const el = (audio.current ??= new Audio());
      // one server after another until one plays; then the phone's own player (app), or a message
      const tryServer = (i: number) => {
        if (id !== attempt.current) return;
        if (i >= urls.length) {
          if (IS_APP) void playNatively(ayah, urls, id);
          else fail(id);
          return;
        }
        let settled = false;
        const giveUp = () => {
          if (settled || id !== attempt.current) return;
          settled = true;
          clearTimeout(timer);
          tryServer(i + 1);
        };
        const timer = setTimeout(giveUp, STALL_MS);
        el.onplaying = () => {
          if (id !== attempt.current) return;
          settled = true;
          clearTimeout(timer);
          setLoading(false);
          preferred = (base + i) % all.length;
        };
        el.onerror = giveUp;
        el.onended = () => {
          if (id === attempt.current) advance.current(ayah);
        };
        el.src = urls[i];
        el.play().catch((e: unknown) => {
          if ((e as { name?: string } | null)?.name !== "AbortError") giveUp();
        });
      };
      tryServer(0);
    },
    [surah, halt, fail, playNatively],
  );

  // after an ayah, the next one (scrolled into view); after the last, stop
  useEffect(() => {
    advance.current = (ayah: number) => {
      if (ayah < total) {
        play(ayah + 1);
        document.getElementById(String(ayah + 1))?.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        setPlaying(null);
        setLoading(false);
      }
    };
  }, [play, total]);

  const stop = useCallback(() => {
    attempt.current++;
    halt();
    setPlaying(null);
    setLoading(false);
  }, [halt]);

  useEffect(
    () => () => {
      attempt.current++;
      halt();
    },
    [halt],
  );

  return (
    <ReaderCtx.Provider value={{ surah, alt, playing, loading, play, stop }}>
      <div style={{ ["--ar-scale" as string]: app?.settings.arScale ?? 1 }}>{children}</div>
      {problem && (
        <p
          role="status"
          className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md rounded-xl bg-ink px-4 py-3 text-center text-[0.9rem] leading-6 text-paper shadow-lg"
        >
          {problem}
        </p>
      )}
    </ReaderCtx.Provider>
  );
}

/** Spinner for a recitation that is still loading. */
function Loading({ size = 16 }: { size?: number }) {
  return <span className="inline-block animate-spin rounded-full border-2 border-current border-t-transparent" style={{ width: size, height: size }} aria-hidden />;
}

/** The whole surah from its first ayah (each ayah also has its own button). */
export function PlaySurah() {
  const { playing, loading, play, stop } = useReader();
  const on = playing !== null;
  return (
    <button type="button" onClick={() => (on ? stop() : play(1))} className="btn btn-quiet mt-5 !min-h-10 gap-2 !px-5">
      {on ? loading ? <Loading size={17} /> : <IconPause size={17} /> : <IconPlay size={17} />}
      {on ? "তিলাওয়াত থামান" : "পুরো সূরা শুনুন"}
    </button>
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
  const { surah, playing, loading, play, stop } = useReader();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Linked[] | null>(null);
  const [copied, setCopied] = useState(false);
  const key = `q:${surah}:${n}`;
  const marked = app?.bookmarks.includes(key) ?? false;
  const isPlaying = playing === n;

  const toggleHadith = () => {
    setOpen((v) => !v);
    if (!items) {
      getJson<{ items: Linked[] }>(ayahHadithUrl(id))
        .then((d) => setItems(d.items))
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
            {isPlaying ? loading ? <Loading /> : <IconPause size={16} /> : <IconPlay size={16} />}
            <span className="hidden sm:inline">{isPlaying ? (loading ? "লোড হচ্ছে…" : "থামান") : "শুনুন"}</span>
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
