"use client";

/**
 * Android app only: recitation through the phone's own media player (RecitationPlugin.java), for
 * when the web view can't play it. Each request carries a token; events for an older one are dropped.
 * Also the phone's media and alarm volume, and the sound settings the reminders follow natively.
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

/** "stopped": another app or a call took the audio, so the phone stopped it (not an error). */
export type State = "playing" | "ended" | "error" | "stopped";

interface RecitationPlugin {
  play(options: { urls: string[]; token: number }): Promise<void>;
  stop(): Promise<void>;
  /** Whether the phone's text-to-speech has a Bengali voice (for reading reminders aloud); google: Google's engine is installed. */
  voice(): Promise<{ engine: boolean; bengali: boolean; google?: boolean }>;
  /** Opens where a Bengali voice comes from (Google's voice downloads, its Play Store page, or the speech settings). */
  installVoice(): Promise<{ opened?: boolean } | undefined>;
  /** The media volume (reminders' audio) and the alarm volume (the Fajr and sehri alarms); fixed: apps can't change it. */
  volume(): Promise<Volumes>;
  /** Raises one to about two thirds (never lowers it), the phone's volume bar showing; only on a tap. */
  raiseVolume(options: { stream: "music" | "alarm" }): Promise<{ level: number; max: number }>;
  /** The sound settings the reminders follow on the phone (RecitationService, ReminderAlarmReceiver). */
  prefs(options: SoundPrefs): Promise<void>;
  addListener(event: "state", listener: (e: { token: number; state: State }) => void): Promise<PluginListenerHandle>;
}

export type Volumes = { music: number; musicMax: number; alarm: number; alarmMax: number; fixed: boolean };

/** `title`: a prayer reminder's title said first, alone, or not (AppState.sayTitle); `loud`: "জোরালো সতর্কতা" (AppState.loud). */
export type SoundPrefs = { title: "off" | "first" | "only"; loud: boolean };

const Recitation = registerPlugin<RecitationPlugin>("Recitation");

let current: { token: number; on: Record<State, () => void> } | null = null;
let listening: Promise<PluginListenerHandle> | null = null;
/** Bumped by every play and stop, so a play still waiting for the listener knows it was overtaken. */
let request = 0;

export async function playNative(urls: string[], token: number, on: Record<State, () => void>) {
  const mine = ++request;
  listening ??= Recitation.addListener("state", (e) => {
    if (current && current.token === e.token) current.on[e.state]?.();
  });
  try {
    await listening;
  } catch (e) {
    listening = null; // try again next time
    throw e;
  }
  if (mine !== request) return; // stopped, or another ayah asked for, meanwhile
  current = { token, on };
  await Recitation.play({ urls, token });
}

export async function stopNative() {
  request++;
  current = null;
  await Recitation.stop().catch(() => {});
}

/** Whether this phone can read Bengali aloud, and whether Google's speech engine (the one with a Bengali voice) is on it; null outside the app or if it couldn't be told. */
export async function voiceStatus(): Promise<{ bengali: boolean; google: boolean } | null> {
  try {
    const v = await Recitation.voice();
    return { bengali: v.bengali, google: v.google !== false };
  } catch {
    return null;
  }
}

/** Whether a screen to get a Bengali voice could be opened. */
export async function installBengaliVoice(): Promise<boolean> {
  try {
    return (await Recitation.installVoice())?.opened !== false;
  } catch {
    return false;
  }
}

/** The phone's media and alarm volume; null outside the app or if it couldn't be told. */
export async function volumes(): Promise<Volumes | null> {
  try {
    return await Recitation.volume();
  } catch {
    return null;
  }
}

/** Raises the media (or alarm) volume, after the user's tap; whether it could. */
export async function raiseVolume(stream: "music" | "alarm"): Promise<boolean> {
  try {
    await Recitation.raiseVolume({ stream });
    return true;
  } catch {
    return false;
  }
}

/** Hands the sound settings to the phone (an older app without them just ignores this). */
export async function setSoundPrefs(prefs: SoundPrefs): Promise<void> {
  try {
    await Recitation.prefs(prefs);
  } catch {
    /* outside the app */
  }
}
