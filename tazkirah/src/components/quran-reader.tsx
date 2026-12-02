"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getAppState, update, updateSettings, useAppState } from "@/lib/store";
import { bn } from "@/lib/bn";
import { citeBn } from "@/lib/citation";
import { ayahHadithUrl, hadithHref, surahDataUrl } from "@/lib/hrefs";
import { getJson } from "@/lib/app-data";
import { GRADE_CLASS_BN, type GradeClass } from "@/lib/grades";
import { recitationUrls } from "@/lib/recitation";
import { TRANSLATIONS, type Settings, type Translation } from "@/lib/settings";
import { IS_APP } from "@/lib/target";
import { IconBookmark, IconCheck, IconClose, IconCopy, IconPause, IconPlay, IconScroll, IconSound, IconText } from "./icons";

type Alt = Record<string, string[]>; // field → texts indexed by ayah-1

/** What the ayah texts show. Changes only with the reading settings, or when a translation arrives. */
type Text = { alt: Alt; t: Translation; en: boolean };
const TextCtx = createContext<Text>({ alt: {}, t: "zakaria", en: false });

type Ctx = {
  surah: number;
  playing: number | null;
  /** the ayah being played hasn't started sounding yet */
  loading: boolean;
  play: (ayah: number) => void;
  stop: () => void;
  bookmarks: string[];
  /** A short message at the bottom of the screen. */
  say: (text: string) => void;
  /** Applies a change that reflows the page, keeping the ayah being read where it is on screen. */
  keepPlace: (change: () => void) => void;
};
const ReaderCtx = createContext<Ctx | null>(null);
const useReader = () => useContext(ReaderCtx)!;

/** How long a server may take to start playing before the next one is tried. */
const STALL_MS = 12_000;
const OFFLINE = "তিলাওয়াত শুনতে ইন্টারনেট লাগবে। সংযোগ চালু করে আবার চাপুন।";
const FAILED = "তিলাওয়াত চালানো যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।";
const NO_MARKS: string[] = [];
/** Set in history.state once this entry's #ayah has had its jump: Back, Forward and reload keep the place instead. */
const ARRIVED = "tzAyahJump";
const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "]);

/** For the rest of the session: the server that last worked, and whether the phone's own player was needed. */
let preferred = 0;
let nativeOnly = false;

/** The Bengali translation shown for ayah n: the chosen one once it has loaded, until then Zakaria's (in the page). */
export function shownTranslation(alt: Alt, t: Translation, n: number, zakaria: string): string {
  return (t !== "zakaria" ? alt[t]?.[n - 1] : undefined) ?? zakaria;
}

/** The translation the page is showing, for its credit line. */
export function shownTranslator(alt: Alt, t: Translation): Translation {
  return t !== "zakaria" && alt[t] ? t : "zakaria";
}

/** What the copy button puts on the clipboard. */
export function ayahCopyText(arabic: string, translation: string, surah: number, n: number): string {
  return `${arabic}\n\n${translation}\n— ${citeBn(`q:${surah}:${n}`)}`;
}

/** "#142" → 142, if the surah has that ayah. */
export function hashAyah(hash: string, total: number): number | null {
  const m = /^#(\d{1,3})$/.exec(hash);
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= total ? n : null;
}

/** The ayah being read: the first whose bottom edge is below `line` (bottoms grow down the list); past the end, the last. */
export function readingIndex(count: number, bottomOf: (i: number) => number, line: number): number {
  let lo = 0;
  let hi = count - 1;
  let hit = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bottomOf(mid) > line) {
      hit = mid;
      hi = mid - 1;
    } else lo = mid + 1;
  }
  return hit;
}

/** Set by the links that open a surah to read it: the surah list, পারা, continue, next and previous surah. */
let readIntent: { surah: number; at: number } | null = null;

export function willRead(surah: number) {
  readIntent = { surah, at: Date.now() };
}

/** Whether this surah was opened to be read. A search, a reminder or another link to an ayah isn't reading yet. */
export function takeReadIntent(surah: number, now = Date.now()): boolean {
  const ok = readIntent !== null && readIntent.surah === surah && now - readIntent.at < 30_000;
  readIntent = null;
  return ok;
}

