"use client";

/**
 * The Android app's own reminder chain (android/.../ReminderOverlayPlugin.java). The app works out
 * the reminders of the coming weeks (notify-plan.ts) and hands them over; Android delivers each one
 * when it is due, also with the app closed: its notification and, per the user's settings, the
 * passage over the whole screen, with what's behind it blurred, until it has been read. With
 * "display over other apps" that happens over any app; without it, Android's full-screen
 * notification does it whenever the phone is locked or its screen off.
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { PassageTone } from "@/content/deeds";

/** One reminder as the phone delivers it: its notification and its full-screen view, with the same verified text. */
export type OverlayReminder = {
  /** its notification's id (see notificationId; TEST_ID for a test) */
  id: number;
  /** epoch ms */
  at: number;
  title: string;
  deed: string;
  /** the passage, as the full-screen view shows it and Bengali reading reads it */
  text: string;
  citation: string;
  tone: PassageTone;
  toneLabel: string;
  url: string;
  /**
   * cover the screen with it, by the full-screen choice for its deed (all, the prayers' only, or none:
   * notify-plan.ts coversScreen); false: its notification, and its audio if that is on
   */
  screen: boolean;
  /** its ayahs to recite, if the recitation setting is on and it is from the Quran: each ayah on several servers */
  audio?: string[][];
  /** read `text` aloud in Bengali (the Bengali-reading setting) */
  speak?: boolean;
  /** the notification's line: “short quote” — citation */
  body: string;
  /** the notification opened out: “full quote” — citation */
  largeBody: string;
  /** under the opened-out notification: the deed */
  summary: string;
};

/** A reminder the phone holds, as a list of upcoming reminders shows it. */
export type ScheduledReminder = { id: number; at: number; title: string; body: string; url: string };

type Opened = { opened: boolean };

interface ReminderOverlayPlugin {
  /**
   * overlay: "display over other apps"; fullScreen: full-screen notifications (Android 14+ can turn them off);
   * scheduled: reminders still to come; notifications: the app's notifications and its reminder channel are on;
   * exact: reminders can come at the exact minute (Android 12+ "Alarms & reminders").
   */
  status(): Promise<{ overlay: boolean; fullScreen: boolean; scheduled: number; notifications: boolean; exact: boolean }>;
  /** Android's "Display over other apps" page for this app. Every open… resolves whether a settings page opened. */
  openOverlaySettings(): Promise<Opened>;
  /** Android 14+: the "full-screen notifications" page for this app (else its info page). */
  openFullScreenSettings(): Promise<Opened>;
  /** The app's info page (some phones hide extra pop-up / lock-screen permissions there). */
  openAppSettings(): Promise<Opened>;
  /** The app's notification settings (its reminder channel's, if only that is off). */
  openNotificationSettings(): Promise<Opened>;
  /** Replaces every reminder the phone holds, in one go, and arms the next one; `until`: see Plan.until. */
  schedule(options: { reminders: OverlayReminder[]; until: number }): Promise<void>;
  /** Drops every reminder the phone holds, and their alarms (a test on its way still comes). */
  clear(): Promise<void>;
  /** One reminder `seconds` from now, delivered just as a scheduled one is, whatever the phone holds. */
  test(options: { seconds: number; reminder: OverlayReminder }): Promise<void>;
  /** The reminders still to come: how many, when the last one is, and the first `limit` of them. */
  list(options: { limit: number }): Promise<{ count: number; until: number | null; reminders: ScheduledReminder[] }>;
  addListener(event: "open", listener: (data: { url: string }) => void): Promise<PluginListenerHandle>;
}

export const ReminderOverlay = registerPlugin<ReminderOverlayPlugin>("ReminderOverlay");

export type OverlayStatus = {
  /** false outside the Android app */
  available: boolean;
  /** "display over other apps": the screen can be covered at any time */
  overlay: boolean;
  /** full-screen notifications: the screen is covered when the phone is locked */
  fullScreen: boolean;
  /** the app's notifications are on, and so is its reminder channel */
  notifications: boolean;
  /** reminders can come at the exact minute */
  exact: boolean;
};

export async function overlayStatus(): Promise<OverlayStatus> {
  try {
    const s = await ReminderOverlay.status();
    return { available: true, overlay: s.overlay, fullScreen: s.fullScreen, notifications: s.notifications !== false, exact: s.exact !== false };
  } catch {
    return { available: false, overlay: false, fullScreen: false, notifications: false, exact: true };
  }
}
