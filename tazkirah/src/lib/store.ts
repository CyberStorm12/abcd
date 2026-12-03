"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_SETTINGS, type Settings } from "./settings";
import type { PrayerName } from "@/content/deeds";
import { IS_APP } from "./target";
import { SETUP_VERSION } from "./setup";
// reminder control
import type { Pause } from "./settings";
import { addDays, parseYmd, ymdKey } from "./time";
import { madeUp, qadaOf } from "./qada";
// the automatic qada count
import { qadaAfterTick, qadaAfterUntick, qadaAnswered, qadaOnFront, qadaPutBack, qadaSwitched, qadaTakenBack, qadaUnanswered, type QadaAnswer } from "./qada-auto";
// who the phone is set up for
import { applyForWhom, type ForWhom, type PresetWas } from "./for-whom";
// the khatm plan
import { khatmOf, markPara, type Khatm } from "./khatm";
// voice control's choices
import { voicePrefs, type VoicePrefs } from "./voice/prefs";
import type { VoiceLang } from "./voice/types";

/**
 * Device-local state. The profile id is a random UUID that acts as the key for
 * this device's reminders on the server; nothing else identifies the user.
 */
export type AppState = {
  id: string;
  /** Has been through the setup at least once. */
  onboarded: boolean;
  /** Version of the setup last completed (the Android app opens only after the current one, see needsSetup). */
  setup: number;
  settings: Settings;
  email: string | null;
  emailStatus: "none" | "pending" | "verified";
  push: boolean;
  /** "2026-11-30" → prayers marked as prayed */
  tracks: Record<string, PrayerName[]>;
  bookmarks: string[];
  lastRead: { surah: number; ayah: number } | null;
  theme: "system" | "light" | "dark";
  /** Android app: show reminders over the whole screen (needs "display over other apps"). */
  overlay: boolean;
  /** Android app: recite a reminder's Quran ayahs as it comes (off unless the user turns it on). */
  recite: boolean;
  /** Android app: read a reminder's Bengali text aloud — an ayah's translation or a hadith (off unless turned on). */
  speak: boolean;
  /* ── reminder control: the full-screen choice, "আজ করেছি", the paused days, the make-up counter ── */
  /** Android app: which reminders cover the whole screen (notify-plan.ts screenChoice); unset in an older state, where `overlay` says it. */
  screen?: ScreenChoice;
  /** "আজ করেছি": "2026-12-02" → what was marked that day (schedule.ts doneKey); only the last few days are kept. */
  done?: Record<string, string[]>;
  /** The days reminders were paused (Settings.pause holds the pause itself), so the week strip never counts them as missed. */
  pauses?: PausedDays[];
  /** The private make-up (qada) counter (qada.ts): on this device only, never sent anywhere. */
  qada?: Qada;
  /**
   * The prayer days the app was in front on, while the automatic qada count runs (qada-auto.ts; the last 40),
   * and the days its question was answered "যোগ করুন" for: a day over that isn't here is asked about, never
   * counted by itself. This device's own: not in the backup.
   */
  openedDays?: string[];
  /* ── end of reminder control ── */
  /* ── alarm and sound (Android app; read through wake-plan.ts alarmPrefs and quiet-plan.ts quietPrefs, which fill in what is missing) ── */
  /** The Fajr and sehri alarms; missing parts are off. */
  alarm?: { fajr?: { on?: boolean; base?: "fajr" | "sunrise"; offset?: number }; sehri?: { on?: boolean } };
  /** The phone quiet for the mosque's jamaat: which ones, for how long (minutes), and Do Not Disturb rather than vibrate. */
  quiet?: {
    on?: Partial<Record<PrayerName | "jumuah" | "tarawih", boolean>>;
    minutes?: Partial<Record<"prayer" | "jumuah" | "tarawih", number>>;
    dnd?: boolean;
  };
  /** A prayer reminder's audio opens with its title said ("first"), or is only that ("only"); missing: "off". */
  sayTitle?: "off" | "first" | "only";
  /** The prayers' reminders with the app's own heavier tone and a long vibration ("জোরালো সতর্কতা"). */
  loud?: boolean;
  /** The phone maker's own page for apps running in the background has been opened from the app (phone-health.ts mayStop). */
  makerOpened?: boolean;
  /* ── end of alarm and sound ── */
  /* ── listening (read through recitation.ts reciterOf and listen-plan.ts listenPrefs, which fill in what is missing) ── */
  /** The reciter the Quran reader plays and downloads (recitation.ts RECITERS); missing: Alafasy. Reminders always recite Alafasy. */
  reciter?: string;
  /** How the reader's player goes on: each ayah's repeats, the meaning after it and its speed, and what comes at the end. */
  listen?: { repeat?: number; after?: string; meaning?: boolean; rate?: number };
  /* ── end of listening ── */
  /* ── who the phone is set up for (for-whom.ts; read through forWhomOf and presetWasOf) ── */
  /** The setup's "কার জন্য": the person themself, or a parent or another older person (a preset); missing: "self". */
  forWhom?: ForWhom;
  /** What the parent preset replaced, put back when "নিজের জন্য" is chosen again. */
  presetWas?: PresetWas;
  /* ── end of who the phone is set up for ── */
  /* ── the khatm plan (khatm.ts; read through khatmOf, which takes a missing or broken one for none) ── */
  /** The Quran khatm by para going on, or none (a new state's, and an older version's); on this device only. */
  khatm?: Khatm | null;
  /* ── end of the khatm plan ── */
  /** Voice control's choices (voice/prefs.ts; read through voicePrefs): the answers said aloud, and the language. On this device only. */
  voice?: { speak?: boolean; lang?: VoiceLang };
  /** One-time changes already made to state an older version saved (see migrate). */
  migrated?: number;
};

