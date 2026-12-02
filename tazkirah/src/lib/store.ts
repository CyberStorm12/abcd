"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_SETTINGS, type Settings } from "./settings";
import type { PrayerName } from "@/content/deeds";
import { IS_APP } from "./target";
import { SETUP_VERSION } from "./setup";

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
  /** One-time changes already made to state an older version saved (see migrate). */
  migrated?: number;
};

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
    // a new state needs no migration: choosing a place sets the Hijri adjustment (settings-parts.tsx placeDefaults)
    migrated: 1,
  };
}

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      const loaded: AppState = { ...fresh(), migrated: 0, ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings } };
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
 * One-time changes to state saved by an older version. 1: in Bangladesh the Hijri months usually begin
 * a day after Umm al-Qura, and the adjustment was hard to find, so a place there still on the default 0
 * gets −1 (choosing a place sets it now: settings-parts.tsx placeDefaults).
 */
export function migrate(s: AppState): AppState {
  if ((s.migrated ?? 0) >= 1) return s;
  const tz = s.settings.place?.tz;
  const bd = (tz === "Asia/Dhaka" || tz === "Asia/Dacca") && s.settings.hijriAdjust === 0;
  return { ...s, migrated: 1, settings: bd ? { ...s.settings, hijriAdjust: -1 } : s.settings };
}

function persist(s: AppState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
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
  update((st) => ({ ...st, tracks }));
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
