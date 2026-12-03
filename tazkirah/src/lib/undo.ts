/**
 * "আগের মতো করুন": what a change of the settings can be taken back to. A change is seen as two states of the
 * store, before and after; only the settings are compared (the server-mirrored Settings and the app's own
 * choices), never a prayer's tick, "আজ করেছি", a bookmark, the reading place or the make-up counts. Its undo
 * holds the previous values of what changed, and restoring writes back exactly those (and nothing else
 * changed since). Pure: the bar (components/undo-bar.tsx) does the store's part.
 */
import type { AppState } from "./store";
import type { Settings } from "./settings";

/** One setting the undo can restore: how to read it from a state and write it back into one. */
type Slot = {
  read(s: AppState): unknown;
  write(s: AppState, v: unknown): AppState;
  /** A setting the website's server keeps too (Settings): restored through updateSettings. */
  server: boolean;
};

const setting = (k: keyof Settings): Slot => ({
  read: (s) => s.settings[k],
  write: (s, v) => ({ ...s, settings: { ...s.settings, [k]: v } }),
  server: true,
});

const own = <K extends keyof AppState>(k: K): Slot => ({
  read: (s) => s[k],
  write: (s, v) => ({ ...s, [k]: v }),
  server: false,
});

/** Every Settings key (a new one is compared too: the store fills settings from DEFAULT_SETTINGS). */
const settingSlot = (k: string): Slot => setting(k as keyof Settings);

/** The app's own choices, by name. Not the counts, ticks, bookmarks, "আজ করেছি", email or push state. */
const APP_SLOTS: Record<string, Slot> = {
  theme: own("theme"),
  // the full-screen choice and the older switch that follows it are one setting
  screen: {
    read: (s) => ({ screen: s.screen, overlay: s.overlay }),
    write: (s, v) => ({ ...s, ...(v as Pick<AppState, "screen" | "overlay">) }),
    server: false,
  },
  recite: own("recite"),
  speak: own("speak"),
  sayTitle: own("sayTitle"),
  loud: own("loud"),
  alarm: own("alarm"),
  quiet: own("quiet"),
  // the make-up counter's switches (the counter, the estimate, "টিক না দেওয়া নামাজ নিজে থেকে যোগ হবে"), never its
  // counts; put back as they were, with the automatic count's moment kept as it is (qada-auto.ts qadaSwitched)
  qadaOn: {
    read: (s) => ({ on: s.qada?.on, estimate: s.qada?.estimate, auto: s.qada?.auto }),
    write: (s, v) => (s.qada ? { ...s, qada: { ...s.qada, ...(v as { on?: boolean; estimate?: boolean; auto?: boolean }) } } : s),
    server: false,
  },
  // the paused days the week strip greys go with the pause (Settings.pause)
  pauses: own("pauses"),
  // voice control's "উত্তর মুখে বলুন" and "ভয়েসের ভাষা" (voice/prefs.ts)
  voice: own("voice"),
  // "কার জন্য" and what its preset replaced are one setting (for-whom.ts): undone with the preset's own changes
  forWhom: {
    read: (s) => ({ forWhom: s.forWhom, presetWas: s.presetWas }),
    write: (s, v) => ({ ...s, ...(v as Pick<AppState, "forWhom" | "presetWas">) }),
    server: false,
  },
};

/** The slots of two states: each Settings key either has, then the app's own. */
function slotsOf(a: AppState, b: AppState): [string, Slot][] {
  const keys = new Set([...Object.keys(a.settings ?? {}), ...Object.keys(b.settings ?? {})]);
  return [...[...keys].map((k) => [`settings.${k}`, settingSlot(k)] as [string, Slot]), ...Object.entries(APP_SLOTS)];
}

/** Plain data compared by value: key order and a missing key against undefined don't count as a change. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b || (a == null && b == null);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const y = b as unknown[];
    return a.length === y.length && a.every((v, i) => same(v, y[i]));
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((k) => same(x[k], y[k]));
}

/** A change that can be taken back: each changed setting's value before it (`before`) and after (`after`). */
export type Undo = { before: Record<string, unknown>; after: Record<string, unknown>; at: number };

/** The settings that differ between two states, with their values in each; null when no setting changed. */
export function settingsChange(before: AppState, after: AppState, at = Date.now()): Undo | null {
  const was: Record<string, unknown> = {};
  const now: Record<string, unknown> = {};
  for (const [key, slot] of slotsOf(before, after)) {
    const a = slot.read(before);
    const b = slot.read(after);
    if (!same(a, b)) {
      was[key] = a;
      now[key] = b;
    }
  }
  return Object.keys(was).length ? { before: was, after: now, at } : null;
}

/** Changes this close together, to the same settings, are one (a slider dragged, a time typed): undone together. */
export const MERGE_MS = 1500;

/**
 * The bar's undo after `next`: one bar at a time, so a new change replaces the one shown, except that a run of
 * quick changes to the same settings keeps the values from before the first of them.
 */
export function nextUndo(shown: Undo | null, next: Undo): Undo {
  if (!shown || next.at - shown.at > MERGE_MS) return next;
  const a = Object.keys(shown.before).sort();
  const b = Object.keys(next.before).sort();
  if (a.length !== b.length || a.some((k, i) => k !== b[i])) return next;
  return { before: shown.before, after: next.after, at: next.at };
}

const slotFor = (key: string): Slot | undefined =>
  key.startsWith("settings.") ? settingSlot(key.slice("settings.".length)) : Object.prototype.hasOwnProperty.call(APP_SLOTS, key) ? APP_SLOTS[key] : undefined;

/** `state` with the undo's previous values written back: only those settings, everything else as it is now. */
export function restored(state: AppState, undo: Undo): AppState {
  let s = state;
  for (const [key, v] of Object.entries(undo.before)) s = slotFor(key)?.write(s, v) ?? s;
  return s;
}

/**
 * The same, split as the store takes it: the server-mirrored Settings as a patch (updateSettings), and the
 * app's own choices as a change of the state (update with sync).
 */
export function restorePatch(undo: Undo): { settings: Partial<Settings> | null; app: ((s: AppState) => AppState) | null } {
  const settings: Record<string, unknown> = {};
  const app: [Slot, unknown][] = [];
  for (const [key, v] of Object.entries(undo.before)) {
    const slot = slotFor(key);
    if (!slot) continue;
    if (slot.server) settings[key.slice("settings.".length)] = v;
    else app.push([slot, v]);
  }
  return {
    settings: Object.keys(settings).length ? (settings as Partial<Settings>) : null,
    app: app.length ? (s) => app.reduce((st, [slot, v]) => slot.write(st, v), s) : null,
  };
}