/** A link that opens a surah for reading: the saved reading place moves to where it lands. */
export function ReadLink({ surah, href, className, children }: { surah: number; href: string; className?: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={className} onClick={() => willRead(surah)}>
      {children}
    </Link>
  );
}

/** Where a jump puts an ayah: just under the app's header (the page's scroll-padding-top). */
function readingTop(): number {
  const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  if (pad > 0) return pad;
  return document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
}

/** The ayah being read. One with only its bottom padding left below the header is done. */
function ayahAtTop(els: HTMLElement[]): HTMLElement | null {
  // nothing for a page that is gone or hidden (its ayahs would all measure 0)
  if (!els.length || !els[0].isConnected || !els[0].getClientRects().length) return null;
  const line = readingTop() + 32;
  return els[readingIndex(els.length, (i) => els[i].getBoundingClientRect().bottom, line)];
}

/** An ayah to the middle of the screen, or to the top if it's too tall for that. */
function bringIntoView(el: HTMLElement) {
  const behavior: ScrollBehavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  el.scrollIntoView({ behavior, block: el.offsetHeight > innerHeight * 0.6 ? "start" : "center" });
}

export function ReaderProvider({ surah, total, children, observeKey = 0 }: { surah: number; total: number; children: React.ReactNode; observeKey?: number }) {
  const app = useAppState();
  const t = app?.settings.translation ?? "zakaria";
  const en = app?.settings.showEnglish ?? false;
  const arScale = app?.settings.arScale ?? 1;
  const saved = app?.bookmarks;
  const bookmarks = Array.isArray(saved) ? saved : NO_MARKS;
  const [alt, setAlt] = useState<Alt>({});
  const [playing, setPlaying] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; ms: number } | null>(null);
  /** The playing ayah, while it is off screen. */
  const [away, setAway] = useState<number | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  /** Bumped by every play and stop, so the callbacks of an abandoned attempt do nothing. */
  const attempt = useRef(0);
  const advance = useRef<(ayah: number) => void>(() => {});
  const wrap = useRef<HTMLDivElement>(null);
  /** The ayahs on the page, in order. */
  const ayahEls = useRef<HTMLElement[]>([]);
  // The saved reading place moves only while the reader reads: the surah was opened to be read (see
  // ReadLink), or they scrolled 3+ ayahs by hand, or they listen on. A jump to an ayah alone never moves it.
  const [openedToRead] = useState(() => takeReadIntent(surah));
  const engaged = useRef(openedToRead);
  /** Scrolled by hand (touch, wheel, keys) since arriving, and the ayah that started from. */
  const byHand = useRef(false);
  const startAyah = useRef<number | null>(null);
  const arrived = useRef(false);
  /** An ayah held in place while a reading-settings change reflows the page. */
  const pin = useRef<{ ayah: number; top: number; until: number } | null>(null);

  // fetch only what the default HTML doesn't already contain
  useEffect(() => {
    const need = [t !== "zakaria" ? t : null, en ? "en" : null].filter((f): f is string => Boolean(f) && !alt[f!]);
    if (!need.length) return;
    getJson<Alt>(surahDataUrl(surah, need))
      .then((d) => setAlt((prev) => ({ ...prev, ...d })))
      .catch(() => {});
  }, [t, en, surah]); // eslint-disable-line react-hooks/exhaustive-deps

  const savePlace = useCallback(
    (ayah: number) => {
      const last = getAppState().lastRead;
      if (last?.surah === surah && last.ayah === ayah) return;
      update((s) => ({ ...s, lastRead: { surah, ayah } }));
    },
    [surah],
  );

  // find the ayahs (the app's arrive after the first render); the first time, go to the link's #ayah
  useEffect(() => {
    ayahEls.current = Array.from(wrap.current?.querySelectorAll<HTMLElement>("[data-ayah]") ?? []);
    if (arrived.current || !ayahEls.current.length) return;
    arrived.current = true;
    const target = hashAyah(location.hash, total);
    const state: Record<string, unknown> = history.state ?? {};
    const again = state[ARRIVED] === true; // Back, Forward or reload: the browser puts back the place
    try {
      // drop the #ayah: on Back or Forward the browser would jump to it over the place being restored
      history.replaceState({ ...state, [ARRIVED]: true }, "", location.pathname + location.search);
    } catch {
      /* history unavailable */
    }
    if (openedToRead) savePlace(target ?? 1);
    if (target === null || again) return;
    const jump = () => document.getElementById(String(target))?.scrollIntoView({ block: "start" });
    if (IS_APP) jump(); // the app's ayahs arrive after the browser's own #ayah jump
    byHand.current = false;
    startAyah.current = null;
    // a font arriving late shifts the ayah: put it back, unless the reader has scrolled since
    let live = true;
    void document.fonts?.ready.then(() => {
      const el = document.getElementById(String(target));
      if (!live || byHand.current || !el) return;
      const off = Math.abs(el.getBoundingClientRect().top - readingTop());
      if (off > 2 && off < 400) jump();
    });
    return () => {
      live = false;
    };
  }, [observeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // the reading place: where scrolling by hand comes to rest
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      timer = undefined;
      const el = ayahAtTop(ayahEls.current);
      // a page opened to read saves wherever it comes to rest (Tab, a screen reader, the scrollbar too);
      // one opened at a linked ayah only once the reader has scrolled three ayahs by hand
      if (!el || !(byHand.current || engaged.current)) return;
      const ayah = Number(el.dataset.ayah);
      if (byHand.current) {
        if (startAyah.current === null) startAyah.current = ayah;
        if (Math.abs(ayah - startAyah.current) >= 3) engaged.current = true;
      }
      if (engaged.current) savePlace(ayah);
    };
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, 400);
    };
    // a tap (on a link, say), Back or leaving the app: save what is pending while the page is still there
    const flush = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      settle();
    };
    const hand = (e?: Event) => {
      // the reader moved on: a translation that arrives late no longer pulls them back (touches in the sheet keep it)
      if (!(e?.target instanceof Element && e.target.closest("dialog"))) pin.current = null;
      if (byHand.current) return;
      byHand.current = true;
      const el = ayahAtTop(ayahEls.current);
      startAyah.current = el ? Number(el.dataset.ayah) : null;
    };
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && e.target.closest("input, select, textarea, dialog, [contenteditable]");
      if (SCROLL_KEYS.has(e.key) && !typing) hand();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("touchmove", hand, { passive: true });
    window.addEventListener("wheel", hand, { passive: true });
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", flush, true);
    window.addEventListener("popstate", flush, true);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      flush();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("touchmove", hand);
      window.removeEventListener("wheel", hand);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", flush, true);
      window.removeEventListener("popstate", flush, true);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [savePlace]);

  // a message goes away by itself
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), message.ms);
    return () => clearTimeout(timer);
  }, [message]);

  const say = useCallback((text: string) => setMessage({ text, ms: 3500 }), []);

  const keepPlace = useCallback((change: () => void) => {
    const el = ayahAtTop(ayahEls.current);
    pin.current = el ? { ayah: Number(el.dataset.ayah), top: el.getBoundingClientRect().top, until: Date.now() + 4000 } : null;
    change();
  }, []);

  // after a reading-settings change has reflowed the page (and when the translation it chose arrives), the held ayah goes back where it was
  useLayoutEffect(() => {
    const p = pin.current;
    if (!p) return;
    if (Date.now() > p.until) {
      pin.current = null;
      return;
    }
    const el = document.getElementById(String(p.ayah));
    if (el) window.scrollBy(0, el.getBoundingClientRect().top - p.top);
  }, [alt, t, en, arScale]);

  const halt = useCallback(() => {
    audio.current?.pause();
    if (IS_APP) void import("@/lib/recitation-native").then((m) => m.stopNative()).catch(() => {});
  }, []);

  const fail = useCallback((id: number) => {
    if (id !== attempt.current) return;
    setPlaying(null);
    setLoading(false);
    setMessage({ text: navigator.onLine === false ? OFFLINE : FAILED, ms: 7000 });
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
          // a call or another app took the sound: stop quietly, it isn't a fault
          stopped: () => {
            if (id !== attempt.current) return;
            attempt.current++;
            setPlaying(null);
            setLoading(false);
          },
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
      engaged.current = true; // listening is reading
      setMessage((m) => (m && (m.text === OFFLINE || m.text === FAILED) ? null : m));
      if (navigator.onLine === false) {
        halt();
        setPlaying(null);
        setLoading(false);
        setMessage({ text: OFFLINE, ms: 7000 });
        return;
      }
      setPlaying(ayah);
      setLoading(true);
      const all = recitationUrls(surah, ayah);
      const base = preferred;
      const urls = [...all.slice(base), ...all.slice(0, base)];
      // the phone's player replaces its own ayah (and keeps hold of the audio between ayahs)
      if (nativeOnly) return void playNatively(ayah, urls, id);
      // the web view plays this one; the phone's player may still be starting an earlier ayah
      if (IS_APP) void import("@/lib/recitation-native").then((m) => m.stopNative()).catch(() => {});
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

  // after an ayah, the next one; after the last, stop. The page follows only a reader who is watching
  // the recitation, not one who has scrolled away from it.
  useEffect(() => {
    advance.current = (ayah: number) => {
      if (ayah >= total) {
        setPlaying(null);
        setLoading(false);
        return;
      }
      const done = document.getElementById(String(ayah))?.getBoundingClientRect();
      const watching = !!done && done.bottom > readingTop() && done.top < innerHeight;
      play(ayah + 1);
      const next = document.getElementById(String(ayah + 1));
      if (!watching || !next) return;
      bringIntoView(next);
      savePlace(ayah + 1);
    };
  }, [play, total, savePlace]);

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

  // while the playing ayah is off screen, a small bar offers to go to it or stop
  useEffect(() => {
    if (playing === null) return;
    const el = document.getElementById(String(playing));
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setAway(e.isIntersecting ? null : playing), { rootMargin: "-64px 0px -80px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [playing]);

  const goToPlaying = () => {
    const el = playing === null ? null : document.getElementById(String(playing));
    if (el) bringIntoView(el);
  };

  const text = useMemo<Text>(() => ({ alt, t, en }), [alt, t, en]);
  const ctx = useMemo<Ctx>(
    () => ({ surah, playing, loading, play, stop, bookmarks, say, keepPlace }),
    [surah, playing, loading, play, stop, bookmarks, say, keepPlace],
  );

  return (
    <TextCtx.Provider value={text}>
      <ReaderCtx.Provider value={ctx}>
        {/* the size changes in the same commit as the layout effect that holds the reader's place; until the
            saved settings are known, the page's own pre-painted size applies */}
        <div ref={wrap} style={app ? { ["--ar-scale" as string]: arScale } : undefined}>
          {children}
        </div>
        <div className="pointer-events-none fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md space-y-2 lg:bottom-6">
          <p
            role="status"
            className={message ? "pointer-events-auto rounded-xl bg-ink px-4 py-3 text-center text-[0.9rem] leading-6 text-paper shadow-lg" : "sr-only"}
          >
            {message?.text}
          </p>
          {playing !== null && away === playing && (
            <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-rule bg-leaf py-1 pr-1 pl-4 shadow-lg">
              <span className="text-green">{loading ? <Loading size={16} /> : <IconSound size={18} />}</span>
              <span className="ml-1.5 flex-1 text-[0.92rem] font-medium text-ink">আয়াত {bn(playing)}</span>
              <button type="button" onClick={goToPlaying} className="btn btn-text !min-h-11">
                সেখানে যান
              </button>
              <button type="button" onClick={stop} className="btn btn-text !min-h-11 !text-ink">
                থামান
              </button>
            </div>
          )}
        </div>
      </ReaderCtx.Provider>
    </TextCtx.Provider>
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

/** The Bengali translation of ayah n as the page shows it (zakaria: the text in the page). */
function useTranslation(n: number, zakaria: string): string {
  const { alt, t } = useContext(TextCtx);
  return shownTranslation(alt, t, n, zakaria);
}

/** Translation line: Zakaria's text from the page, swapped once the translation the reader chose has loaded. */
export function AyahTr({ n, children }: { n: number; children: string }) {
  const { alt, en } = useContext(TextCtx);
  const text = useTranslation(n, children);
  const english = en ? alt.en?.[n - 1] : null;
  return (
    <>
      <p className="bn-text">{text}</p>
      {english && (
        <p className="en-text mt-2" lang="en">
          {english}
        </p>
      )}
    </>
  );
}

/** Names the translation on screen (the chosen one only once it has loaded) and the English, if shown. */
export function TranslationCredit() {
  const { alt, t, en } = useContext(TextCtx);
  const shown = TRANSLATIONS[shownTranslator(alt, t)];
  return (
    <>
      অনুবাদ: {shown.label} ({shown.by}){en && alt.en ? " · ইংরেজি: Saheeh International" : ""}
    </>
  );
}

/** `ar` (an excerpt around the quoted words) only for a narration with no Bengali or English text. */
type Linked = { collection: string; ref: string; citation: string; grade: GradeClass; coverage: number; bn: string | null; en: string | null; ar?: string | null };

export function AyahActions({ n, id, arabic, tr, linkCount, lead }: { n: number; id: number; arabic: string; tr: string; linkCount: number; lead?: React.ReactNode }) {
  const { surah, playing, loading, play, stop, bookmarks, say } = useReader();
  const shown = useTranslation(n, tr);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Linked[] | null>(null);
  const [copied, setCopied] = useState(false);
  const key = `q:${surah}:${n}`;
  const marked = bookmarks.includes(key);
  const isPlaying = playing === n;

  const toggleHadith = () => {
    const opening = !open;
    setOpen(opening);
    // load once; after a failure, again on the next opening
    if (opening && !items?.length) {
      setItems(null);
      getJson<{ items: Linked[] }>(ayahHadithUrl(id))
        .then((d) => setItems(Array.isArray(d.items) ? d.items : []))
        .catch(() => setItems([]));
    }
  };

  const toggleMark = () => {
    let added = false;
    update((s) => {
      const list = Array.isArray(s.bookmarks) ? s.bookmarks : [];
      added = !list.includes(key);
      return { ...s, bookmarks: added ? [...list, key] : list.filter((b) => b !== key) };
    });
    if (added) say("বুকমার্ক করা হলো। কুরআন পাতায় পাবেন।");
  };

  // the translation as shown, never text read off the page (an open hadith panel holds Bengali text too)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ayahCopyText(arabic, shown, surah, n));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      say("কপি করা যায়নি।");
    }
  };

  const btn =
    "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-2.5 text-[0.8rem] font-medium text-ink-3 transition hover:bg-paper-sunk hover:text-ink";
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between gap-3">
        {lead}
        <div className="-my-2 flex flex-wrap items-center justify-end gap-1">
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
          <button type="button" className={`${btn} ${marked ? "!text-green" : ""}`} aria-pressed={marked} aria-label="বুকমার্ক" onClick={toggleMark}>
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
          ) : !items.length ? (
            <p className="mt-3 text-[0.92rem] text-ink-3">হাদিসগুলো আনা যায়নি। ইন্টারনেট সংযোগ দেখে আবার খুলুন।</p>
          ) : (
            <ul className="mt-3 space-y-4">
              {items.map((h) => (
                <li key={`${h.collection}:${h.ref}`} className="border-t border-rule pt-3 first:border-0 first:pt-0">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <Link href={hadithHref(h.collection, h.ref)} className="font-semibold text-green-2 hover:underline">
                      {h.citation}
                    </Link>
                    <span className={`rounded-full px-2 py-0.5 text-[0.78rem] font-semibold ${h.grade === "sahih" || h.grade === "hasan" ? "bg-green-wash text-green" : h.grade === "daif" ? "bg-madder-wash text-madder" : "bg-leaf text-ink-3"}`}>
                      {GRADE_CLASS_BN[h.grade]}
                    </span>
                    {!h.bn && !h.en && <span className="text-[0.8rem] text-ink-3">শুধু আরবি পাঠ</span>}
                  </div>
                  {h.bn ? (
                    <p className="bn-text line-clamp-4 !text-[0.97rem]">{h.bn}</p>
                  ) : h.en ? (
                    <p className="en-text line-clamp-4" lang="en">
                      {h.en}
                    </p>
                  ) : h.ar ? (
                    <p lang="ar" dir="rtl" className="ar-hadith line-clamp-3">
                      {h.ar}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const TRANSLATION_IDS = Object.keys(TRANSLATIONS) as Translation[];

/** The reading settings (translation, Arabic size, English) from the reader itself, in a sheet. */
export function ReadingSettings() {
  const app = useAppState();
  const reader = useContext(ReaderCtx);
  const sheet = useRef<HTMLDialogElement>(null);
  const tr = app?.settings.translation ?? "zakaria";
  const scale = app?.settings.arScale ?? 1;
  const english = app?.settings.showEnglish ?? false;
  const change = (patch: Partial<Settings>) => {
    const apply = () => updateSettings(patch);
    if (reader) reader.keepPlace(apply);
    else apply();
  };
  const open = () => {
    const d = sheet.current;
    if (d && !d.open) d.showModal();
  };
  const close = () => sheet.current?.close();
  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-haspopup="dialog"
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-[0.88rem] text-ink-3 transition hover:text-ink"
      >
        <IconText size={18} /> পড়ার সেটিংস
      </button>
      <dialog
        ref={sheet}
        aria-labelledby="reading-settings-h"
        onClick={(e) => {
          if (e.target === e.currentTarget) close(); // the dimmed page around the sheet
        }}
        className="mx-auto mt-auto mb-0 w-full max-w-lg rounded-t-2xl border border-b-0 border-rule bg-leaf p-0 text-ink shadow-xl backdrop:bg-[rgb(0_0_0/0.25)]"
      >
        <div className="px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between">
            <h2 id="reading-settings-h" className="text-[1.05rem] font-semibold">
              পড়ার সেটিংস
            </h2>
            <button type="button" onClick={close} aria-label="বন্ধ করুন" className="-mr-2.5 grid size-11 place-items-center rounded-full text-ink-3 transition hover:bg-paper-sunk hover:text-ink">
              <IconClose size={20} />
            </button>
          </div>
          <fieldset className="mt-1 border-0 p-0">
            <legend className="eyebrow mb-1 p-0">বাংলা অনুবাদ</legend>
            {TRANSLATION_IDS.map((id) => (
              <label key={id} className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
                <input
                  type="radio"
                  name="reader-translation"
                  checked={tr === id}
                  onChange={() => change({ translation: id })}
                  className="size-[1.1rem] shrink-0 accent-[var(--green)]"
                />
                <span className="leading-snug">
                  <span className="block">{TRANSLATIONS[id].label}</span>
                  <span className="block text-[0.8rem] text-ink-3">{TRANSLATIONS[id].by}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="mt-4 block">
            <span className="eyebrow mb-1 flex justify-between">
              <span>আরবি লেখার আকার</span>
              <span>{bn(Math.round(scale * 100))}%</span>
            </span>
            <input
              type="range"
              min={0.8}
              max={1.6}
              step={0.1}
              value={scale}
              onChange={(e) => change({ arScale: Number(e.target.value) })}
              className="w-full accent-[var(--green)]"
            />
          </label>
          <button
            type="button"
            role="switch"
            aria-checked={english}
            onClick={() => change({ showEnglish: !english })}
            className="mt-3 flex min-h-11 w-full items-center justify-between gap-4 text-left"
          >
            <span>ইংরেজি অনুবাদও দেখান</span>
            <span className="switch" />
          </button>
        </div>
      </dialog>
    </>
  );
}
