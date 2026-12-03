/**
 * Who the phone is set up for (the setup's first screen): the person themself, or a parent or another older
 * person. "মা-বাবার জন্য" is a preset that changes only how the reminders look and come: larger passage
 * text, Arabic too, the light theme, the gentle tone (virtues), and in the app the prayers' reminders over
 * the whole screen, with the prayer's name said first and the recitation on. It never changes which deeds
 * are kept, and never turns on the Fajr alarm, the jamaat silence, the loud tone or the phone's volume:
 * those stay as they are until switched on by hand. Every part can be changed afterwards like any setting.
 * "নিজের জন্য" again puts back what the preset changed, where that hasn't been changed since. Pure.
 */
import type { AppState, ScreenChoice } from "./store";
import type { Tone } from "./settings";

export type ForWhom = "self" | "parent";

/** What the preset changed, as it was before (AppState.presetWas): what "নিজের জন্য" puts back. */
export type PresetWas = {
  bnScale?: number;
  arScale?: number;
  tone?: Tone;
  theme?: AppState["theme"];
  /** the full-screen choice before; null: an older state had none (`overlay` said it) */
  screen?: ScreenChoice | null;
  overlay?: boolean;
  /** null: none was chosen ("off") */
  sayTitle?: "off" | "first" | "only" | null;
  recite?: boolean;
};

/** The preset's values: the passages' Bengali at 130% and the Arabic too (both within their sliders' range). */
export const PARENT_PRESET = {
  bnScale: 1.3,
  arScale: 1.3,
  tone: "virtue",
  theme: "light",
  screen: "salah",
  sayTitle: "first",
  recite: true,
} as const;

/** The choice as saved; anything else (an older state has none) is "self". */
export function forWhomOf(v: unknown): ForWhom {
  return v === "parent" ? "parent" : "self";
}

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
/** Sliders move in tenths: a value read back may be a hair off the preset's. */
const near = (a: unknown, b: number) => typeof a === "number" && Math.abs(a - b) < 0.001;

/** A saved snapshot with only what is valid in it (a restored backup's, or an older state's). */
export function presetWasOf(v: unknown): PresetWas {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: PresetWas = {};
  if (typeof o.bnScale === "number" && Number.isFinite(o.bnScale)) out.bnScale = clamp(o.bnScale, 0.9, 1.6);
  if (typeof o.arScale === "number" && Number.isFinite(o.arScale)) out.arScale = clamp(o.arScale, 0.8, 1.6);
  if (o.tone === "warning" || o.tone === "virtue" || o.tone === "both") out.tone = o.tone;
  if (o.theme === "system" || o.theme === "light" || o.theme === "dark") out.theme = o.theme;
  if (has(o, "screen")) out.screen = o.screen === "salah" || o.screen === "all" || o.screen === "off" ? o.screen : null;
  if (typeof o.overlay === "boolean") out.overlay = o.overlay;
  if (has(o, "sayTitle")) out.sayTitle = o.sayTitle === "off" || o.sayTitle === "first" || o.sayTitle === "only" ? o.sayTitle : null;
  if (typeof o.recite === "boolean") out.recite = o.recite;
  return out;
}

/**
 * The state with `who` chosen. "parent" applies the preset and keeps what it replaced; "self" puts that back
 * for each part still as the preset left it (a part changed by hand since stays). `app`: the Android app,
 * where the full screen, the spoken name and the recitation exist; the website changes only the rest.
 * The same state when the choice is already `who`.
 */
export function applyForWhom(s: AppState, who: ForWhom, app: boolean): AppState {
  if (forWhomOf(s.forWhom) === who) return s;
  const P = PARENT_PRESET;
  if (who === "parent") {
    const was: PresetWas = {
      bnScale: s.settings.bnScale,
      arScale: s.settings.arScale,
      tone: s.settings.tone,
      theme: s.theme,
      ...(app ? { screen: s.screen ?? null, overlay: s.overlay, sayTitle: s.sayTitle ?? null, recite: s.recite } : {}),
    };
    const next: AppState = {
      ...s,
      settings: { ...s.settings, bnScale: P.bnScale, arScale: P.arScale, tone: P.tone },
      theme: P.theme,
      forWhom: "parent",
      presetWas: was,
    };
    return app ? { ...next, screen: P.screen, overlay: true, sayTitle: P.sayTitle, recite: P.recite } : next;
  }
  const was = presetWasOf(s.presetWas);
  const settings = { ...s.settings };
  if (was.bnScale !== undefined && near(settings.bnScale, P.bnScale)) settings.bnScale = was.bnScale;
  if (was.arScale !== undefined && near(settings.arScale, P.arScale)) settings.arScale = was.arScale;
  if (was.tone !== undefined && settings.tone === P.tone) settings.tone = was.tone;
  const next: AppState = { ...s, settings, forWhom: "self" };
  delete next.presetWas;
  if (was.theme !== undefined && s.theme === P.theme) next.theme = was.theme;
  if (has(was, "screen") && s.screen === P.screen) {
    next.screen = was.screen ?? undefined;
    next.overlay = was.overlay ?? true;
  }
  if (has(was, "sayTitle") && s.sayTitle === P.sayTitle) next.sayTitle = was.sayTitle ?? undefined;
  if (was.recite !== undefined && s.recite === P.recite) next.recite = was.recite;
  return next;
}
