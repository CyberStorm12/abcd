/**
 * The voice sheet's decisions, apart from the page so they can be tried without one (tests/voice-effects-sheet):
 * what a listening's end offers, which answers close the sheet by themselves, what the sheet shows as the answer,
 * and the reader and the player as the answer is worked out from.
 */
import type { VoiceErrorCode, VoiceSupport } from "@/lib/voice-native";
import type { ReaderHandle } from "@/lib/voice/reader-handle";
import { INTENT_CLASS, type Effect, type Plan, type PlanContext, type Understood, type VoicePage } from "@/lib/voice/types";

/** How long "ফিরিয়ে নিন" stays after a change (as the settings' "আগের মতো করুন", undo-bar.tsx). */
export const VOICE_UNDO_MS = 10_000;

/** A page opened, the sheet closes by itself: this long after it is shown when nothing is said… */
export const CLOSE_UNSAID_MS = 2_500;
/** …and this long after it has been said. */
export const CLOSE_SAID_MS = 700;

/** The sheet's own guard on a listening (the phone has its own): it is stopped, and what was heard so far made out. */
export const LISTEN_SAFETY_MS = 15_000;
/** A listening stopped with no word from the phone since: given up. */
export const RESULT_WAIT_MS = 8_000;

/** What a listening that ended without words offers, by why it ended. */
export type ErrorWays = { again: boolean; typeSearch: boolean; download: boolean; settings: boolean };

/**
 * No internet: try again, type instead, and get the language for hearing it without the internet where the phone
 * can (Android 13+, `offline` "available"). Nothing heard, or the mic busy: try again. The permission: the phone's
 * settings. The language, the service or anything else: try again or type; no service at all: only type.
 */
export function errorWays(code: VoiceErrorCode, offline: VoiceSupport["offline"] | null): ErrorWays {
  const none: ErrorWays = { again: false, typeSearch: false, download: false, settings: false };
  switch (code) {
    case "network":
      return { ...none, again: true, typeSearch: true, download: offline === "available" };
    case "no-speech":
    case "no-match":
    case "busy":
    case "audio":
      return { ...none, again: true };
    case "permission":
      return { ...none, settings: true };
    case "language":
    case "server":
    case "client":
      return { ...none, again: true, typeSearch: true };
    case "unavailable":
      return { ...none, typeSearch: true };
  }
}

/**
 * An answer that only opens a page (a request of class "open", or the search for what was said) closes the sheet
 * by itself once it has been said, unless the sheet was touched: the page is what was asked for. Answers, changes
 * (with their "ফিরিয়ে নিন"), questions, choices and suggestions stay until closed.
 */
export function closesBySelf(u: Understood, plan: Plan): boolean {
  if (!plan.href || plan.effect || plan.ask || plan.choices?.length || plan.suggestions?.length || plan.close) return false;
  if (u.kind === "search") return true;
  return u.kind === "intent" && INTENT_CLASS[u.intent.id] === "open";
}

/**
 * The answer's big line and the smaller one under it. An answer that says nothing (the recitation going on, a
 * meaning about to be read) shows its note as the line.
 */
export function shownLines(plan: Plan): { line: string; note: string | null } {
  if (plan.say.trim()) return { line: plan.say, note: plan.note?.trim() ? plan.note : null };
  return { line: plan.note ?? "", note: null };
}

/** The reader and the player as the answer is worked out from (types.ts PlanContext). */
export type Where = Pick<PlanContext, "reader" | "listening">;

/** The reader on screen, as voice control is told of it. */
export function readerOf(h: ReaderHandle | null): PlanContext["reader"] {
  if (!h) return null;
  return { surah: h.surah, ayah: h.ayah(), state: h.state() };
}

/**
 * The phone's player (recitation-native.ts listeningNow) as voice control is told of it: an ayah starting or held
 * a moment for a reminder's sound is playing (it goes on by itself), paused is paused, and one ended, stopped or
 * failed is none.
 */
export function listeningOf(e: { surah: number; ayah: number; state: string } | null): PlanContext["listening"] {
  if (!e || !Number.isInteger(e.surah) || !Number.isInteger(e.ayah)) return null;
  if (e.state === "playing" || e.state === "loading" || e.state === "held") return { surah: e.surah, ayah: e.ayah, state: "playing" };
  if (e.state === "paused") return { surah: e.surah, ayah: e.ayah, state: "paused" };
  return null;
}

/**
 * The reader and the player once a change to the player has been made: kept for the next request while the voice
 * still holds the recitation still (the phone shows it paused then, whatever it was).
 */
export function afterEffect(w: Where, e: Effect): Where {
  if (e.kind !== "listen") return w;
  if (e.action === "stop") return { reader: w.reader && { ...w.reader, state: "idle" }, listening: null };
  const state = e.action === "pause" ? "paused" : "playing";
  return {
    reader: w.reader && w.reader.state !== "idle" ? { ...w.reader, state } : w.reader,
    listening: w.listening && { ...w.listening, state },
  };
}

/** Where the mic is, by the page open: a surah's page (the reader), the home, the search, or any other. */
export function pageAt(pathname: string, reader: boolean): VoicePage {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (reader || /^\/quran\/\d+$/.test(p)) return "quran";
  if (p === "/") return "home";
  if (p === "/search") return "search";
  return "other";
}

/** Whether a link asks for the sheet to open listening ("/?voice=1": the widget's mic, the app icon's shortcut). */
export function asksVoice(search: string): boolean {
  return new URLSearchParams(search).get("voice") === "1";
}

/** The same link without the voice ask, so Back or a reload doesn't open the sheet again. */
export function withoutVoice(pathname: string, search: string, hash: string): string {
  const q = new URLSearchParams(search);
  q.delete("voice");
  const rest = q.toString();
  return `${pathname}${rest ? `?${rest}` : ""}${hash}`;
}

/** Two app links to the same page, whatever their #ayah or trailing slash. */
export function samePage(a: string, b: string): boolean {
  const path = (h: string) => (h.split(/[?#]/)[0].replace(/\/+$/, "") || "/");
  return path(a) === path(b);
}
