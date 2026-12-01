"use client";

/**
 * Full-screen reminders in the Android app (android/.../ReminderOverlayPlugin.java):
 * at reminder time the passage covers the screen, with what's behind it blurred, until it
 * has been read. With "display over other apps" this happens over any app; without it,
 * Android's full-screen notification does it whenever the phone is locked or its screen off.
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { PassageTone } from "@/content/deeds";

/** One reminder as the full-screen view shows it (the same verified text as its notification). */
export type OverlayReminder = {
  /** the id of the notification for the same reminder, which the full-screen one replaces */
  id: number;
  /** epoch ms */
  at: number;
  title: string;
  deed: string;
  text: string;
  citation: string;
  tone: PassageTone;
  toneLabel: string;
  url: string;
  /** cover the screen with it (the full-screen setting); false: only its recitation, with the notification */
  screen: boolean;
  /** its ayahs to recite, if the recitation setting is on and it is from the Quran: each ayah on several servers */
  audio?: string[][];
  /** read `text` aloud in Bengali (the Bengali-reading setting) */
  speak?: boolean;
};

interface ReminderOverlayPlugin {
  status(): Promise<{ overlay: boolean; fullScreen: boolean; scheduled: number }>;
  /** Android's "Display over other apps" page for this app. */
  openOverlaySettings(): Promise<void>;
  /** Android 14+: the "full-screen notifications" page for this app. */
  openFullScreenSettings(): Promise<void>;
  /** The app's info page (some phones hide extra pop-up / lock-screen permissions there). */
  openAppSettings(): Promise<void>;
  schedule(options: { reminders: OverlayReminder[] }): Promise<void>;
  clear(): Promise<void>;
  test(options: { seconds: number; reminder: OverlayReminder }): Promise<void>;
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
};

export async function overlayStatus(): Promise<OverlayStatus> {
  try {
    const s = await ReminderOverlay.status();
    return { available: true, overlay: s.overlay, fullScreen: s.fullScreen };
  } catch {
    return { available: false, overlay: false, fullScreen: false };
  }
}
