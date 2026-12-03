/**
 * Voice control's bridge to the phone (VoicePlugin.java): the phone's own speech recognition service (Google's
 * on most phones) hears what is said while the mic button is pressed, and the phone's text-to-speech says the
 * answer. The app never records or keeps the voice itself, and nothing goes to the app's server: the words come
 * back as text, up to five versions of them. Outside the Android app every call does nothing.
 *
 * One listening at a time, each with its own `session` number: events of an older one are dropped. From start()
 * until finish(), the plugin holds the phone's audio focus, so the app's own recitation (RecitationService)
 * holds still to let the person be heard and goes on by itself once it is given back.
 */
import { registerPlugin, type PermissionState, type PluginListenerHandle } from "@capacitor/core";
import { IS_APP } from "./target";
import type { HeardAlt, VoiceLang } from "./voice/types";

/** Why a listening ended without words (the recognizer's ERROR_* codes, grouped by what the person can do). */
export type VoiceErrorCode =
  | "no-match" // something was said but no words were made of it (ERROR_NO_MATCH)
  | "no-speech" // nothing was said before it gave up (ERROR_SPEECH_TIMEOUT)
  | "network" // no internet, or too slow (ERROR_NETWORK, ERROR_NETWORK_TIMEOUT, ERROR_SERVER_DISCONNECTED)
  | "server" // the recognition service failed (ERROR_SERVER, ERROR_TOO_MANY_REQUESTS)
  | "language" // this language can't be heard now (ERROR_LANGUAGE_NOT_SUPPORTED, ERROR_LANGUAGE_UNAVAILABLE)
  | "permission" // no microphone permission (ERROR_INSUFFICIENT_PERMISSIONS)
  | "busy" // the recognizer or the microphone is in use (ERROR_RECOGNIZER_BUSY, a call)
  | "audio" // the microphone couldn't record (ERROR_AUDIO)
  | "unavailable" // no recognition service on this phone
  | "client"; // anything else (ERROR_CLIENT, …)

/** What a listening tells as it goes, in order: ready → speech → (level, partial)… → end → result, or error at any point. */
export type VoiceEvent =
  | { type: "ready" } // listening: the person can speak
  | { type: "speech" } // the person began speaking
  | { type: "level"; level: number } // how loud, 0…1 (for the meter), a few times a second
  | { type: "partial"; text: string } // the words so far
  | { type: "end" } // the person stopped speaking: the words are being made out
  | { type: "result"; alternatives: HeardAlt[]; offline: boolean } // up to five versions, best first; offline: heard on the phone itself
  | { type: "error"; code: VoiceErrorCode };

/**
 * What this phone can do for a language. `recognizer`: a speech recognition service is installed (without one
 * the mic isn't shown). `offline`: whether the phone can hear this language without the internet (Android 13+):
 * "installed" it can; "available" it could once its language pack is downloaded (downloadOffline); "none" it
 * can't; "unknown" it couldn't be told (older Android: the internet is needed).
 */
export type VoiceSupport = { recognizer: boolean; offline: "installed" | "available" | "none" | "unknown" };

/** The answer's voice: "playing" once heard, then "ended", "stopped" (finish, another sound) or "error" (no voice for the language). */
export type SaidState = "playing" | "ended" | "stopped" | "error";

interface VoicePlugin {
  support(options: { tag: string }): Promise<VoiceSupport>;
  checkPermissions(): Promise<{ microphone: PermissionState }>;
  requestPermissions(): Promise<{ microphone: PermissionState }>;
  /** Starts listening for `tag` (prayers in "bn-BD"…): `alternatives` versions at most, the words as they come, on the phone itself when `offline`. Takes the audio focus. */
  start(options: { session: number; tag: string; alternatives: number; offline: boolean }): Promise<void>;
  /** Stops listening and makes out what was said so far (a "result" or an "error" follows). */
  stop(options: { session: number }): Promise<void>;
  /** Stops listening, no result. */
  cancel(options: { session: number }): Promise<void>;
  /** Says `text` in the language's voice (Bengali: the voice the reminders use), still holding the audio focus. Never Arabic. */
  say(options: { token: number; text: string; lang: VoiceLang; rate: number }): Promise<void>;
  /** Whether the phone has a voice to say answers in, per language. */
  voices(): Promise<{ bn: boolean; en: boolean }>;
  /** Ends a session: any listening cancelled, any saying stopped, the audio focus given back. */
  finish(): Promise<void>;
  /** Android 13+: asks the phone to download its language pack for hearing `tag` without the internet; whether it started. */
  downloadOffline(options: { tag: string }): Promise<{ started: boolean }>;
  /** The app's page in the phone's settings (the microphone permission once refused for good). */
  openAppSettings(): Promise<void>;
  addListener(eventName: "voice", cb: (e: VoiceEvent & { session: number }) => void): Promise<PluginListenerHandle>;
  addListener(eventName: "said", cb: (e: { token: number; state: SaidState }) => void): Promise<PluginListenerHandle>;
}

