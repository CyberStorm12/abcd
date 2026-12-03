/**
 * Voice control's changes carried out (types.ts Effect): each through the store's own functions, the ones the
 * page's buttons use, and each with what takes it back ("ফিরিয়ে নিন" in the sheet), or null when nothing changed
 * or there is nothing sensible to take back. What a change needs is handed in (EffectDeps), so applyEffect can be
 * tried without a phone or a page; appEffects hands it the real ones.
 *
 * A change that makes a sound (playing a surah, going on with the recitation, reading a meaning aloud) is made
 * only once the answer has been said (makesSound): the recitation taking the phone's sound would cut the answer
 * off. Nothing here ever reads Arabic aloud: the meaning read is the Bengali the reader shows (speech.ts leaves
 * any Arabic in it out).
 */
import type { PrayerName } from "@/content/deeds";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { getJson } from "@/lib/app-data";
import { bn } from "@/lib/bn";
import { quranHref, surahDataUrl } from "@/lib/hrefs";
import { khatmOf, type Khatm } from "@/lib/khatm";
import { listenPrefs } from "@/lib/listen-plan";
import { qadaOf } from "@/lib/qada";
import type { Pause, Settings, Translation } from "@/lib/settings";
import { speak } from "@/lib/speak";
import { speechOf } from "@/lib/speech";
import {
  endKhatm,
  getAppState,
  markKhatm,
  qadaMadeUp,
  setListen,
  setPause,
  setReciter,
  startKhatm,
  toggleTrack,
  update,
  updateSettings,
  type AppState,
  type QadaKind,
} from "@/lib/store";
import { IS_APP } from "@/lib/target";
import { dropPlayIntent, readerHandle, willPlay, type ReaderHandle } from "./reader-handle";
import type { Effect } from "./types";

/** Takes a change back. */
export type Undo = () => void;

/** The player's three controls, as recitation-native.ts controlListening takes them. */
export type ListenControl = "pause" | "resume" | "stop";

/** What the changes are made through: the store's functions, the reader on screen, the router, the phone's player. */
export type EffectDeps = {
  /** The store's state as it is now. */
  state(): AppState;
  update(fn: (s: AppState) => AppState, opts?: { sync?: boolean }): void;
  updateSettings(patch: Partial<Settings>): void;
  toggleTrack(day: string, prayer: PrayerName): void;
  qadaMadeUp(kind: QadaKind, today: string, step: 1 | -1): void;
  setListen(patch: NonNullable<AppState["listen"]>): void;
  setReciter(id: string): void;
  setPause(pause: Pause | null, today: string, day: string): void;
  startKhatm(plan: Khatm): void;
  endKhatm(): void;
  markKhatm(para: number, read: boolean, today: string): void;
  /** The Quran reader on screen, if a surah's page is open (reader-handle.ts). */
  reader(): ReaderHandle | null;
  willPlay(surah: number, ayah: number): void;
  dropPlayIntent(): void;
  /** Opens an app page. */
  open(href: string): void;
  /** The phone's recitation player, wherever it plays. */
  listen(action: ListenControl): void;
  /** Reads the meaning the reader shows for an ayah in the phone's Bengali voice. */
  readMeaning(surah: number, ayah: number): void;
};

/** Whether `prayer` is ticked on `day`, whatever an older state holds. */
function ticked(s: AppState, day: string, prayer: PrayerName): boolean {
  const tracks = s.tracks && typeof s.tracks === "object" ? s.tracks : {};
  const list = Object.prototype.hasOwnProperty.call(tracks, day) ? tracks[day] : undefined;
  return Array.isArray(list) && list.includes(prayer);
}

/** The saved bookmarks, whatever an older state holds. */
const bookmarksOf = (s: AppState): string[] => (Array.isArray(s.bookmarks) ? s.bookmarks : []);

