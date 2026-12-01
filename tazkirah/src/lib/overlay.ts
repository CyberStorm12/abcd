"use client";

/**
 * Full-screen reminders in the Android app (android/.../ReminderOverlayPlugin.java):
 * at reminder time the passage covers the screen — over any app and the lock screen,
 * with what's behind it blurred — until it has been read.
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { PassageTone } from "@/content/deeds";

/** One reminder as the full-screen view shows it (the same verified text as its notification). */
export type OverlayReminder = {
  /** epoch ms */
  at: number;
  title: string;
  deed: string;
  text: string;
  citation: string;
  tone: PassageTone;
  toneLabel: string;
  url: string;
};

interface ReminderOverlayPlugin {
  status(): Promise<{ overlay: boolean; scheduled: number }>;
  /** Android's "Display over other apps" page for this app. */
  openOverlaySettings(): Promise<void>;
  /** The app's info page (some phones hide extra pop-up / lock-screen permissions there). */
  openAppSettings(): Promise<void>;
  schedule(options: { reminders: OverlayReminder[] }): Promise<void>;
  clear(): Promise<void>;
  test(options: { seconds: number; reminder: OverlayReminder }): Promise<void>;
  addListener(event: "open", listener: (data: { url: string }) => void): Promise<PluginListenerHandle>;
}

export const ReminderOverlay = registerPlugin<ReminderOverlayPlugin>("ReminderOverlay");

/** Whether this phone lets the app draw over other apps (false outside the Android app). */
export async function overlayAllowed(): Promise<boolean> {
  try {
    return (await ReminderOverlay.status()).overlay;
  } catch {
    return false;
  }
}