/* ── reminder control's types ── */
/** Which reminders cover the whole screen: the prayers' (schedule.ts PRAYER_DEEDS), all, or none. */
export type ScreenChoice = "salah" | "all" | "off";
/** Local dates, both inclusive. */
export type PausedDays = { from: string; until: string };
/** What the make-up counter counts: each prayer, and the fasts. */
export type QadaKind = PrayerName | "fast";
export type Qada = {
  on: boolean;
  /**
   * what is left of each: as the user typed it, changed by their own taps, and (with `auto`) one more for each
   * prayer left unticked once its day is over (qada-auto.ts); the fasts only ever by the user
   */
  left: Partial<Record<QadaKind, number>>;
  /** made up per day by "+১ আদায় করেছি", prayers and fasts apart: the pace for the estimate (only recent days are kept) */
  log: Record<string, { salah?: number; fast?: number }>;
  /** show when, at that pace, the rest would be made up */
  estimate: boolean;
  /* ── the automatic count (qada-auto.ts); a state saved before it has none of these: qadaOf fills them ── */
  /** "টিক না দেওয়া নামাজ নিজে থেকে যোগ হবে": on unless the person turned it off (it counts only while the counter is on) */
  auto?: boolean;
  /** when the automatic count began (epoch ms): no prayer whose time began earlier is ever added; null: never */
  since?: number | null;
  /** the last prayer day settled ("YYYY-MM-DD"): no day up to it is looked at again; null: none yet */
  settled?: string | null;
  /** the prayers added by themselves, by prayer day (the last QADA_ADDED_DAYS): the list to review and take back */
  added?: Record<string, PrayerName[]>;
  /** days over that the app was never opened on, waiting for the one question; asked once, either answer settles them */
  pending?: QadaRun[];
};
/** Days in a row (both dates inclusive) and the prayers each of them would add: all five when `prayers` is left out. */
export type QadaRun = { from: string; until: string; prayers?: PrayerName[] };
/** The counter as qadaOf reads it: every part there. */
export type QadaState = Required<Qada>;
/* ── end of reminder control's types ── */

const KEY = "tazkirah:v1";

/** In the Android app, nothing but the setup is shown until it is complete. */
export function needsSetup(s: AppState): boolean {
  return IS_APP && (!s.onboarded || s.setup < SETUP_VERSION);
}
const listeners = new Set<() => void>();
let state: AppState | null = null;

function fresh(): AppState {
  return {
    id: crypto.randomUUID(),
    onboarded: false,
    setup: 0,
    settings: { ...DEFAULT_SETTINGS },
    email: null,
    emailStatus: "none",
    push: false,
    tracks: {},
    bookmarks: [],
    lastRead: null,
    theme: "system",
    overlay: true,
    recite: false,
    speak: false,
    // no khatm plan until one is started (khatm.ts)
    khatm: null,
    // a new state needs no migration: choosing a place sets the Hijri adjustment (settings-parts.tsx placeDefaults),
    // and a counter turned on later begins its automatic count then (qada-auto.ts qadaSwitched)
    migrated: 2,
  };
}

