"use client";

import Link from "next/link";
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getAppState, setListen, setReciter, update, updateSettings, useAppState } from "@/lib/store";
import { bn } from "@/lib/bn";
import { citeBn } from "@/lib/citation";
import { ayahHadithUrl, hadithHref, quranHref, surahDataUrl } from "@/lib/hrefs";
import { getJson } from "@/lib/app-data";
import { GRADE_CLASS_BN, type GradeClass } from "@/lib/grades";
import { RECITERS, RECITER_IDS, reciterOf, recitationUrls } from "@/lib/recitation";
import { firstStep, listenPrefs, nativePlan, nextStep, REPEATS, selectionFrom, type After, type ListenPrefs, type Selection, type Step } from "@/lib/listen-plan";
import { speakable } from "@/lib/speech";
import { bengaliVoice, speak as speakText, stopSpeaking } from "@/lib/speak";
import { useBengaliVoice, VoiceHelp } from "./listen";
import { useKeepAwake } from "@/lib/keep-awake";
import { playFirst, type Run } from "@/lib/web-player";
import { TRANSLATIONS, type Settings, type Translation } from "@/lib/settings";
import { IS_APP } from "@/lib/target";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { IconBookmark, IconCheck, IconClose, IconCopy, IconMic, IconPause, IconPlay, IconScroll, IconText } from "./icons";
import { ShareMenu } from "./share-menu";
import { openVoice, useVoiceAvailable } from "./voice/open";
import { registerReader, takePlayIntent, willPlay } from "@/lib/voice/reader-handle";

type Alt = Record<string, string[]>; // field → texts indexed by ayah-1

/** What the ayah texts show. Changes only with the reading settings, or when a translation arrives. */
type Text = { alt: Alt; t: Translation; en: boolean };
const TextCtx = createContext<Text>({ alt: {}, t: "zakaria", en: false });

/**
 * What changes while one reads and listens — the ayah being listened to, the bookmarks — kept outside
 * React state in a small store: each ayah row reads only its own part (useLive), so a new ayah, a
 * bookmark or a stop re-renders the rows it concerns, not all of a long surah's.
 */
export type Live = {
  /** The surah and ayah being listened to (the phone's player may have gone on to the next surah); null: none. */
  surah: number | null;
  ayah: number | null;
  /** The ayah hasn't started sounding yet. */
  loading: boolean;
  paused: boolean;
  /** Which time the ayah is being recited (1…repeat), or its meaning being read. */
  rep: number;
  part: "recite" | "meaning";
  /** The page scrolls along with the ayah being listened to, until the reader scrolls by hand. */
  following: boolean;
  marks: ReadonlySet<string>;
};

export type LiveStore = { get(): Live; set(patch: Partial<Live>): void; subscribe(cb: () => void): () => void };

const IDLE: Live = { surah: null, ayah: null, loading: false, paused: false, rep: 1, part: "recite", following: true, marks: new Set() };

export function liveStore(initial: Partial<Live> = {}): LiveStore {
  let state: Live = { ...IDLE, ...initial };
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      let changed = false;
      for (const k of Object.keys(patch) as (keyof Live)[]) if (patch[k] !== state[k]) changed = true;
      if (!changed) return;
      state = { ...state, ...patch };
      subs.forEach((cb) => cb());
    },
    subscribe(cb) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
  };
}

/** One ayah row's part of the live state: 0 not being listened to, 1 playing, 2 starting, 3 paused. */
export function rowState(l: Live, surah: number, n: number): 0 | 1 | 2 | 3 {
  if (l.surah !== surah || l.ayah !== n) return 0;
  return l.loading ? 2 : l.paused ? 3 : 1;
}

function useLive<T>(store: LiveStore, pick: (l: Live) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => pick(store.get()),
    () => pick(store.get()),
  );
}

