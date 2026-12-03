"use client";

/**
 * "শুনুন": a Bengali text read aloud in the phone's (or the browser's) own Bengali voice — never a
 * recording, and never Arabic (the text comes through speech.ts first). One reading at a time across
 * the app: starting one stops any other, and the reader's listening.
 *
 * In the Android app, RecitationService reads it (RecitationPlugin.speak), with its "থামান" notification;
 * a call or another player stops it. On the web, the browser's speechSynthesis, sentence by sentence
 * (long single utterances get cut off in some browsers), and only where it has a Bengali voice.
 */
import { useSyncExternalStore } from "react";
import { IS_APP } from "./target";

export type Rate = 0.8 | 1;
/** What a "শুনুন" button shows: idle, starting, reading. */
export type Speaking = { owner: string; state: "starting" | "playing" } | null;

let now: Speaking = null;
const listeners = new Set<() => void>();
let token = 0;

function set(next: Speaking) {
  now = next;
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Which button's text is being read now, and how far it has got. */
export function useSpeaking(): Speaking {
  return useSyncExternalStore(
    subscribe,
    () => now,
    () => null,
  );
}

/* ───────────── is there a Bengali voice ───────────── */

/** The browser's Bengali voices (they arrive a moment after the page; voiceschanged says when). */
function webVoices(): SpeechSynthesisVoice[] {
  if (typeof speechSynthesis === "undefined") return [];
  return speechSynthesis.getVoices().filter((v) => /^bn\b|^bn[-_]/i.test(v.lang));
}

/** The best of them: Bangladesh first, then any Bengali; one on the device before one online. */
export function pickVoice(voices: { lang: string; localService?: boolean; name?: string }[]): number {
  let best = -1;
  let score = -1;
  voices.forEach((v, i) => {
    const s = (/bd/i.test(v.lang) ? 2 : 0) + (v.localService ? 1 : 0);
    if (s > score) {
      best = i;
      score = s;
    }
  });
  return best;
}

/**
 * Whether a Bengali voice can read here: in the app, the phone's (with `google`: Google's speech engine,
 * which offers one, is installed); on the web, the browser's. null while it can't be told yet.
 */
export async function bengaliVoice(): Promise<{ bengali: boolean; google: boolean } | null> {
  if (IS_APP) {
    const { voiceStatus } = await import("./recitation-native");
    return voiceStatus();
  }
  if (typeof speechSynthesis === "undefined") return { bengali: false, google: false };
  if (webVoices().length) return { bengali: true, google: false };
  // the list may still be loading
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      speechSynthesis.removeEventListener?.("voiceschanged", done);
      resolve({ bengali: webVoices().length > 0, google: false });
    };
    const timer = setTimeout(done, 1500);
    speechSynthesis.addEventListener?.("voiceschanged", done);
  });
}

/* ───────────── reading ───────────── */

/** Ends a sentence; what may follow it and still belongs to it. */
const END = "।॥?!\n";
const CLOSING = "\"')]”’»";

/** The text in sentences (as the phone's BengaliVoice splits it), none longer than the engines take. No lookbehind: old WebViews. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  const add = (part: string) => {
    let s = part.trim();
    while (s.length > 300) {
      const cut = s.lastIndexOf(" ", 300);
      const at = cut > 0 ? cut : 300;
      out.push(s.slice(0, at).trim());
      s = s.slice(at).trim();
    }
    if (s) out.push(s);
  };
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (!END.includes(text[i])) continue;
    let end = i + 1;
    while (end < text.length && CLOSING.includes(text[end])) end++;
    add(text.slice(start, end));
    start = end;
    i = end - 1;
  }
  add(text.slice(start));
  return out;
}

let appListening: Promise<() => void> | null = null;
let webTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Reads `text` (already through speech.ts) for the button `owner`, at `rate`; `title` names it in the
 * app's notification. Replaces any reading. `onEnd` runs when it ends by itself or is stopped (`why`:
 * "ended", "stopped", "error").
 */
export function speak(owner: string, text: string, rate: Rate, title: string, onEnd?: (why: "ended" | "stopped" | "error") => void): void {
  stopSpeaking();
  const mine = ++token;
  set({ owner, state: "starting" });
  const finish = (why: "ended" | "stopped" | "error") => {
    if (mine !== token) return;
    token++;
    set(null);
    onEnd?.(why);
  };
  if (IS_APP) {
    void (async () => {
      const native = await import("./recitation-native");
      appListening ??= Promise.resolve(
        native.onSpeech((e) => {
          const cb = handlers.get(e.token);
          if (cb) cb(e.state);
        }),
      );
      await appListening;
      handlers.set(mine, (state) => {
        if (state === "playing") {
          if (mine === token) set({ owner, state: "playing" });
          return;
        }
        handlers.delete(mine);
        finish(state === "ended" ? "ended" : state === "error" ? "error" : "stopped");
      });
      if (mine !== token) return; // stopped meanwhile
      try {
        await native.speakNative(text, rate, mine, title);
      } catch {
        handlers.delete(mine);
        finish("error");
      }
    })();
    return;
  }
  // the browser's voice
  const voices = webVoices();
  const voice = voices[pickVoice(voices)];
  if (typeof speechSynthesis === "undefined" || !voice) {
    finish("error");
    return;
  }
  const parts = sentences(text);
  // a cancel just before speaking can swallow the first sentence in Chrome: a moment between
  webTimer = setTimeout(() => {
    if (mine !== token) return;
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = rate;
      if (i === 0) u.onstart = () => mine === token && set({ owner, state: "playing" });
      if (i === parts.length - 1) u.onend = () => finish("ended");
      u.onerror = (e) => {
        if ((e as SpeechSynthesisErrorEvent).error === "interrupted" || (e as SpeechSynthesisErrorEvent).error === "canceled") return;
        finish("error");
      };
      speechSynthesis.speak(u);
    });
  }, 60);
}

/** The phone's "speech" events go to the reading with their token. */
const handlers = new Map<number, (state: string) => void>();

/** Stops any reading ("শুনুন"); `owner`: only that button's. */
export function stopSpeaking(owner?: string): void {
  if (owner && now?.owner !== owner) return;
  const was = token;
  const active = now !== null;
  token++;
  clearTimeout(webTimer);
  if (active) set(null);
  if (IS_APP) {
    if (active) void import("./recitation-native").then((m) => m.stopSpeakingNative(was)).catch(() => {});
    return;
  }
  if (typeof speechSynthesis !== "undefined" && (active || speechSynthesis.speaking)) speechSynthesis.cancel();
}