const Voice = registerPlugin<VoicePlugin>("Voice");

const quiet = () => {};

/** What this phone can do for the language; null outside the app or if it couldn't be told. */
export async function voiceSupport(tag: string): Promise<VoiceSupport | null> {
  if (!IS_APP) return null;
  try {
    return await Voice.support({ tag });
  } catch {
    return null;
  }
}

/** The microphone permission: as it stands (`ask` false), or after asking for it (`ask` true). null outside the app. */
export async function micPermission(ask = false): Promise<PermissionState | null> {
  if (!IS_APP) return null;
  try {
    return (ask ? await Voice.requestPermissions() : await Voice.checkPermissions()).microphone;
  } catch {
    return null;
  }
}

let session = 0;

/**
 * Listens once: `on` hears this listening's events (not an older one's). The handle stops it (a result
 * follows) or cancels it (none does). A failure to start comes as an "error" event.
 */
export function listen(o: { tag: string; offline: boolean }, on: (e: VoiceEvent) => void): { stop: () => void; cancel: () => void } {
  const mine = ++session;
  let handle: PluginListenerHandle | null = null;
  let over = false;
  const done = () => {
    over = true;
    void handle?.remove().catch(quiet);
    handle = null;
  };
  void (async () => {
    try {
      handle = await Voice.addListener("voice", (e) => {
        if (e.session !== mine || over) return;
        const { session: _s, ...event } = e; // eslint-disable-line @typescript-eslint/no-unused-vars
        if (event.type === "result" || event.type === "error") done();
        on(event as VoiceEvent);
      });
      if (over) return done();
      await Voice.start({ session: mine, tag: o.tag, alternatives: 5, offline: o.offline });
    } catch {
      if (!over) {
        done();
        on({ type: "error", code: IS_APP ? "client" : "unavailable" });
      }
    }
  })();
  return {
    stop: () => void Voice.stop({ session: mine }).catch(quiet),
    cancel: () => {
      done();
      void Voice.cancel({ session: mine }).catch(quiet);
    },
  };
}

let sayToken = 0;

/** Says the answer; resolves with how it ended ("error" also outside the app, or without a voice for the language). */
export function sayAloud(text: string, lang: VoiceLang, rate = 1): Promise<Exclude<SaidState, "playing">> {
  if (!IS_APP) return Promise.resolve("error");
  const mine = ++sayToken;
  return new Promise((resolve) => {
    let handle: PluginListenerHandle | null = null;
    let over = false;
    const end = (state: Exclude<SaidState, "playing">) => {
      if (over) return;
      over = true;
      void handle?.remove().catch(quiet);
      resolve(state);
    };
    void (async () => {
      try {
        handle = await Voice.addListener("said", (e) => {
          if (e.token === mine && e.state !== "playing") end(e.state);
        });
        await Voice.say({ token: mine, text, lang, rate });
      } catch {
        end("error");
      }
    })();
  });
}

/** Whether the phone has a voice for the answers, per language; null outside the app. */
export async function answerVoices(): Promise<{ bn: boolean; en: boolean } | null> {
  if (!IS_APP) return null;
  try {
    return await Voice.voices();
  } catch {
    return null;
  }
}

/** Ends the session: listening and saying stopped, the audio focus given back (the recitation goes on). */
export function finishVoice(): void {
  if (!IS_APP) return;
  sayToken++;
  void Voice.finish().catch(quiet);
}

/** Android 13+: the language pack for hearing `tag` offline downloaded by the phone; whether it started. */
export async function downloadOffline(tag: string): Promise<boolean> {
  if (!IS_APP) return false;
  try {
    return (await Voice.downloadOffline({ tag })).started;
  } catch {
    return false;
  }
}

/** The app's page in the phone's settings. */
export function openAppSettings(): void {
  if (IS_APP) void Voice.openAppSettings().catch(quiet);
}
