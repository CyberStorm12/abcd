/**
 * How the Quran reader's player goes on (store.ts `listen`): each ayah recited once, three or five
 * times; its meaning read after it in the phone's Bengali voice ("অর্থসহ", at ০.৮× or ১×); and at the end
 * of the surah, stop, start the selection again, or (in the app) go on to the next surah.
 *
 * `nextStep` is the order of play. The web page's player follows it directly; in the Android app the
 * phone's own player (RecitationService) follows the same order with the same rules, so listening goes
 * on with the screen off without the page. `nativePlan` is what the app hands it.
 */
import { AYAH_COUNTS, SURAH_NAMES_BN } from "@/content/surah-names";
import { RECITERS, type ReciterId } from "./recitation";
import { SPEECH_RULES, type SpeechRule } from "./speech";
import type { Translation } from "./settings";

export type Repeat = 1 | 3 | 5;
/** At the end of the selection: stop, start it again, or go on to the next surah (app only). */
export type After = "stop" | "again" | "next";
export type ListenPrefs = { repeat: Repeat; after: After; meaning: boolean; rate: 0.8 | 1 };

export const REPEATS: readonly Repeat[] = [1, 3, 5];
export const DEFAULT_LISTEN: ListenPrefs = { repeat: 1, after: "stop", meaning: false, rate: 1 };

/** Saved listening choices, each read as the default when missing or unknown (an older or newer version's). */
export function listenPrefs(v: unknown): ListenPrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    repeat: o.repeat === 3 || o.repeat === 5 ? o.repeat : 1,
    after: o.after === "again" || o.after === "next" ? o.after : "stop",
    meaning: o.meaning === true,
    rate: o.rate === 0.8 ? 0.8 : 1,
  };
}

/** What is being listened to: a surah from one ayah to another (both included). */
export type Selection = { surah: number; from: number; to: number };
/** Where the player is: an ayah, the time it is being recited (1…repeat), or its meaning being read. */
export type Step = { surah: number; ayah: number; rep: number; part: "recite" | "meaning" };

/** From `ayah` to the end of its surah. */
export function selectionFrom(surah: number, ayah: number, counts: readonly number[] = AYAH_COUNTS): Selection {
  const total = counts[surah - 1] ?? 1;
  return { surah, from: Math.max(1, Math.min(ayah, total)), to: total };
}

export const firstStep = (sel: Selection, ayah = sel.from): Step => ({ surah: sel.surah, ayah, rep: 1, part: "recite" });

/**
 * The step after `step`: the same ayah again (repeat), its meaning (meaning), the next ayah; at the end
 * of the selection, its first ayah (again), or the next surah's first (next, from a selection that ends
 * with its surah; the selection becomes that surah). null: it's over.
 */
export function nextStep(step: Step, sel: Selection, prefs: ListenPrefs, counts: readonly number[] = AYAH_COUNTS): { step: Step; sel: Selection } | null {
  if (step.part === "recite" && step.rep < prefs.repeat) return { step: { ...step, rep: step.rep + 1 }, sel };
  if (step.part === "recite" && prefs.meaning) return { step: { ...step, part: "meaning" }, sel };
  return advance(step, sel, prefs, counts);
}

/** "পরেরটি" (1) and "আগেরটি" (−1): the next or the previous ayah from its start, within the surah. */
export function skipStep(step: Step, sel: Selection, dir: 1 | -1, prefs: ListenPrefs, counts: readonly number[] = AYAH_COUNTS): { step: Step; sel: Selection } | null {
  if (dir === 1) return advance(step, sel, prefs, counts);
  const ayah = Math.max(1, step.ayah - 1);
  return { step: firstStep(sel, ayah), sel: ayah < sel.from ? { ...sel, from: ayah } : sel };
}

function advance(step: Step, sel: Selection, prefs: ListenPrefs, counts: readonly number[]): { step: Step; sel: Selection } | null {
  if (step.ayah < sel.to) return { step: firstStep(sel, step.ayah + 1), sel };
  if (prefs.after === "again") return { step: firstStep(sel), sel };
  const total = counts[sel.surah - 1];
  if (prefs.after === "next" && sel.to === total && sel.surah < counts.length) {
    const next = selectionFrom(sel.surah + 1, 1, counts);
    return { step: firstStep(next), sel: next };
  }
  return null;
}

/** What the app hands the phone's player to listen with the screen off (RecitationPlugin.listen). */
export type NativePlan = {
  token: number;
  reciter: ReciterId;
  /** The reciter's servers, as templates (recitation.ts). */
  servers: readonly string[];
  /** Ayahs per surah, and the surahs' names for the notification. */
  counts: readonly number[];
  names: readonly string[];
  surah: number;
  from: number;
  to: number;
  /** The ayah to start from. */
  start: number;
  repeat: Repeat;
  after: After;
  meaning: boolean;
  rate: 0.8 | 1;
  /** The meaning read after each ayah: which translation (the bundled data's field), with the speech rules (speech.ts). */
  translation: Translation;
  rules: readonly SpeechRule[];
  /** The reciter's name, for the notification. */
  by: string;
};

export function nativePlan(o: { token: number; reciter: ReciterId; surah: number; start: number; prefs: ListenPrefs; translation: Translation }): NativePlan {
  const sel = selectionFrom(o.surah, o.start);
  return {
    token: o.token,
    reciter: o.reciter,
    servers: RECITERS[o.reciter].servers,
    counts: AYAH_COUNTS,
    names: SURAH_NAMES_BN,
    surah: sel.surah,
    from: sel.from,
    to: sel.to,
    start: sel.from,
    repeat: o.prefs.repeat,
    after: o.prefs.after,
    meaning: o.prefs.meaning,
    rate: o.prefs.rate,
    translation: o.translation,
    rules: SPEECH_RULES,
    by: RECITERS[o.reciter].name,
  };
}