/** The state's text as this tab last read or wrote it: another tab's write since shows as a difference (qadaFront). */
let lastRaw: string | null = null;

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    lastRaw = raw;
    if (raw) {
      const loaded = filled(JSON.parse(raw) as AppState);
      const s = migrate(loaded);
      if (s !== loaded) {
        persist(s);
        // the website's server keeps the settings its reminders go by; in the app this arranges them again
        if (s.settings !== loaded.settings) setTimeout(() => void syncProfile(), 0);
      }
      return s;
    }
  } catch {
    /* storage unavailable or corrupt — start fresh */
  }
  const s = fresh();
  persist(s);
  return s;
}

/**
 * A saved state with what it lacks filled in, as a new one has it (the settings from DEFAULT_SETTINGS); one
 * saved before the migrations counts as not migrated. Not yet migrated: load, and a restored backup
 * (backup.ts), run migrate after it.
 */
export function filled(parsed: Partial<AppState>): AppState {
  return { ...fresh(), migrated: 0, ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings } };
}

/**
 * One-time changes to state saved by an older version. 1: in Bangladesh the Hijri months usually begin
 * a day after Umm al-Qura, and the adjustment was hard to find, so a place there still on the default 0
 * gets −1 (choosing a place sets it now: settings-parts.tsx placeDefaults). 2: the make-up counter gets the
 * automatic count's parts (qada.ts qadaOf): its switch on; a counter that is on begins the count at `now`,
 * this version's first run, so nothing from before it is ever added; one that is off, once it is turned on.
 */
export function migrate(s: AppState, now: number = Date.now()): AppState {
  let out = s;
  if ((out.migrated ?? 0) < 1) {
    const tz = out.settings.place?.tz;
    const bd = (tz === "Asia/Dhaka" || tz === "Asia/Dacca") && out.settings.hijriAdjust === 0;
    out = { ...out, migrated: 1, settings: bd ? { ...out.settings, hijriAdjust: -1 } : out.settings };
  }
  if ((out.migrated ?? 0) < 2) out = { ...out, migrated: 2, ...(out.qada === undefined ? {} : { qada: qadaOf(out.qada, now) }) };
  return out;
}

function persist(s: AppState) {
  try {
    const raw = JSON.stringify(s);
    localStorage.setItem(KEY, raw);
    lastRaw = raw;
  } catch {
    /* private mode */
  }
}

export function getAppState(): AppState {
  if (!state) state = load();
  return state;
}

let syncTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => void syncProfile(), 700);
}

/** In the Android app, reminder scheduling hooks in here (see local-notify.ts). */
let appHook: (() => void) | null = null;
export function setAppHook(fn: () => void) {
  appHook = fn;
}

/** Hands the settings over: in the app to the reminders (always true), on the web to the server (whether it took them). */
export async function syncProfile(force = false): Promise<boolean> {
  const s = getAppState();
  if (IS_APP) {
    appHook?.();
    return true;
  }
  if (!s.onboarded && !force) return true;
  try {
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: s.id, settings: s.settings }),
    });
    return res.ok;
  } catch {
    return false; // offline: will sync on the next change
  }
}

export function update(fn: (s: AppState) => AppState, opts: { sync?: boolean } = {}) {
  const next = fn(getAppState());
  state = next;
  persist(next);
  listeners.forEach((l) => l());
  if (opts.sync) scheduleSync();
}

export function updateSettings(patch: Partial<Settings>) {
  update((s) => ({ ...s, settings: { ...s.settings, ...patch } }), { sync: true });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      state = load();
      cb();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

/** null during SSR / before hydration. */
export function useAppState(): AppState | null {
  return useSyncExternalStore(subscribe, getAppState, () => null);
}

export async function toggleTrack(day: string, prayer: PrayerName) {
  const s = getAppState();
  const current = s.tracks[day] ?? [];
  const done = !current.includes(prayer);
  const nextList = done ? [...current, prayer] : current.filter((p) => p !== prayer);
  // keep ~60 days locally
  const keys = Object.keys(s.tracks).sort().slice(-60);
  const tracks: AppState["tracks"] = {};
  for (const k of keys) tracks[k] = s.tracks[k];
  tracks[day] = nextList;
  // the automatic qada count (qada-auto.ts) follows a tick given or taken away later, for a day already settled:
  // a tick takes back the one it added, a tick taken away adds it as the settle would have
  const qada = done ? qadaAfterTick(s.qada, day, prayer) : qadaAfterUntick({ ...s, tracks }, day, prayer, new Date());
  update((st) => ({ ...st, tracks, ...(qada ? { qada } : {}) }));
  if (IS_APP) {
    appHook?.(); // drops the "time is running out" reminder for a ticked prayer
    return;
  }
  try {
    await fetch("/api/track", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: s.id, day, item: `salah:${prayer}`, done }),
    });
  } catch {
    /* offline */
  }
}

