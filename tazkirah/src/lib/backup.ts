/**
 * "ব্যাকআপ ফাইল রাখুন" and "ব্যাকআপ থেকে ফেরত আনুন" (components/backup-ui.tsx): the person's own state in one
 * JSON file, with the format's version and the date it was made. It holds the settings (the reminders',
 * the place, the reading sizes), the bookmarks and the reading place, the prayers' ticks and "আজ করেছি",
 * the paused days, the make-up counts, the alarm, silence, audio and full-screen choices, the reciter and
 * the listening choices, the theme, who the phone is set up for, the khatm plan with its paras read, and
 * voice control's two choices.
 * Never the device's own: its random key on the server, its push subscription, its email and whether that
 * is verified, how far its setup went, or what was opened on it (the phone maker's page, the days the app
 * was opened for the automatic qada count). Reading one back checks all of it: the
 * format and its version, then every field through the same reading the store gives it (sanitizeSettings,
 * alarmPrefs, quietPrefs, qadaOf, reciterOf, listenPrefs, presetWasOf, khatmOf, voicePrefs), anything missing filled
 * in as a new state has it (store.ts filled), and migrate. A file that isn't one, or is damaged, is refused
 * whole: nothing changes. Pure.
 */
import { filled, migrate, type AppState } from "./store";
import { PRAYERS, dateKey, sanitizeSettings } from "./settings";
import type { PrayerName } from "@/content/deeds";
import { alarmPrefs } from "./wake-plan";
import { quietPrefs } from "./quiet-plan";
import { qadaOf } from "./qada";
import { openedWith, qadaRestored, qadaRunsAt } from "./qada-auto";
import { prayerDayOf } from "./prayer";
import { reciterOf } from "./recitation";
import { listenPrefs } from "./listen-plan";
import { voicePrefs } from "./voice/prefs";
import { forWhomOf, presetWasOf } from "./for-whom";
import { khatmOf } from "./khatm";
import { isDoneKey } from "./schedule";
import { ymdIn, ymdKey } from "./time";

/** What every backup file says it is. */
export const BACKUP_APP = "tazkirah";
/** This version's format; a file of a higher one comes from a newer version of the app. */
export const BACKUP_FORMAT = 1;
/** A backup is a few kilobytes: a file far larger is not one. */
export const BACKUP_MAX_BYTES = 1_000_000;

/** A backup that has been read and checked: when it was made, and what it holds (each field read as the store reads it). */
export type Backup = { date: Date; state: Partial<AppState> };

export type BackupError = "broken" | "foreign" | "newer" | "large";

/** Why a file was refused, in plain words; nothing changes in any of these. */
export const BACKUP_ERRORS: Record<BackupError | "unreadable", string> = {
  broken: "ফাইলটি পড়া গেল না; এটি নষ্ট হয়ে থাকতে পারে। কিছুই বদলানো হয়নি।",
  foreign: "এটি তাযকিরাহর ব্যাকআপ ফাইল নয়। কিছুই বদলানো হয়নি।",
  newer: "ফাইলটি তাযকিরাহর নতুন সংস্করণে বানানো; এই সংস্করণ এটি পড়তে পারে না। অ্যাপ হালনাগাদ করে আবার চেষ্টা করুন। কিছুই বদলানো হয়নি।",
  large: "ফাইলটি অনেক বড়, এটি তাযকিরাহর ব্যাকআপ নয়। কিছুই বদলানো হয়নি।",
  unreadable: "ফাইলটি খোলা গেল না। কিছুই বদলানো হয়নি।",
};

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const whole = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** A saved bookmark ("q:2:255"; a few parts of plain letters and digits). */
const BOOKMARK = /^[a-z]+(?::[A-Za-z0-9_.-]+){1,3}$/;

function bookmarksOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((b): b is string => typeof b === "string" && b.length <= 64 && BOOKMARK.test(b)))].slice(0, 5000);
}

function lastReadOf(v: unknown): AppState["lastRead"] {
  return isRecord(v) && whole(v.surah, 1, 114) && whole(v.ayah, 1, 286) ? { surah: v.surah, ayah: v.ayah } : null;
}

/** The newest `keep` real dates of a record, each value read by `read` (left out when it gives nothing). */
function byDay<T>(v: unknown, keep: number, read: (x: unknown) => T | null): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isRecord(v)) return out;
  const days = Object.keys(v).filter((k) => dateKey(k) !== null).sort().slice(-keep);
  for (const day of days) {
    const x = read(v[day]);
    if (x !== null) out[day] = x;
  }
  return out;
}

/** The prayers ticked as prayed: the last 60 days, as the store keeps them (toggleTrack). */
function tracksOf(v: unknown): AppState["tracks"] {
  return byDay(v, 60, (x) => (Array.isArray(x) ? [...new Set(x.filter((p): p is PrayerName => PRAYERS.includes(p as PrayerName)))] : null));
}

/** "আজ করেছি": the last 3 days, as the store keeps them (toggleDone), and only marks it can make. */
function doneOf(v: unknown): NonNullable<AppState["done"]> {
  return byDay(v, 3, (x) => (Array.isArray(x) ? [...new Set(x.filter((k): k is string => typeof k === "string" && k.length <= 64 && isDoneKey(k)))] : null));
}

/** The paused days the week strip greys: real dates in order, the last 20 at most. */
function pausesOf(v: unknown): NonNullable<AppState["pauses"]> {
  if (!Array.isArray(v)) return [];
  return v
    .filter(isRecord)
    .map((p) => ({ from: dateKey(p.from), until: dateKey(p.until) }))
    .filter((p): p is { from: string; until: string } => p.from !== null && p.until !== null && p.from <= p.until)
    .slice(-20);
}

const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list.includes(v as T) ? (v as T) : undefined);