/** `s` with the bookmark `key` there (`on`) or not, as the reader's bookmark button leaves it. */
export function withBookmark(s: AppState, key: string, on: boolean): AppState {
  const list = bookmarksOf(s);
  if (list.includes(key) === on) return s;
  return { ...s, bookmarks: on ? [...list, key] : list.filter((b) => b !== key) };
}

/**
 * Makes the change; what takes it back, or null when nothing changed (it was so already, or the store refused it)
 * or when it can't sensibly be taken back (a recitation stopped, a meaning read).
 */
export function applyEffect(e: Effect, d: EffectDeps): Undo | null {
  switch (e.kind) {
    case "tick": {
      // only if the prayer isn't already so: a tick is a toggle
      if (ticked(d.state(), e.day, e.prayer) === e.on) return null;
      d.toggleTrack(e.day, e.prayer);
      return () => {
        if (ticked(d.state(), e.day, e.prayer) === e.on) d.toggleTrack(e.day, e.prayer);
      };
    }
    case "qadaMadeUp": {
      // the counter makes none up from nothing (qada.ts madeUp): then nothing changed, and nothing is taken back
      if ((qadaOf(d.state().qada).left[e.what] ?? 0) <= 0) return null;
      d.qadaMadeUp(e.what, e.today, 1);
      return () => d.qadaMadeUp(e.what, e.today, -1);
    }
    case "settings": {
      const was = d.state().settings;
      const before: Record<string, unknown> = {};
      for (const k of Object.keys(e.patch)) before[k] = was[k as keyof Settings];
      d.updateSettings(e.patch);
      return () => d.updateSettings(before as Partial<Settings>);
    }
    case "theme": {
      // the app shell puts the state's theme on the page (app-shell.tsx applyTheme)
      const before = d.state().theme;
      if (before === e.theme) return null;
      d.update((s) => ({ ...s, theme: e.theme }));
      return () => d.update((s) => ({ ...s, theme: before }));
    }
    case "listenRate": {
      const s = d.state();
      if (listenPrefs(s.listen).rate === e.rate) return null;
      const before = s.listen && typeof s.listen === "object" ? s.listen.rate : undefined;
      d.setListen({ rate: e.rate });
      return () => d.setListen({ rate: before });
    }
    case "reciter": {
      const before = d.state().reciter;
      if (before === e.id) return null;
      d.setReciter(e.id);
      // exactly as it was, an unset reciter too (recitation.ts reciterOf reads it as Alafasy)
      return () => d.update((s) => ({ ...s, reciter: before }));
    }
    case "pause": {
      const s = d.state();
      const before = { pause: s.settings.pause ?? null, pauses: s.pauses };
      d.setPause(e.pause, e.today, e.day);
      // the pause and the noted paused days as they were; the reminders arranged again
      return () => d.update((st) => ({ ...st, settings: { ...st.settings, pause: before.pause }, pauses: before.pauses }), { sync: true });
    }
    case "khatmStart": {
      const before = khatmOf(d.state().khatm);
      d.startKhatm(e.plan);
      return () => {
        if (before) d.startKhatm(before);
        else d.endKhatm();
      };
    }
    case "khatmMark": {
      const k = khatmOf(d.state().khatm);
      if (!k) return null;
      const was = k.read[String(e.para)];
      if (Boolean(was) === e.read) return null;
      d.markKhatm(e.para, e.read, e.today);
      // a mark taken off goes back with the day it was given
      return () => d.markKhatm(e.para, !e.read, was ?? e.today);
    }
    case "bookmark": {
      if (bookmarksOf(d.state()).includes(e.key) === e.on) return null;
      d.update((s) => withBookmark(s, e.key, e.on));
      return () => d.update((s) => withBookmark(s, e.key, !e.on));
    }
    case "play": {
      const r = d.reader();
      if (r && r.surah === e.surah) r.play(e.ayah);
      else {
        // the surah's page plays it once its ayahs are there
        d.willPlay(e.surah, e.ayah);
        d.open(quranHref(e.surah, e.ayah > 1 ? e.ayah : undefined));
      }
      return () => {
        d.dropPlayIntent();
        const now = d.reader();
        if (now && now.surah === e.surah) now.stop();
        else d.listen("stop");
      };
    }
    case "listen": {
      d.listen(e.action);
      if (e.action === "pause") return () => d.listen("resume");
      if (e.action === "resume") return () => d.listen("pause");
      // a recitation stopped is not started again
      return null;
    }
    case "speakMeaning": {
      d.readMeaning(e.surah, e.ayah);
      return null;
    }
  }
}