export function applyTheme(theme: AppState["theme"]) {
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}

/* ───────────── reminder control: full screen, "আজ করেছি", the pause, the make-up counter ───────────── */

/** Which reminders cover the whole screen; `overlay` follows (on for the prayers' and for all) for whatever reads it. */
export function setScreen(choice: ScreenChoice) {
  update((s) => ({ ...s, screen: choice, overlay: choice !== "off" }), { sync: true });
}

/** A prayer marked prayed on `day` unless it already is: "আদায় করেছি" on a reminder (its link's mark=1) only ever marks. */
export async function markPrayed(day: string, prayer: PrayerName) {
  if ((getAppState().tracks[day] ?? []).includes(prayer)) return;
  await toggleTrack(day, prayer);
}

/** Days of "আজ করেছি" kept: only today's and yesterday's matter to the reminders, and there is no history. */
const DONE_DAYS = 3;

/**
 * "আজ করেছি" for `key` (schedule.ts doneKey) on `day`, the date it is where the user lives, or that taken
 * back. That day's reminders of it still to come are then not sent: the phone's are arranged again, and
 * the website's server is told, as of a prayer's tick.
 */
export async function toggleDone(day: string, key: string) {
  const s = getAppState();
  const was = s.done ?? {};
  const list = Object.prototype.hasOwnProperty.call(was, day) && Array.isArray(was[day]) ? was[day] : [];
  const marked = !list.includes(key);
  const done: Record<string, string[]> = {};
  for (const k of Object.keys(was).filter((k) => k !== day && /^\d{4}-\d{2}-\d{2}$/.test(k)).sort().slice(1 - DONE_DAYS)) done[k] = was[k];
  done[day] = marked ? [...list, key] : list.filter((x) => x !== key);
  update((st) => ({ ...st, done }));
  if (IS_APP) {
    appHook?.();
    return;
  }
  try {
    await fetch("/api/track", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: s.id, day, item: `done:${key}`, done: marked }),
    });
  } catch {
    /* offline */
  }
}

/** How long the paused days are kept for the week strip. */
const PAUSED_DAYS_KEPT = 14;

/**
 * The noted paused days after setting `pause` on `today` (the local date), in prayer day `day` (prayer.ts
 * prayerDayOf: before Fajr, the day before; the days are prayer days, as the ticks are): a new pause from
 * that day, a change to the one going on (from when it began), or (null, or a last day already past) the one
 * going on ended now. A day with a pause in it, however short, is a paused day: the one it began on, and the
 * one it ended on, so that neither the week strip nor the automatic qada count (qada-auto.ts) counts a
 * prayer of it as missed. Only the last two weeks are kept.
 */
export function pausedDaysAfter(was: PausedDays[] | undefined, pause: Pause | null, today: string, day: string = today): PausedDays[] {
  const list = Array.isArray(was) ? was : [];
  const last = list[list.length - 1];
  const going = last && last.until >= today ? last : null;
  const out = going ? list.slice(0, -1) : [...list];
  if (pause && pause.until >= today) out.push({ from: going ? going.from : day, until: pause.until });
  else if (going && going.from <= day) out.push({ from: going.from, until: day });
  const keep = ymdKey(addDays(parseYmd(today), -PAUSED_DAYS_KEPT));
  return out.filter((p) => p.until >= keep);
}

/**
 * Pauses the reminders through `pause.until`, changes the pause going on, or (null) ends it now; `day`: the
 * prayer day it is (pausedDaysAfter). Every channel follows at once: the phone's reminders are arranged
 * again, the website's server is told.
 */
export function setPause(pause: Pause | null, today: string, day: string = today) {
  update((s) => ({
    ...s,
    settings: { ...s.settings, pause: pause && pause.until >= today ? pause : null },
    pauses: pausedDaysAfter(s.pauses, pause, today, day),
  }));
  void syncProfile();
}

/** Whether reminders were paused on `day` (the week strip's, and the automatic qada count's): pause.ts. */
export { pausedOn } from "./pause";

/** Changes the make-up counter (never synced: it stays on this device). */
export function updateQada(fn: (q: Qada) => Qada) {
  update((s) => ({ ...s, qada: fn(qadaOf(s.qada)) }));
}

/** "+১ আদায় করেছি" for one prayer (or fast) on `today`, or (−1) that tap taken back. */
export function qadaMadeUp(kind: QadaKind, today: string, step: 1 | -1 = 1) {
  updateQada((q) => madeUp(q, kind, today, step));
}

/* the automatic count (qada-auto.ts): all on this device, never sent */