/**
 * Everything a backup holds, and how each is read back: as the store and the modules that read it do,
 * with the default where a value is missing or unknown. `undefined`: left out (the store's own default).
 * Field names not listed here are never written, and never read from a file.
 */
const KEPT: { [K in keyof AppState]?: (v: unknown) => AppState[K] | undefined } = {
  settings: (v) => sanitizeSettings(v),
  bookmarks: bookmarksOf,
  lastRead: lastReadOf,
  tracks: tracksOf,
  done: doneOf,
  pauses: pausesOf,
  qada: (v) => (v === undefined ? undefined : qadaOf(v)),
  theme: (v) => oneOf(v, ["system", "light", "dark"] as const) ?? "system",
  overlay: (v) => v !== false,
  screen: (v) => oneOf(v, ["salah", "all", "off"] as const),
  recite: (v) => v === true,
  speak: (v) => v === true,
  sayTitle: (v) => oneOf(v, ["off", "first", "only"] as const),
  loud: (v) => (typeof v === "boolean" ? v : undefined),
  alarm: (v) => (v === undefined ? undefined : alarmPrefs(v)),
  quiet: (v) => (v === undefined ? undefined : quietPrefs(v)),
  reciter: (v) => (v === undefined ? undefined : reciterOf(v)),
  listen: (v) => (v === undefined ? undefined : listenPrefs(v)),
  forWhom: (v) => (v === undefined ? undefined : forWhomOf(v)),
  presetWas: (v) => (v === undefined ? undefined : presetWasOf(v)),
  // the khatm plan: none when it isn't one (khatm.ts khatmOf)
  khatm: (v) => (v === undefined ? undefined : khatmOf(v)),
  // voice control's choices (voice/prefs.ts)
  voice: (v) => (v === undefined ? undefined : voicePrefs(v)),
  migrated: (v) => (whole(v, 0, 1000) ? v : 0),
};

/** The backup file's text: the format, the time it was made, and the state's own fields (KEPT). */
export function makeBackup(s: AppState, now: Date): string {
  const state: Record<string, unknown> = {};
  for (const k of Object.keys(KEPT)) {
    const v = (s as Record<string, unknown>)[k];
    if (v !== undefined) state[k] = v;
  }
  return JSON.stringify({ app: BACKUP_APP, format: BACKUP_FORMAT, date: now.toISOString(), state }, null, 1);
}

/** "tazkirah-backup-2026-12-03.json": the date where the user lives. */
export function backupName(now: Date, tz?: string): string {
  let day: string;
  try {
    day = ymdKey(ymdIn(now, tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone));
  } catch {
    day = now.toISOString().slice(0, 10);
  }
  return `tazkirah-backup-${day}.json`;
}

/** A file's text read and checked (see the top). Refused whole when it isn't a backup of this app, or is damaged. */
export function readBackup(text: string): { ok: true; backup: Backup } | { ok: false; error: BackupError } {
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "broken" };
  if (text.length > BACKUP_MAX_BYTES) return { ok: false, error: "large" };
  let data: unknown;
  try {
    // a byte-order mark, as some editors save it, is no part of the JSON
    data = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    return { ok: false, error: "broken" };
  }
  if (!isRecord(data) || data.app !== BACKUP_APP) return { ok: false, error: "foreign" };
  if (!whole(data.format, 1, Number.MAX_SAFE_INTEGER)) return { ok: false, error: "broken" };
  if (data.format > BACKUP_FORMAT) return { ok: false, error: "newer" };
  const date = typeof data.date === "string" ? new Date(data.date) : null;
  if (!date || Number.isNaN(date.getTime())) return { ok: false, error: "broken" };
  const saved = data.state;
  if (!isRecord(saved) || !isRecord(saved.settings)) return { ok: false, error: "broken" };
  const state: Record<string, unknown> = {};
  for (const [k, read] of Object.entries(KEPT) as [string, (v: unknown) => unknown][]) {
    if (!has(saved, k)) continue;
    const v = read(saved[k]);
    if (v !== undefined) state[k] = v;
  }
  return { ok: true, backup: { date, state: state as Partial<AppState> } };
}

/** What the page shows before asking: when the backup was made, its place, how many deeds and bookmarks. */
export function backupPreview(b: Backup): { date: Date; place: string | null; deeds: number; bookmarks: number } {
  const s = b.state;
  return { date: b.date, place: s.settings?.place?.label ?? null, deeds: s.settings?.deeds.length ?? 0, bookmarks: s.bookmarks?.length ?? 0 };
}

/**
 * The state after restoring `b` on this device at `now`: what the backup holds replaces this device's (what
 * it lacks comes back as a new state has it), while the device's own stays: its key, notifications, email,
 * how far its setup went, the maker's page and the days the app was opened on it, and anything a backup
 * doesn't hold. Then migrate. The automatic qada count, if it runs, begins again at `now`: the ticks the
 * file brings may lack later ones, so no day before the restore is counted from them, and no day already
 * settled, on this device or in the file, is looked at again (qada-auto.ts qadaRestored); and the app is in
 * front for the restore, so its prayer day is noted as opened (as qadaOnFront notes it).
 */
export function restoredState(current: AppState, b: Backup, now: Date = new Date()): AppState {
  const own: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(current)) if (!has(KEPT, k)) own[k] = v;
  const s = migrate(filled({ ...(own as Partial<AppState>), ...b.state }), now.getTime());
  if (s.qada === undefined) return s;
  const qada = qadaRestored(current.qada, s.qada, now);
  const day = qadaRunsAt(qada, now) && s.settings.place ? ymdKey(prayerDayOf(s.settings, now)) : null;
  return { ...s, qada, ...(day ? { openedDays: openedWith(s.openedDays, day) } : {}) };
}
