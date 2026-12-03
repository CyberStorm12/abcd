"use client";

/**
 * Hands the home-screen widget its days (widget.ts) as the reminders are arranged and as the app comes to the
 * front (local-notify.ts). Android keeps them (android/.../WidgetPlugin.java) for the widget to read until the
 * next time; the widget asks for the app when they run out.
 */
import { registerPlugin } from "@capacitor/core";
import type { AppState } from "./store";
import { widgetSchedule, widgetText } from "./widget";

interface PrayerWidgetPlugin {
  /** Keeps `text` for the widget and shows it at once on every widget on the home screen. */
  set(options: { text: string }): Promise<void>;
}

const Native = registerPlugin<PrayerWidgetPlugin>("PrayerWidget");

/** The text last handed over in this run of the app: the same again isn't sent. */
let handed = "";

/** Never throws: a phone without widgets, or an older app without the plugin, simply keeps what it had. */
export async function handWidget(s: AppState, now: Date): Promise<void> {
  try {
    const text = widgetText(widgetSchedule(s.settings, now));
    if (text === handed) return;
    await Native.set({ text });
    handed = text;
  } catch {
    /* tried again the next time */
  }
}