/** What is stored, when another tab changed it since this one read it: a count is never made from an older state. */
function readAgain() {
  try {
    if (state && localStorage.getItem(KEY) !== lastRaw) {
      state = load();
      listeners.forEach((l) => l());
    }
  } catch {
    /* storage unavailable: this tab's own state */
  }
}

/**
 * The app is in front (components/app-shell.tsx: on loading, on coming back, and each minute while it stays,
 * so Fajr passing while it is open counts): the prayer day is noted as one the app was opened on, and the days
 * over are settled. Starts from what is stored, in case another tab changed it since this one read it; writes
 * only when something changes.
 */
export function qadaFront(now: Date = new Date()) {
  readAgain();
  const next = qadaOnFront(getAppState(), now);
  if (next) update((s) => ({ ...s, ...next }));
}

/** The counter's switch (`on`) or "টিক না দেওয়া নামাজ নিজে থেকে যোগ হবে" (`auto`) turned on or off (qada-auto.ts qadaSwitched). */
export function setQadaSwitch(patch: { on?: boolean; auto?: boolean }, now: Date = new Date()) {
  update((s) => ({ ...s, ...qadaSwitched(s, patch, now) }));
}

/**
 * The question about the days the app wasn't opened on, answered: "যোগ করুন" (true) or "যোগ করবেন না"; what
 * the answer did, for "ফেরান" (unanswerQada), or null when no question waits (another tab answered it).
 */
export function answerQada(yes: boolean, now: Date = new Date()): QadaAnswer | null {
  readAgain();
  const done = qadaAnswered(getAppState(), yes, now);
  if (!done) return null;
  update((s) => ({ ...s, qada: done.qada, openedDays: done.openedDays }));
  return done.answer;
}

/** "ফেরান" after answering: what the answer did taken back, and the question asked again. */
export function unanswerQada(answer: QadaAnswer, now: Date = new Date()) {
  readAgain();
  update((s) => ({ ...s, ...qadaUnanswered(s, answer, now) }));
}

/** "বাদ দিন" on one prayer the count added on `day`: one less, and off the list. Whether its count went down (none stays none). */
export function takeBackQada(day: string, prayer: PrayerName): boolean {
  const q = qadaOf(getAppState().qada);
  const next = qadaTakenBack(q, day, prayer);
  update((s) => ({ ...s, qada: next }));
  return (next.left[prayer] ?? 0) < (q.left[prayer] ?? 0);
}

/** "ফেরান": that take back undone; one more again only if it made one less (`lowered`). */
export function putBackQada(day: string, prayer: PrayerName, lowered = true) {
  update((s) => ({ ...s, qada: qadaPutBack(qadaOf(s.qada), day, prayer, lowered) }));
}

/* ───────────── listening: the reader's reciter and how it goes on ───────────── */

/** The reciter the reader plays (recitation.ts); never synced: it stays on this device. */
export function setReciter(id: string) {
  update((s) => ({ ...s, reciter: id }));
}

/** Changes how the reader's player goes on (listen-plan.ts ListenPrefs); never synced. */
export function setListen(patch: NonNullable<AppState["listen"]>) {
  update((s) => ({ ...s, listen: { ...(s.listen && typeof s.listen === "object" ? s.listen : {}), ...patch } }));
}

/* ───────────── who the phone is set up for ───────────── */

/** "নিজের জন্য" or "মা-বাবার জন্য" (for-whom.ts): the preset applied or put back, and the reminders arranged again. */
export function setForWhom(who: ForWhom) {
  update((s) => applyForWhom(s, who, IS_APP), { sync: true });
}

/* ───────────── the khatm plan ───────────── */

/** Starts a khatm plan (khatm.ts newKhatm) in place of any other; never synced: it stays on this device. */
export function startKhatm(plan: Khatm) {
  update((s) => ({ ...s, khatm: plan }));
}

/** A para of the plan going on marked read on `today` (the date where the user lives), or the mark taken back. */
export function markKhatm(para: number, read: boolean, today: string) {
  update((s) => {
    const k = khatmOf(s.khatm);
    return k ? { ...s, khatm: markPara(k, para, read, today) } : s;
  });
}

/** No plan any more, and its marks gone. */
export function endKhatm() {
  update((s) => ({ ...s, khatm: null }));
}

/* ───────────── voice control ───────────── */

/** "উত্তর মুখে বলুন" or "ভয়েসের ভাষা" changed (voice/prefs.ts); never synced: it stays on this device. */
export function setVoice(patch: Partial<VoicePrefs>) {
  update((s) => ({ ...s, voice: { ...voicePrefs(s.voice), ...patch } }));
}