/** Only callbacks that never change: a context change would re-render every row. */
type Ctx = {
  surah: number;
  live: LiveStore;
  /** Listens from this ayah to the end of the surah. */
  play: (ayah: number) => void;
  /** বিরতি / চালু. */
  toggle: () => void;
  stop: () => void;
  /** The page goes back to the ayah being listened to, and follows it again. */
  follow: () => void;
  toggleMark: (key: string) => void;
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
/** The reading voice's owner name (speak.ts), for the meaning read after an ayah on the web. */
const READER_VOICE = "reader";

/** For the rest of the session: the server that last worked (web). */
let preferred = 0;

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

/** Where the player bar begins (what of the screen it leaves above it), measured: it grows with the font. */
function visibleBottom(): number {
  const top = document.querySelector("[data-player]")?.getBoundingClientRect().top;
  return top && top > 0 && top < innerHeight ? top - 8 : innerHeight;
}

/** What of an ayah is to be seen while it is listened to: its Arabic and meaning (its number and buttons may go above). */
function ayahText(el: HTMLElement): HTMLElement {
  return el.querySelector<HTMLElement>(".ar-quran") ?? el;
}

const scrollBehavior = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/**
 * An ayah to the middle of what the header and the player leave of the screen; one too tall for that with its
 * Arabic at the top of it (its number and buttons above, out of sight), never behind the player.
 */
function bringIntoView(el: HTMLElement) {
  const top = readingTop();
  const room = visibleBottom() - top;
  const r = el.getBoundingClientRect();
  const delta = r.height <= room ? r.top - (top + (room - r.height) / 2) : ayahText(el).getBoundingClientRect().top - top;
  window.scrollBy({ top: delta, behavior: scrollBehavior() });
}

/** Whether an ayah's text is wholly on screen, between the header and the player bar. */
function onScreen(el: HTMLElement): boolean {
  return ayahText(el).getBoundingClientRect().top >= readingTop() && el.getBoundingClientRect().bottom <= visibleBottom();
}

/** The meaning being read aloud ("অর্থসহ") brought on screen, if it isn't: its top just under the header. */
function bringMeaningIntoView(el: HTMLElement) {
  const m = el.querySelector<HTMLElement>("[data-meaning]");
  if (!m) return;
  const r = m.getBoundingClientRect();
  const top = readingTop();
  if (r.top >= top && r.bottom <= visibleBottom()) return;
  window.scrollBy({ top: r.top - top, behavior: scrollBehavior() });
}

/** The meaning of ayah n exactly as the page shows it (the translation chosen), for the voice; never an open hadith panel's text. */
function meaningOnScreen(n: number): string {
  return document.getElementById(String(n))?.querySelector("[data-meaning]")?.textContent ?? "";
}

/** The page's player follows listen-plan.ts; it never goes on to the next surah (the app's player does). */
const webPrefs = (p: ListenPrefs, voice: boolean): ListenPrefs => ({ ...p, after: p.after === "next" ? "stop" : p.after, meaning: p.meaning && voice });

export function ReaderProvider({ surah, total, children, observeKey = 0 }: { surah: number; total: number; children: React.ReactNode; observeKey?: number }) {
  const app = useAppState();
  const t = app?.settings.translation ?? "zakaria";
  const en = app?.settings.showEnglish ?? false;
  const arScale = app?.settings.arScale ?? 1;
  const bnScale = app?.settings.bnScale ?? 1;
  const saved = app?.bookmarks;
  const bookmarks = Array.isArray(saved) ? saved : NO_MARKS;
  const reciter = reciterOf(app?.reciter);
  const listenRaw = app?.listen;
  const prefs = useMemo(() => listenPrefs(listenRaw), [listenRaw]);
  const [live] = useState(() => liveStore());
  const [alt, setAlt] = useState<Alt>({});
  const [message, setMessage] = useState<{ text: string; ms: number } | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  /** The ayah's recording being fetched or played, one server after another (web): cancelled by a stop, a new step, or a pause before it sounds. */
  const run = useRef<Run | null>(null);
  /** Bumped by every start and stop, so the callbacks of an abandoned attempt do nothing (web). */
  const attempt = useRef(0);
  /** The page's own player (web): where it is, and what it plays. */
  const step = useRef<Step | null>(null);
  const sel = useRef<Selection | null>(null);
  /** The app: the listening this page started or took up on the phone's player. */
  const native = useRef<number | null>(null);
  /** The latest settings, for callbacks that never change. */
  const latest = useRef({ reciter, prefs, t, voice: false });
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

  // long reading: the screen stays on while the page is open (it lets go after a while without a touch)
  useKeepAwake();

  useLayoutEffect(() => {
    latest.current = { ...latest.current, reciter, prefs, t };
  }, [reciter, prefs, t]);

  // the bookmarks as the rows read them
  useLayoutEffect(() => {
    live.set({ marks: new Set(bookmarks) });
  }, [bookmarks, live]);

  // the browser reads the meanings only where it has a Bengali voice
  useEffect(() => {
    if (IS_APP) return;
    let alive = true;
    void bengaliVoice().then((v) => {
      if (alive) latest.current = { ...latest.current, voice: Boolean(v?.bengali) };
    });
    return () => {
      alive = false;
    };
  }, []);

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
    let alive = true;
    void document.fonts?.ready.then(() => {
      const el = document.getElementById(String(target));
      if (!alive || byHand.current || !el) return;
      const off = Math.abs(el.getBoundingClientRect().top - readingTop());
      if (off > 2 && off < 400) jump();
    });
    return () => {
      alive = false;
    };
  }, [observeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // the reading place: where scrolling by hand comes to rest; scrolling by hand also stops following the recitation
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
      const inSheet = e?.target instanceof Element && e.target.closest("dialog, [data-player]");
      // the reader moved on: a translation that arrives late no longer pulls them back (touches in the sheet keep it)
      if (!inSheet) pin.current = null;
      // the page no longer follows the recitation: "এখানে ফিরুন" brings it back
      if (!inSheet && live.get().ayah !== null) live.set({ following: false });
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
  }, [savePlace, live]);

  // the page follows the ayah being listened to, and its meaning while that is read (while the reader hasn't
  // scrolled away), and listening is reading
  useEffect(() => {
    let last: string | null = null;
    let frame = 0;
    const off = live.subscribe(() => {
      const l = live.get();
      const key = l.ayah === null ? null : `${l.surah}:${l.ayah}:${l.part}`;
      if (key === last) return;
      last = key;
      if (l.ayah === null || l.surah !== surah || !l.following) return;
      const ayah = l.ayah;
      const part = l.part;
      // after the page has drawn the change: when listening begins, the player bar appears only then
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = document.getElementById(String(ayah));
        if (!el || !live.get().following) return;
        if (part === "meaning") bringMeaningIntoView(el);
        else if (!onScreen(el)) bringIntoView(el);
      });
      savePlace(ayah);
    });
    return () => {
      cancelAnimationFrame(frame);
      off();
    };
  }, [live, surah, savePlace]);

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
  }, [alt, t, en, arScale, bnScale]);

  /* ───────────── the player ───────────── */

  const idle = useCallback(() => live.set({ surah: null, ayah: null, loading: false, paused: false, rep: 1, part: "recite" }), [live]);

  const fail = useCallback(
    (offline: boolean) => {
      idle();
      setMessage({ text: offline ? OFFLINE : FAILED, ms: 7000 });
    },
    [idle],
  );

  /** The page's own player (web): one step of listen-plan.ts, then the next. */
  const webStep = useCallback(
    (s: Step, id: number) => {
      if (id !== attempt.current) return;
      step.current = s;
      live.set({ surah: s.surah, ayah: s.ayah, rep: s.rep, part: s.part, loading: s.part === "recite", paused: false });
      const done = () => {
        if (id !== attempt.current || !step.current || !sel.current) return;
        const next = nextStep(step.current, sel.current, webPrefs(latest.current.prefs, latest.current.voice));
        if (!next) {
          attempt.current++;
          idle();
          return;
        }
        sel.current = next.sel;
        webStep(next.step, id);
      };
      if (s.part === "meaning") {
        const text = speakable(meaningOnScreen(s.ayah));
        if (!text) return done();
        live.set({ loading: false });
        speakText(READER_VOICE, text, latest.current.prefs.rate, "", (why) => {
          if (why !== "stopped") done();
        });
        return;
      }
      const giveUpAll = () => {
        attempt.current++;
        fail(navigator.onLine === false);
      };
      if (navigator.onLine === false) return giveUpAll();
      const all = recitationUrls(s.surah, s.ayah, latest.current.reciter);
      const base = Math.min(preferred, all.length - 1);
      const urls = [...all.slice(base), ...all.slice(0, base)];
      const el = (audio.current ??= new Audio());
      // one server after another until one plays (lib/web-player.ts)
      run.current?.cancel();
      run.current = playFirst(
        el,
        urls,
        {
          playing: (i) => {
            if (id !== attempt.current) return;
            live.set({ loading: false, paused: false });
            preferred = (base + i) % all.length;
          },
          ended: done,
          failed: () => {
            if (id === attempt.current) giveUpAll();
          },
        },
        STALL_MS,
      );
    },
    [live, idle, fail],
  );

  /** The app: the phone's player tells where it is. */
  const applyNative = useCallback(
    (e: { token: number; surah: number; ayah: number; rep: number; part: "recite" | "meaning"; state: string }) => {
      if (native.current !== e.token) return;
      if (e.state === "ended" || e.state === "stopped" || e.state === "error" || e.state === "offline") {
        native.current = null;
        if (e.state === "error" || e.state === "offline") fail(e.state === "offline");
        else idle();
        return;
      }
      live.set({ surah: e.surah, ayah: e.ayah, rep: e.rep, part: e.part, loading: e.state === "loading", paused: e.state === "paused" || e.state === "held" });
    },
    [live, idle, fail],
  );

  const play = useCallback(
    (ayah: number) => {
      engaged.current = true; // listening is reading
      setMessage((m) => (m && (m.text === OFFLINE || m.text === FAILED) ? null : m));
      stopSpeaking(); // a "শুনুন" elsewhere gives way
      const { reciter: r, prefs: p, t: tr } = latest.current;
      live.set({ surah, ayah, rep: 1, part: "recite", loading: true, paused: false, following: true });
      if (IS_APP) {
        // the phone's own player: it goes on with the screen off; downloaded ayahs play without internet
        const token = (Date.now() % 2_000_000_000) + 1;
        native.current = token;
        void import("@/lib/recitation-native")
          .then((m) => m.listenNative(nativePlan({ token, reciter: r, surah, start: ayah, prefs: p, translation: tr })))
          .catch(() => {
            if (native.current === token) fail(navigator.onLine === false);
          });
        return;
      }
      const id = ++attempt.current;
      sel.current = selectionFrom(surah, ayah);
      webStep(firstStep(sel.current, ayah), id);
    },
    [surah, live, webStep, fail],
  );

  const stop = useCallback(() => {
    attempt.current++;
    run.current?.cancel();
    run.current = null;
    audio.current?.pause();
    stopSpeaking(READER_VOICE);
    if (IS_APP && native.current !== null) {
      native.current = null;
      void import("@/lib/recitation-native").then((m) => m.controlListening("stop")).catch(() => {});
    }
    idle();
  }, [idle]);

  const toggle = useCallback(() => {
    const l = live.get();
    if (l.ayah === null) return;
    if (IS_APP) {
      live.set({ paused: !l.paused });
      void import("@/lib/recitation-native").then((m) => m.controlListening(l.paused ? "resume" : "pause")).catch(() => {});
      return;
    }
    const s = step.current;
    if (!s) return;
    if (!l.paused) {
      // a pause before the recording has started: its servers are tried no further, nothing starts by itself
      if (run.current && !run.current.started) {
        run.current.cancel();
        run.current = null;
      }
      audio.current?.pause();
      stopSpeaking(READER_VOICE);
      live.set({ paused: true, loading: false });
      return;
    }
    live.set({ paused: false });
    if (s.part === "recite" && run.current?.started && audio.current?.src) {
      void audio.current.play().catch(() => webStep(s, attempt.current));
    } else webStep(s, attempt.current); // the ayah again from its first server, or the meaning again from its start
  }, [live, webStep]);

  const follow = useCallback(() => {
    live.set({ following: true });
    const l = live.get();
    const el = l.ayah !== null && l.surah === surah ? document.getElementById(String(l.ayah)) : null;
    if (el) bringIntoView(el);
  }, [live, surah]);

  const toggleMark = useCallback(
    (key: string) => {
      let added = false;
      update((s) => {
        const list = Array.isArray(s.bookmarks) ? s.bookmarks : [];
        added = !list.includes(key);
        return { ...s, bookmarks: added ? [...list, key] : list.filter((b) => b !== key) };
      });
      if (added) say("বুকমার্ক করা হলো। কুরআন পাতায় পাবেন।");
    },
    [say],
  );

  // voice control (lib/voice/reader-handle.ts): which surah, which ayah, whether it plays, and the player's own
  // buttons, for the voice sheet
  useEffect(
    () =>
      registerReader({
        surah,
        ayah: () => {
          const l = live.get();
          if (l.ayah !== null && l.surah === surah) return l.ayah;
          const el = ayahAtTop(ayahEls.current);
          return el ? Number(el.dataset.ayah) : null;
        },
        state: () => {
          const l = live.get();
          return l.ayah === null ? "idle" : l.paused ? "paused" : "playing";
        },
        play: (ayah) => {
          // the app's ayahs arrive after the page: played once they are there (below)
          if (ayahEls.current.length) play(ayah);
          else willPlay(surah, ayah);
        },
        toggle,
        stop,
        mark: toggleMark,
      }),
    [surah, live, play, toggle, stop, toggleMark],
  );

  // the page opened to play ("সূরা ইয়াসীন শোনাও"): from that ayah once the ayahs are found (the effect above that
  // finds them runs first)
  useEffect(() => {
    if (!ayahEls.current.length) return;
    const from = takePlayIntent(surah);
    if (from !== null) play(Math.min(Math.max(1, from), total));
  }, [observeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // the app: the phone's player's news; a listening already going on (back to the page) is taken up
  useEffect(() => {
    if (!IS_APP) return;
    let alive = true;
    let off = () => {};
    void import("@/lib/recitation-native")
      .then((m) => {
        if (!alive) return;
        off = m.onListening(applyNative);
        void m.listeningNow().then((e) => {
          if (!alive || !e || native.current !== null || e.state === "ended" || e.state === "stopped") return;
          native.current = e.token;
          live.set({ following: e.surah === surah });
          applyNative(e);
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
      off();
    };
  }, [applyNative, live, surah]);

  // a change to how it goes on, to the translation or to the reciter reaches the phone's player at once (from its
  // next step, so the meaning read is the one on screen and the reciter the one named); the page's own reads them
  // at each step
  useEffect(() => {
    if (!IS_APP || native.current === null) return;
    const r = RECITERS[reciter];
    void import("@/lib/recitation-native")
      .then((m) => m.listeningOptions({ ...prefs, translation: t, reciter, servers: r.servers, by: r.name }))
      .catch(() => {});
  }, [prefs, t, reciter]);

  // leaving the page stops what it plays (the app's listening, if it has gone on to another surah, goes on there)
  useEffect(
    () => () => {
      attempt.current++;
      run.current?.cancel();
      audio.current?.pause();
      stopSpeaking(READER_VOICE);
      if (IS_APP && native.current !== null && live.get().surah === surah) {
        void import("@/lib/recitation-native").then((m) => m.controlListening("stop")).catch(() => {});
      }
    },
    [live, surah],
  );

  const text = useMemo<Text>(() => ({ alt, t, en }), [alt, t, en]);
  const ctx = useMemo<Ctx>(() => ({ surah, live, play, toggle, stop, follow, toggleMark, say, keepPlace }), [surah, live, play, toggle, stop, follow, toggleMark, say, keepPlace]);

  return (
    <TextCtx.Provider value={text}>
      <ReaderCtx.Provider value={ctx}>
        {/* the sizes change in the same commit as the layout effect that holds the reader's place; until the
            saved settings are known, the page's own pre-painted sizes apply */}
        <div ref={wrap} style={app ? { ["--ar-scale" as string]: arScale, ["--bn-scale" as string]: bnScale } : undefined}>
          {children}
        </div>
        <BarRoom live={live} />
        <div className="pointer-events-none fixed inset-x-[min(0.75rem,3vw)] bottom-[calc(var(--nav-h)+min(1rem,16px)+env(safe-area-inset-bottom))] z-40 mx-auto max-w-lg space-y-2 lg:bottom-6">
          <p
            role="status"
            className={message ? "pointer-events-auto rounded-xl bg-ink px-4 py-3 text-center text-[0.95rem] leading-6 text-paper shadow-lg" : "sr-only"}
          >
            {message?.text}
          </p>
          <PlayerBar surah={surah} live={live} toggle={toggle} stop={stop} follow={follow} />
        </div>
      </ReaderCtx.Provider>
    </TextCtx.Provider>
  );
}

/** Room at the end of the page while the player shows, so the last ayahs can come above it. */
function BarRoom({ live }: { live: LiveStore }) {
  const on = useLive(live, (l) => l.ayah !== null);
  return on ? <div aria-hidden className="h-[42vh]" /> : null;
}

/** Spinner for a recitation that is still loading. */
function Loading({ size = 16 }: { size?: number }) {
  return <span className="inline-block animate-spin rounded-full border-2 border-current border-t-transparent" style={{ width: size, height: size }} aria-hidden />;
}

/** 48px at least, at a large font no taller than the words need (60px): the bar leaves the ayah its room. */
const BAR_BTN = "inline-flex min-h-[clamp(48px,3rem,60px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-[min(0.875rem,16px)] text-[0.95rem] font-medium transition";
const BAR_CHIP = "chip shrink-0 whitespace-nowrap !px-3.5 !text-[0.95rem]";

/** The next of ১, ৩, ৫ times. */
const nextRepeat = (r: number) => REPEATS[(REPEATS.indexOf(r as (typeof REPEATS)[number]) + 1) % REPEATS.length];

/**
 * The slim player while listening: বিরতি/চালু, the ayah (and which time, or its meaning), থামান; how many
 * times each ayah, and its meaning after it ("অর্থসহ", at ০.৮× or ১×). What comes at the surah's end is in
 * the reading settings. Above it, once the reader has scrolled away from the ayah being listened to, "এখানে ফিরুন".
 * Every part keeps its words on one line; at a large font size the bar is its one row, and how many times and
 * the meaning are in the reading settings (which have them at every size), so the ayah keeps the screen.
 * The progress line is no live region: TalkBack would talk over the recitation at every ayah.
 */
const PlayerBar = memo(function PlayerBar({ surah, live, toggle, stop, follow }: { surah: number; live: LiveStore; toggle: () => void; stop: () => void; follow: () => void }) {
  const l = useSyncExternalStore(live.subscribe, live.get, live.get);
  const app = useAppState();
  const prefs = listenPrefs(app?.listen);
  const voice = useBengaliVoice();
  const mic = useVoiceAvailable();
  const [help, setHelp] = useState(false);
  if (l.ayah === null || l.surah === null) return null;
  const elsewhere = l.surah !== surah;
  const where = `${elsewhere ? `সূরা ${SURAH_NAMES_BN[l.surah - 1]} · ` : ""}আয়াত ${bn(l.ayah)}`;
  const detail = l.part === "meaning" ? "অর্থ, ফোনের কণ্ঠে" : prefs.repeat > 1 ? `${bn(l.rep)}/${bn(prefs.repeat)} বার` : "";
  // the web reads meanings only with a Bengali voice; the app offers to get one
  const canMean = IS_APP ? voice !== null : Boolean(voice?.bengali);
  const noVoice = IS_APP && voice != null && !voice.bengali;
  const meaning = () => {
    if (noVoice && !prefs.meaning) return setHelp((h) => !h);
    setListen({ meaning: !prefs.meaning });
  };
  const again = nextRepeat(prefs.repeat);
  return (
    <div className="space-y-2">
      {(elsewhere || !l.following) && (
        <div className="flex justify-center">
          {elsewhere ? (
            <Link href={quranHref(l.surah, l.ayah)} className={`${BAR_BTN} pointer-events-auto border border-green bg-leaf text-green shadow-md`}>
              সেখানে যান
            </Link>
          ) : (
            <button type="button" onClick={follow} className={`${BAR_BTN} pointer-events-auto border border-green bg-leaf text-green shadow-md`}>
              এখানে ফিরুন
            </button>
          )}
        </div>
      )}
      {/* never more than about a third of the screen: at a large font size it scrolls in itself, the ayah stays in sight */}
      <div data-player className="@container pointer-events-auto max-h-[38vh] overflow-y-auto overscroll-contain rounded-2xl border border-rule bg-leaf p-[min(0.5rem,8px)] shadow-lg">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={toggle} className={`${BAR_BTN} bg-green text-on-green`}>
            {l.loading ? <Loading /> : l.paused ? <IconPlay size={16} /> : <IconPause size={16} />}
            {l.paused ? "চালু" : "বিরতি"}
          </button>
          {/* in a narrow bar (a large font) the two buttons share the first line, the ayah under them */}
          <p className="min-w-0 flex-1 basis-[5rem] px-1 leading-snug @max-[11rem]:order-last @max-[11rem]:basis-full">
            <span className="block text-[1rem] font-semibold text-ink">{where}</span>
            {detail && <span className="block text-[0.95rem] text-ink-3">{detail}</span>}
          </p>
          {mic && (
            <button
              type="button"
              onClick={() => openVoice({ page: "quran" })}
              aria-label="ভয়েসে বলুন"
              className={`${BAR_BTN} border border-rule-strong text-ink @max-[11rem]:ml-auto`}
            >
              <IconMic size={18} />
            </button>
          )}
          <button type="button" onClick={stop} className={`${BAR_BTN} border border-rule-strong text-ink ${mic ? "" : "@max-[11rem]:ml-auto"}`}>
            থামান
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 @max-[18rem]:hidden">
          <button
            type="button"
            onClick={() => setListen({ repeat: again })}
            aria-label={`প্রতি আয়াত ${bn(prefs.repeat)} বার; চাপলে ${bn(again)} বার`}
            className={BAR_CHIP}
          >
            প্রতি আয়াত {bn(prefs.repeat)} বার
          </button>
          {canMean && (
            <button type="button" aria-pressed={prefs.meaning} onClick={meaning} className={BAR_CHIP}>
              {prefs.meaning && <IconCheck size={15} />}
              অর্থসহ
            </button>
          )}
          {canMean && prefs.meaning && (
            <button
              type="button"
              aria-label={`অর্থের গতি ${prefs.rate === 0.8 ? "০.৮×" : "১×"}; চাপলে ${prefs.rate === 0.8 ? "১×" : "০.৮×"}`}
              onClick={() => setListen({ rate: prefs.rate === 0.8 ? 1 : 0.8 })}
              className={BAR_CHIP}
            >
              গতি {prefs.rate === 0.8 ? "০.৮×" : "১×"}
            </button>
          )}
        </div>
        {help && noVoice && voice && (
          <div className="mt-2">
            <VoiceHelp google={voice.google} />
          </div>
        )}
      </div>
    </div>
  );
});

/** The whole surah from its first ayah (each ayah also has its own button). */
export function PlaySurah() {
  const { surah, live, play, stop } = useReader();
  const on = useLive(live, (l) => l.ayah !== null && l.surah === surah);
  const loading = useLive(live, (l) => l.loading && l.surah === surah);
  // the app, on a phone that can hear speech: the voice sheet ("সূরা ইয়াসীন শোনাও", "থামো", "এই আয়াতের অর্থ")
  const mic = useVoiceAvailable();
  return (
    <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
      <button type="button" onClick={() => (on ? stop() : play(1))} className="btn btn-quiet gap-2 !px-5">
        {on ? loading ? <Loading size={17} /> : <IconPause size={17} /> : <IconPlay size={17} />}
        {on ? "তিলাওয়াত থামান" : "পুরো সূরা শুনুন"}
      </button>
      {mic && (
        <button type="button" onClick={() => openVoice({ page: "quran" })} className="btn btn-quiet gap-2 !px-4">
          <IconMic size={18} />
          ভয়েসে বলুন
        </button>
      )}
    </div>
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
      <p className="bn-text" data-meaning>
        {text}
      </p>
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

/** Names the reciter the reader plays. */
export function ReciterCredit() {
  const app = useAppState();
  return <>তিলাওয়াত: {RECITERS[reciterOf(app?.reciter)].name}</>;
}

/** `ar` (an excerpt around the quoted words) only for a narration with no Bengali or English text. */
type Linked = { collection: string; ref: string; citation: string; grade: GradeClass; coverage: number; bn: string | null; en: string | null; ar?: string | null };

/**
 * A row's buttons: a word beside every icon (TalkBack hears the ayah too), each on one line, wrapping as a whole;
 * in a narrow row (a large font) two to a line under the ayah's number, a long label wrapping inside its button.
 */
const ROW_BTN =
  "inline-flex min-h-[clamp(48px,3rem,60px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[0.95rem] font-medium text-ink-3 transition hover:bg-paper-sunk hover:text-ink @max-[19rem]/row:min-w-0 @max-[19rem]/row:whitespace-normal";

export const AyahActions = memo(function AyahActions({ n, id, arabic, tr, linkCount, lead }: { n: number; id: number; arabic: string; tr: string; linkCount: number; lead?: React.ReactNode }) {
  const { surah, live, play, stop, toggleMark, say } = useReader();
  const key = `q:${surah}:${n}`;
  const state = useLive(live, (l) => rowState(l, surah, n));
  const marked = useLive(live, (l) => l.marks.has(key));
  const shown = useTranslation(n, tr);
  const { alt, t } = useContext(TextCtx);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Linked[] | null>(null);
  const [copied, setCopied] = useState(false);
  const row = useRef<HTMLDivElement>(null);

  // the ayah being listened to is marked on the page
  useEffect(() => {
    const li = row.current?.closest("li");
    if (!li) return;
    if (state) li.setAttribute("data-current", "");
    else li.removeAttribute("data-current");
  }, [state]);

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

  const ayah = `আয়াত ${bn(n)}`;
  return (
    <div className="@container/row mb-3" ref={row}>
      <div className="flex items-start justify-between gap-3 @max-[19rem]/row:flex-col">
        {lead}
        <div className="-my-1 flex flex-wrap items-center justify-end gap-2 @max-[19rem]/row:grid @max-[19rem]/row:w-full @max-[19rem]/row:grid-cols-2">
          <button
            type="button"
            data-act="play"
            className={`${ROW_BTN} ${state ? "!text-green" : ""}`}
            onClick={() => (state ? stop() : play(n))}
            aria-label={state ? `${ayah}: থামান` : `${ayah} শুনুন`}
          >
            {state === 2 ? <Loading /> : state ? <IconPause size={16} /> : <IconPlay size={16} />}
            {state ? "থামান" : "শুনুন"}
          </button>
          {linkCount > 0 && (
            <button type="button" className={`${ROW_BTN} ${open ? "!bg-green-wash !text-green" : ""}`} onClick={toggleHadith} aria-expanded={open}>
              <IconScroll size={16} />
              হাদিসে উদ্ধৃত · {bn(linkCount)}
            </button>
          )}
          <button type="button" data-act="mark" className={`${ROW_BTN} ${marked ? "!text-green" : ""}`} aria-pressed={marked} aria-label={`${ayah} বুকমার্ক`} onClick={() => toggleMark(key)}>
            <IconBookmark size={16} filled={marked} />
            বুকমার্ক
          </button>
          <button type="button" data-act="copy" className={ROW_BTN} onClick={copy} aria-label={copied ? `${ayah} কপি হয়েছে` : `${ayah} কপি`}>
            {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            {copied ? "কপি হয়েছে" : "কপি"}
          </button>
          <ShareMenu
            className={ROW_BTN}
            label={`${ayah} শেয়ার`}
            passage={{ ar: arabic, text: shown, citation: citeBn(`q:${surah}:${n}`), quran: true, translation: TRANSLATIONS[shownTranslator(alt, t)].label }}
          />
        </div>
      </div>
      {open && (
        <div className="mt-3 rounded-xl border border-rule bg-paper-sunk/60 p-4">
          <p className="text-[0.95rem] text-ink-3">
            যেসব হাদিসের আরবি পাঠে এই আয়াতের শব্দাবলি হুবহু এসেছে (স্বয়ংক্রিয়ভাবে মিলিয়ে বের করা; ব্যাখ্যা নয়):
          </p>
          {!items ? (
            <p className="mt-3 text-ink-3">…</p>
          ) : !items.length ? (
            <p className="mt-3 text-[0.95rem] text-ink-3">হাদিসগুলো আনা যায়নি। ইন্টারনেট সংযোগ দেখে আবার খুলুন।</p>
          ) : (
            <ul className="mt-3 space-y-4">
              {items.map((h) => (
                <li key={`${h.collection}:${h.ref}`} className="border-t border-rule pt-3 first:border-0 first:pt-0">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <Link href={hadithHref(h.collection, h.ref)} className="inline-flex min-h-12 items-center font-semibold text-green-2 hover:underline">
                      {h.citation}
                    </Link>
                    <span className={`rounded-full px-2 py-0.5 text-[0.95rem] font-semibold ${h.grade === "sahih" || h.grade === "hasan" ? "bg-green-wash text-green" : h.grade === "daif" ? "bg-madder-wash text-madder" : "bg-leaf text-ink-3"}`}>
                      {GRADE_CLASS_BN[h.grade]}
                    </span>
                    {!h.bn && !h.en && <span className="text-[0.95rem] text-ink-3">শুধু আরবি পাঠ</span>}
                  </div>
                  {h.bn ? (
                    <p className="bn-text line-clamp-4 !text-[calc(0.97rem*var(--bn-scale,1))]">{h.bn}</p>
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
});

const TRANSLATION_IDS = Object.keys(TRANSLATIONS) as Translation[];
const AFTER: [After, string][] = [
  ["stop", "থামবে"],
  ["again", "আবার শুরু থেকে"],
  ["next", "পরের সূরায় চলবে"],
];

/** A size slider of the sheet ("আরবি লেখার আকার", "বাংলা লেখার আকার"). */
function SizeSlider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="mt-4 block">
      <span className="eyebrow mb-1 flex justify-between">
        <span>{label}</span>
        <span>{bn(Math.round(value * 100))}%</span>
      </span>
      <input type="range" min={min} max={max} step={0.1} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-12 w-full accent-[var(--green)]" />
    </label>
  );
}

/** The reading settings (translation, the Arabic and Bengali sizes, English, the reciter) from the reader itself, in a sheet. */
export function ReadingSettings() {
  const app = useAppState();
  const reader = useContext(ReaderCtx);
  const sheet = useRef<HTMLDialogElement>(null);
  const tr = app?.settings.translation ?? "zakaria";
  const scale = app?.settings.arScale ?? 1;
  const bnScale = app?.settings.bnScale ?? 1;
  const english = app?.settings.showEnglish ?? false;
  const reciter = reciterOf(app?.reciter);
  const prefs = listenPrefs(app?.listen);
  // the page's own player has no next surah: it stops there
  const after: After = prefs.after === "next" && !IS_APP ? "stop" : prefs.after;
  // the meaning after each ayah: the web only with a Bengali voice; the app offers to get one (as the player bar)
  const voice = useBengaliVoice();
  const [voiceHelp, setVoiceHelp] = useState(false);
  const canMean = IS_APP ? voice !== null : Boolean(voice?.bengali);
  const noVoice = IS_APP && voice != null && !voice.bengali;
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
        className="inline-flex min-h-12 items-center gap-1.5 rounded-full px-2 text-[0.95rem] text-ink-3 transition hover:text-ink"
      >
        <IconText size={18} /> পড়ার সেটিংস
      </button>
      <dialog
        ref={sheet}
        aria-labelledby="reading-settings-h"
        onClick={(e) => {
          if (e.target === e.currentTarget) close(); // the dimmed page around the sheet
        }}
        className="mx-auto mt-auto mb-0 max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-b-0 border-rule bg-leaf p-0 text-ink shadow-xl backdrop:bg-[rgb(0_0_0/0.25)]"
      >
        <div className="px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between">
            <h2 id="reading-settings-h" className="text-[1.05rem] font-semibold">
              পড়ার সেটিংস
            </h2>
            <button
              type="button"
              onClick={close}
              className="-mr-2 inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full px-3 text-[0.95rem] font-medium text-ink-2 transition hover:bg-paper-sunk hover:text-ink"
            >
              <IconClose size={18} /> বন্ধ
            </button>
          </div>
          <fieldset className="mt-1 border-0 p-0">
            <legend className="eyebrow mb-1 p-0">বাংলা অনুবাদ</legend>
            {TRANSLATION_IDS.map((id) => (
              <label key={id} className="flex min-h-12 cursor-pointer items-center gap-3 py-1.5">
                <input
                  type="radio"
                  name="reader-translation"
                  checked={tr === id}
                  onChange={() => change({ translation: id })}
                  className="size-[1.1rem] shrink-0 accent-[var(--green)]"
                />
                <span className="leading-snug">
                  <span className="block">{TRANSLATIONS[id].label}</span>
                  <span className="block text-[0.95rem] text-ink-3">{TRANSLATIONS[id].by}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <SizeSlider label="আরবি লেখার আকার" value={scale} min={0.8} max={1.6} onChange={(v) => change({ arScale: v })} />
          <SizeSlider label="বাংলা লেখার আকার" value={bnScale} min={0.9} max={1.6} onChange={(v) => change({ bnScale: v })} />
          <button
            type="button"
            role="switch"
            aria-checked={english}
            onClick={() => change({ showEnglish: !english })}
            className="mt-3 flex min-h-12 w-full items-center justify-between gap-4 text-left"
          >
            <span>ইংরেজি অনুবাদও দেখান</span>
            <span className="switch" />
          </button>
          <fieldset className="mt-4 border-0 p-0">
            <legend className="eyebrow mb-1 p-0">তিলাওয়াত</legend>
            {RECITER_IDS.map((id) => (
              <label key={id} className="flex min-h-12 cursor-pointer items-center gap-3 py-1.5">
                <input type="radio" name="reader-reciter" checked={reciter === id} onChange={() => setReciter(id)} className="size-[1.1rem] shrink-0 accent-[var(--green)]" />
                <span className="leading-snug">
                  <span className="block">{RECITERS[id].name}</span>
                  {RECITERS[id].note && <span className="block text-[0.95rem] text-ink-3">{RECITERS[id].note}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset className="mt-4 border-0 p-0">
            <legend className="eyebrow mb-1 p-0">শুনতে শুনতে প্রতি আয়াত</legend>
            <div className="flex flex-wrap gap-2">
              {REPEATS.map((r) => (
                <button key={r} type="button" aria-pressed={prefs.repeat === r} onClick={() => setListen({ repeat: r })} className="chip">
                  {bn(r)} বার
                </button>
              ))}
            </div>
          </fieldset>
          {canMean && (
            <button
              type="button"
              role="switch"
              aria-checked={prefs.meaning}
              onClick={() => (noVoice && !prefs.meaning ? setVoiceHelp((h) => !h) : setListen({ meaning: !prefs.meaning }))}
              className="mt-3 flex min-h-12 w-full items-center justify-between gap-4 text-left"
            >
              <span>প্রতি আয়াতের পরে অর্থ, ফোনের কণ্ঠে</span>
              <span className="switch" />
            </button>
          )}
          {voiceHelp && noVoice && voice && <VoiceHelp google={voice.google} />}
          {canMean && prefs.meaning && (
            <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="অর্থ পড়ার গতি">
              <span className="eyebrow mr-1">অর্থ পড়ার গতি</span>
              {([0.8, 1] as const).map((r) => (
                <button key={r} type="button" aria-pressed={prefs.rate === r} onClick={() => setListen({ rate: r })} className="chip">
                  {r === 0.8 ? "০.৮×" : "১×"}
                </button>
              ))}
            </div>
          )}
          <fieldset className="mt-4 border-0 p-0">
            <legend className="eyebrow mb-1 p-0">শুনতে শুনতে সূরার শেষে</legend>
            {AFTER.filter(([id]) => IS_APP || id !== "next").map(([id, label]) => (
              <label key={id} className="flex min-h-12 cursor-pointer items-center gap-3 py-1.5">
                <input type="radio" name="reader-after" checked={after === id} onChange={() => setListen({ after: id })} className="size-[1.1rem] shrink-0 accent-[var(--green)]" />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </dialog>
    </>
  );
}
