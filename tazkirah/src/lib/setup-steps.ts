/**
 * The setup's steps (components/onboarding.tsx), the same in the app and on the website: three screens and
 * the status page after them. 1 "place": who the phone is set up for, and the area; 2 "deeds": what to be
 * reminded of (some chosen already on a first run) with the tone below it; 3 "delivery": how the reminders
 * come — notifications, and in the app the full screen, the audio and what the phone may stop; then
 * "done": whether everything works (components/status-page.tsx). Pure, so the step logic can be tested.
 */
import type { Settings } from "./settings";

export type StepKey = "place" | "deeds" | "delivery" | "done";

/** Every step in order; the last one is the status page. */
export const STEP_KEYS: readonly StepKey[] = ["place", "deeds", "delivery", "done"];

/** The steps the progress bar counts ("১/৩"…): all but the status page, which fills the bar. */
export const COUNTED: readonly StepKey[] = ["place", "deeds", "delivery"];

/**
 * The deeds a first setup starts with, so its second screen has a sensible choice made already: the five
 * prayers, Jumu'ah, and Ramadan's fast (which comes only in Ramadan). Never added to deeds already chosen.
 */
export const FIRST_DEEDS: readonly string[] = ["salah", "jumuah", "ramadan"];

/** The settings with FIRST_DEEDS when none is chosen yet; otherwise as they are (the same object). */
export function withFirstDeeds(s: Settings): Settings {
  return s.deeds.length ? s : { ...s, deeds: [...FIRST_DEEDS] };
}

/** Whether a step's required choice is made (the steps after it need it): a place, and at least one deed. */
export function stepDone(key: StepKey, s: Pick<Settings, "deeds" | "place">): boolean {
  return key === "deeds" ? s.deeds.length > 0 : key === "place" ? Boolean(s.place) : true;
}

/** The progress bar's position (from 0) among the counted steps; the status page fills the bar. */
export function barPosition(key: StepKey): number {
  return key === "done" ? COUNTED.length - 1 : COUNTED.indexOf(key);
}

/**
 * A step's key as kept by this version or an older one (the setup of eight steps, kept for the session
 * across an update): each old step opens the screen that holds it now. null for anything else.
 */
export function stepOf(key: string | null): StepKey | null {
  switch (key) {
    case "place":
    case "welcome":
      return "place";
    case "deeds":
    case "tone":
      return "deeds";
    case "delivery":
    case "channels":
    case "screen":
    case "audio":
      return "delivery";
    case "done":
      return "done";
    default:
      return null;
  }
}

/**
 * Where the setup opens (an index of STEP_KEYS): at `wanted` — a step asked for (/start?step=…), or the one
 * it was left at this session (after a reminder's page or a reload) — else at the first; never past a step
 * whose choice is missing.
 */
export function openingStep(wanted: string | null, s: Pick<Settings, "deeds" | "place">): number {
  const key = stepOf(wanted);
  const at = key ? STEP_KEYS.indexOf(key) : 0;
  const missing = STEP_KEYS.findIndex((k) => !stepDone(k, s));
  return missing < 0 ? at : Math.min(at, missing);
}
