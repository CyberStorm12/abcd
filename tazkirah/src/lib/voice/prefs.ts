/**
 * Voice control's two choices, on this device only (AppState.voice; never synced, kept in the backup):
 * "উত্তর মুখে বলুন" (`speak`: the answers said aloud as well as shown; on unless turned off) and
 * "ভয়েসের ভাষা" (`lang`: বাংলা unless English is chosen). Read through voicePrefs, which fills in what is missing.
 */
import type { VoiceLang } from "./types";

export type VoicePrefs = { speak: boolean; lang: VoiceLang };

export const DEFAULT_VOICE: VoicePrefs = { speak: true, lang: "bn" };

/** A saved value as the choices; anything missing or unknown is the default. */
export function voicePrefs(v: unknown): VoicePrefs {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return {
    speak: typeof o.speak === "boolean" ? o.speak : DEFAULT_VOICE.speak,
    lang: o.lang === "en" || o.lang === "bn" ? o.lang : DEFAULT_VOICE.lang,
  };
}

/**
 * The language tag the phone's speech recognition listens for: Bangladesh's Bengali; English as spoken in
 * South Asia (the recognizer's Indian English hears a Bangladeshi accent better than its American one).
 */
export const RECOGNITION_TAG: Record<VoiceLang, string> = { bn: "bn-BD", en: "en-IN" };
