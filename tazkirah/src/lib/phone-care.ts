"use client";

/**
 * Android app only: what the app asks of the phone beyond the reminders (android/.../PhoneCarePlugin.java).
 * The Fajr and sehri alarms (wake-plan.ts) and the jamaat silence (quiet-plan.ts) are worked out here and
 * handed over whenever the reminders are arranged (local-notify.ts), with the sound settings the reminders
 * follow natively and the Bengali size of the full-screen reminder's passage; and whether the phone lets the
 * reminders come (phone-health.ts), with the pages to fix it.
 */
import { registerPlugin } from "@capacitor/core";
import type { AppState } from "./store";
import { alarmPrefs, fitAlarms, wakePlan, type WakeAlarm } from "./wake-plan";
import { quietPlan, quietPrefs } from "./quiet-plan";
import { setSoundPrefs } from "./recitation-native";
import type { Health } from "./phone-health";
import { DAYS_AHEAD } from "./notify-plan";
import { SPEECH_RULES } from "./speech";

/** `page`: what opened — the maker's own page, the battery optimisation list, the app's info page, the Do Not Disturb access list. */
type Opened = { opened: boolean; page?: "maker" | "battery" | "app" | "access" };

interface PhoneCarePlugin {
  /** Replaces the alarms and arms the next (WakeAlarm.java). */
  alarms(options: { alarms: WakeAlarm[] }): Promise<void>;
  /** Replaces the jamaat windows (QuietTimes.java); `dnd`: Do Not Disturb rather than vibrate, where allowed. */
  quiet(options: { windows: { start: number; end: number }[]; dnd: boolean }): Promise<void>;
  /** Whether the app has Do Not Disturb access. */
  quietAccess(): Promise<{ dnd: boolean }>;
  openQuietAccess(): Promise<Opened>;
  health(): Promise<Health>;
  /** The battery optimisation list (else the app's info page). */
  openBattery(): Promise<Opened>;
  /** The phone maker's own page for apps that start and run in the background (else as openBattery). */
  openMaker(): Promise<Opened>;
  /** The alarms' notification category ("ফজর ও সাহরির অ্যালার্ম"), else the app's notification settings. */
  openAlarmSettings(): Promise<Opened>;
  /** The app's window keeps the screen on, or lets it turn off (keep-awake.ts). */
  keepScreenOn(options: { on: boolean }): Promise<void>;
  /** One buzz, `ms` long (1–1000): the dua counter's. Nothing on a phone without a vibrator. */
  vibrate(options: { ms: number }): Promise<void>;
  /** Hands pictures (PNG, base64) to the share sheet as files (share.ts); `shared`: the sheet opened. */
  shareImages(options: { images: string[] }): Promise<{ shared: boolean }>;
  /** How far magnetic north is from true north at a place today, in degrees east (qibla.tsx). */
  declination(options: { lat: number; lng: number }): Promise<{ declination: number }>;
  /** Starts the phone's compass ("heading" events, a few a second) until stopHeading; `available`: it has one. */
  startHeading(): Promise<{ available: boolean }>;
  stopHeading(): Promise<void>;
  addListener(event: "heading", fn: (h: Heading) => void): Promise<{ remove: () => Promise<void> }>;
}

/**
 * The phone's compass: `heading` in degrees from magnetic north, clockwise, as the phone's top points;
 * `accuracy`: 0 unreliable, 1 low, 2 medium, 3 high (Android's SensorManager), −1 not known yet; `tilt`:
 * degrees from lying flat (the heading holds only near flat).
 */
export type Heading = { heading: number; accuracy: number; tilt?: number };

const PhoneCare = registerPlugin<PhoneCarePlugin>("PhoneCare");

