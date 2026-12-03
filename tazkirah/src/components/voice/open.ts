"use client";

/**
 * Opening the voice sheet from anywhere: the mic buttons (the home's, the search box's, the reader's) and a
 * "/?voice=1" link (the home-screen widget's mic, the app icon's "ভয়েসে বলুন" shortcut). The sheet
 * (voice-host.tsx, in the app shell) sets the opener; a button pressed before it is there does nothing.
 * The mic buttons show only in the Android app, on a phone with a speech recognition service.
 */
import { useEffect, useState } from "react";
import { IS_APP } from "@/lib/target";
import { RECOGNITION_TAG, voicePrefs } from "@/lib/voice/prefs";
import { getAppState } from "@/lib/store";
import type { VoicePage } from "@/lib/voice/types";

/** `listen`: start listening at once (a mic button, the widget); otherwise the sheet opens on its help. */
export type VoiceOpen = { page: VoicePage; listen?: boolean };

let opener: ((o: VoiceOpen) => void) | null = null;

/** Set by the sheet while it is mounted (null when it goes). */
export function setVoiceOpener(fn: ((o: VoiceOpen) => void) | null) {
  opener = fn;
}

/** Opens the sheet (and listens, unless `listen` is false). */
export function openVoice(o: VoiceOpen) {
  opener?.({ listen: true, ...o });
}

let recognizer: Promise<boolean> | null = null;

/** Whether this phone can hear speech at all (asked once per run): false outside the app. */
export function voiceAvailable(): Promise<boolean> {
  if (!IS_APP) return Promise.resolve(false);
  // the bridge loads here, in the app only: the reader's mic, on the website too, costs it nothing
  recognizer ??= import("@/lib/voice-native")
    .then((m) => m.voiceSupport(RECOGNITION_TAG[voicePrefs(getAppState().voice).lang]))
    .then((s) => Boolean(s?.recognizer))
    .catch(() => false);
  return recognizer;
}

/** For the mic buttons: show only once the phone is known to hear speech. */
export function useVoiceAvailable(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let alive = true;
    void voiceAvailable().then((v) => alive && setOk(v));
    return () => {
      alive = false;
    };
  }, []);
  return ok;
}