/**
 * Whether the change makes a sound: then it is made once the answer has been said and the voice has let the
 * phone's sound go, or the recitation would cut the answer off.
 */
export function makesSound(e: Effect): boolean {
  return e.kind === "play" || e.kind === "speakMeaning" || (e.kind === "listen" && e.action === "resume");
}

/* ───────────────────────────── the real ones ───────────────────────────── */

/** The owner name of the meaning read aloud (speak.ts): a new reading, a "শুনুন" or the reader's listening replaces it. */
export const MEANING_VOICE = "voice-meaning";

/**
 * The meaning of an ayah as the reader shows it: from the page when it shows that surah (the translation chosen,
 * as on screen), else from the app's own copy of the surah in the translation chosen (Zakaria's if it lacks it).
 */
export async function meaningOf(surah: number, ayah: number): Promise<string> {
  const r = readerHandle();
  if (r && r.surah === surah && typeof document !== "undefined") {
    const shown = document.getElementById(String(ayah))?.querySelector("[data-meaning]")?.textContent?.trim();
    if (shown) return shown;
  }
  const t: Translation = getAppState().settings.translation ?? "zakaria";
  try {
    const d = await getJson<Partial<Record<Translation, string[]>>>(surahDataUrl(surah, t === "zakaria" ? ["zakaria"] : [t, "zakaria"]));
    return d[t]?.[ayah - 1] ?? d.zakaria?.[ayah - 1] ?? "";
  } catch {
    return "";
  }
}

/**
 * Reads the meaning of an ayah aloud in the phone's Bengali voice, at the reading speed chosen (never its Arabic:
 * speech.ts). `done` hears whether it was read: false when there was nothing to read or no voice to read it.
 */
export function readMeaning(surah: number, ayah: number, done?: (read: boolean) => void): void {
  void meaningOf(surah, ayah).then((text) => {
    const words = speechOf(text);
    if (!words) {
      done?.(false);
      return;
    }
    const title = `সূরা ${SURAH_NAMES_BN[surah - 1] ?? bn(surah)}, আয়াত ${bn(ayah)}`;
    speak(MEANING_VOICE, words, listenPrefs(getAppState().listen).rate, title, (why) => done?.(why !== "error"));
  });
}

/**
 * The real ones: the store's functions, the reader on screen, the phone's player. `open` opens a page (the
 * router's push); `meaningRead` hears whether a meaning asked for could be read.
 */
export function appEffects(open: (href: string) => void, meaningRead?: (read: boolean) => void): EffectDeps {
  return {
    state: getAppState,
    update,
    updateSettings,
    toggleTrack: (day, prayer) => void toggleTrack(day, prayer),
    qadaMadeUp,
    setListen,
    setReciter,
    setPause,
    startKhatm,
    endKhatm,
    markKhatm,
    reader: readerHandle,
    willPlay: (surah, ayah) => willPlay(surah, ayah),
    dropPlayIntent,
    open,
    listen: (action) => {
      if (IS_APP) {
        // the reader's player is the phone's in the app: its page follows the player's news
        void import("@/lib/recitation-native").then((m) => m.controlListening(action)).catch(() => {});
        return;
      }
      // the website's reader plays on its page
      const r = readerHandle();
      if (!r) return;
      const state = r.state();
      if (action === "stop") r.stop();
      else if ((action === "pause" && state === "playing") || (action === "resume" && state === "paused")) r.toggle();
    },
    readMeaning: (surah, ayah) => readMeaning(surah, ayah, meaningRead),
  };
}