/**
 * Hands the phone the alarms, the jamaat windows and the sound settings, as `s` has them now, as far
 * ahead as the reminders (notify-plan.ts DAYS_AHEAD; opening the app adds the days after). The alarms
 * only while `alarms` (the setup done and notifications on: an alarm is stopped from its screen or its
 * notification), the windows while `quiet` (the setup done); no alarm, nor a snooze, in a window
 * (wake-plan.ts fitAlarms). Never throws: one that fails is left as it was on the phone, and the next
 * arrangement tries again.
 */
export async function handPhone(s: AppState, now: Date, on: { alarms: boolean; quiet: boolean }): Promise<void> {
  const prefs = quietPrefs(s.quiet);
  const windows = on.quiet ? quietPlan(s.settings, prefs, now, DAYS_AHEAD).map(({ start, end }) => ({ start, end })) : [];
  const alarms = on.alarms ? fitAlarms(wakePlan(s.settings, alarmPrefs(s.alarm), now, DAYS_AHEAD), windows) : [];
  await PhoneCare.alarms({ alarms }).catch(() => {});
  await PhoneCare.quiet({ windows, dnd: prefs.dnd }).catch(() => {});
  await setSoundPrefs({
    title: s.sayTitle === "first" || s.sayTitle === "only" ? s.sayTitle : "off",
    loud: s.loud === true,
    // the full-screen reminder's passage at the Bengali size chosen in the app (ReminderView clamps it too)
    textScale: textScaleOf(s.settings.bnScale),
    // what the phone's voice may read of a reminder: never its Arabic (RecitationService, SpeechRules)
    rules: SPEECH_RULES,
  });
}

/** The Bengali size as the phone's reminder screen takes it: 0.9–1.6, 1 for anything else. */
export function textScaleOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0.9, Math.min(1.6, v)) : 1;
}

/** What the phone reports (phone-health.ts); null outside the app, or from an app without it. */
export async function phoneHealth(): Promise<Health | null> {
  try {
    return await PhoneCare.health();
  } catch {
    return null;
  }
}

/** Whether the app has Do Not Disturb access; null when it couldn't be told. */
export async function dndAccess(): Promise<boolean | null> {
  try {
    return (await PhoneCare.quietAccess()).dnd;
  } catch {
    return null;
  }
}

const opening = (p: Promise<Opened>) => p.catch((): Opened => ({ opened: false }));

export const openBattery = () => opening(PhoneCare.openBattery());
export const openMaker = () => opening(PhoneCare.openMaker());
export const openAlarmSettings = () => opening(PhoneCare.openAlarmSettings());
export const openDndAccess = () => opening(PhoneCare.openQuietAccess());

/** The screen kept on (or not) while a reading page is open; nothing outside the app or on failure. */
export const keepScreenOn = (on: boolean) => PhoneCare.keepScreenOn({ on }).catch(() => {});

/** The dua counter's buzz (duas.tsx); nothing outside the app, or from an app without it. */
export const vibrate = (ms: number) => PhoneCare.vibrate({ ms }).catch(() => {});

/** Pictures to the share sheet as files (share.ts); false outside the app, or from an app without it. */
export async function shareImages(images: string[]): Promise<boolean> {
  try {
    return (await PhoneCare.shareImages({ images })).shared === true;
  } catch {
    return false;
  }
}

/** Magnetic declination at a place (degrees east of true north), or null outside the app. */
export async function declinationAt(lat: number, lng: number): Promise<number | null> {
  try {
    const d = (await PhoneCare.declination({ lat, lng })).declination;
    return typeof d === "number" && Number.isFinite(d) ? d : null;
  } catch {
    return null;
  }
}

/**
 * Follows the phone's compass until the returned stop is called; null when the phone has none (or outside
 * the app).
 */
export async function followHeading(fn: (h: Heading) => void): Promise<(() => void) | null> {
  try {
    const listener = await PhoneCare.addListener("heading", fn);
    const { available } = await PhoneCare.startHeading();
    if (!available) {
      void listener.remove();
      return null;
    }
    return () => {
      void listener.remove();
      void PhoneCare.stopHeading().catch(() => {});
    };
  } catch {
    return null;
  }
}
