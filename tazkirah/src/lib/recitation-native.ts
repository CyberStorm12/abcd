"use client";

/**
 * Android app only: recitation through the phone's own media player (RecitationPlugin.java), for
 * when the web view can't play it. Each request carries a token; events for an older one are dropped.
 * Also the phone's media and alarm volume, and the sound settings the reminders follow natively.
 * And what RecitationService plays for the user with the screen off: "শুনুন" (speak), the reader's
 * listening (listen, listen-plan.ts), and a surah's recitation kept on the phone (download).
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { NativePlan } from "./listen-plan";
import type { SpeechRule } from "./speech";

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
  /* ── what the user starts (RecitationService) ── */
  speak(options: { text: string; rate: number; token: number; title: string }): Promise<void>;
  stopSpeaking(options: { token: number }): Promise<void>;
  addListener(event: "speech", listener: (e: { token: number; state: SpeechState }) => void): Promise<PluginListenerHandle>;
  listen(options: { plan: NativePlan }): Promise<void>;
  listenControl(options: { action: ListenAction }): Promise<void>;
  listenOptions(options: ListenOptions): Promise<void>;
  listenState(): Promise<Partial<ListenEvent>>;
  addListener(event: "listen", listener: (e: ListenEvent) => void): Promise<PluginListenerHandle>;
  /** `running`: the download that kept this one from starting (one at a time). */
  download(options: { reciter: string; servers: readonly string[]; surah: number; total: number; before: number }): Promise<{ started: boolean; running?: OtherDownload }>;
  cancelDownload(options: { reciter: string; surah: number }): Promise<void>;
  deleteDownload(options: { reciter: string; surah: number }): Promise<{ deleted: number }>;
  downloadStatus(options: { reciter: string; surah: number; total: number }): Promise<DownloadStatus>;
  addListener(event: "download", listener: (e: DownloadEvent) => void): Promise<PluginListenerHandle>;
}

/** "শুনুন": "playing" once the voice is heard, "ended", "stopped" (a call, another player, headphones out, or a stop), "error" (no voice). */
export type SpeechState = "playing" | "ended" | "stopped" | "error";

export type ListenAction = "pause" | "resume" | "toggle" | "next" | "prev" | "stop";

/**
 * The listening's news: where it is, and its state — "loading" (an ayah starting), "playing", "paused",
 * "held" (a reminder's audio has the sound for a moment), "ended", "stopped", "error" (no server gave
 * the ayah), "offline".
 */
export type ListenEvent = {
  token: number;
  surah: number;
  ayah: number;
  rep: number;
  part: "recite" | "meaning";
  state: "loading" | "playing" | "paused" | "held" | "ended" | "stopped" | "error" | "offline";
  from: number;
  repeat: number;
  after: string;
  meaning: boolean;
  rate: number;
  reciter: string;
};

/**
 * What can change while it plays, from the next step: how it goes on, the translation whose meaning is read (the
 * phone reads that surah's meanings again), and the reciter, with its servers and name.
 */
export type ListenOptions = Partial<Pick<NativePlan, "repeat" | "after" | "meaning" | "rate" | "translation" | "reciter" | "servers" | "by">>;

/** Another surah's (or reciter's) download going on. */
export type OtherDownload = { reciter: string; surah: number; done: number; total: number };

/** What of a surah is on the phone for a reciter, and whether it is downloading. */
export type DownloadStatus = { files: number; bytes: number; total: number; complete: boolean; running: boolean; done: number };
export type DownloadEvent = {
  reciter: string;
  surah: number;
  done: number;
  total: number;
  bytes: number;
  state: "running" | "done" | "cancelled" | "error";
  error?: "offline" | "space" | "server";
};

export type Volumes = { music: number; musicMax: number; alarm: number; alarmMax: number; fixed: boolean };

/**
 * `title`: a prayer reminder's title said first, alone, or not (AppState.sayTitle); `loud`: "জোরালো সতর্কতা" (AppState.loud);
 * `textScale`: the full-screen reminder's passage at the Bengali size chosen in the app (settings.bnScale; the phone keeps it within 0.9–1.6);
 * `rules`: what the voice may read of a reminder's text (speech.ts SPEECH_RULES: never its Arabic).
 */
export type SoundPrefs = { title: "off" | "first" | "only"; loud: boolean; textScale?: number; rules?: readonly SpeechRule[] };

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

/* ───────────── what RecitationService plays for the user ───────────── */

/** "শুনুন" in the phone's Bengali voice: `text` already prepared for speech (speech.ts). Rejects outside the app. */
export const speakNative = (text: string, rate: number, token: number, title: string) => Recitation.speak({ text, rate, token, title });
export const stopSpeakingNative = (token: number) => Recitation.stopSpeaking({ token }).catch(() => {});

/** "শুনুন"'s state events; the unsubscribe. */
export function onSpeech(cb: (e: { token: number; state: SpeechState }) => void): () => void {
  const handle = Recitation.addListener("speech", cb);
  return () => void handle.then((h) => h.remove()).catch(() => {});
}

/** Starts the reader's listening on the phone's player (it goes on with the screen off). */
export const listenNative = (plan: NativePlan) => Recitation.listen({ plan });
export const controlListening = (action: ListenAction) => Recitation.listenControl({ action }).catch(() => {});
export const listeningOptions = (o: ListenOptions) => Recitation.listenOptions(o).catch(() => {});

/** The listening going on, or null (none, or outside the app). */
export async function listeningNow(): Promise<ListenEvent | null> {
  try {
    const s = await Recitation.listenState();
    return typeof s.token === "number" && typeof s.surah === "number" ? (s as ListenEvent) : null;
  } catch {
    return null;
  }
}

/** The listening's events; the unsubscribe. */
export function onListening(cb: (e: ListenEvent) => void): () => void {
  const handle = Recitation.addListener("listen", cb);
  return () => void handle.then((h) => h.remove()).catch(() => {});
}

/**
 * Downloads a surah's recitation for a reciter: whether it started, and if not because another download is going
 * on (one at a time), which one.
 */
export async function downloadSurah(o: { reciter: string; servers: readonly string[]; surah: number; total: number; before: number }): Promise<{ started: boolean; running?: OtherDownload }> {
  try {
    const r = await Recitation.download(o);
    const other = r.running;
    const running =
      other && typeof other.reciter === "string" && typeof other.surah === "number" && typeof other.done === "number" && typeof other.total === "number" ? other : undefined;
    return { started: r.started === true, ...(running ? { running } : {}) };
  } catch {
    return { started: false };
  }
}
export const cancelDownload = (reciter: string, surah: number) => Recitation.cancelDownload({ reciter, surah }).catch(() => {});
export const deleteDownload = (reciter: string, surah: number) => Recitation.deleteDownload({ reciter, surah }).then((r) => r.deleted).catch(() => 0);

/** What of the surah is on the phone; null outside the app. */
export async function downloadStatus(reciter: string, surah: number, total: number): Promise<DownloadStatus | null> {
  try {
    return await Recitation.downloadStatus({ reciter, surah, total });
  } catch {
    return null;
  }
}

/** The downloads' events; the unsubscribe. */
export function onDownload(cb: (e: DownloadEvent) => void): () => void {
  const handle = Recitation.addListener("download", cb);
  return () => void handle.then((h) => h.remove()).catch(() => {});
}
