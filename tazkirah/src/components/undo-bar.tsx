"use client";

/**
 * "আগের মতো করুন": for ten seconds after a change of the settings (on আমল, and in the setup opened again from
 * it), a bar that puts back exactly what that change changed (lib/undo.ts). One bar at a time: a new change
 * replaces it. The Settings go back through updateSettings and the app's own choices through update with
 * sync, so the reminders are arranged again as after any change. Never for a tick, a bookmark, the make-up
 * counts or "আজ করেছি": those are no settings. The time stands still while a finger or the focus is on it.
 */
import { useEffect, useRef, useState } from "react";
import { getAppState, update, updateSettings, useAppState, type AppState } from "@/lib/store";
import { nextUndo, restorePatch, settingsChange, type Undo } from "@/lib/undo";

/** How long the bar stays after the last change. */
export const UNDO_MS = 10_000;

/**
 * Fixed over the app's tab bar; `inline`: where the page puts it (the setup, in its own bottom bar, which grows
 * with a large font).
 */
export function UndoBar({ inline = false }: { inline?: boolean }) {
  const app = useAppState();
  const seen = useRef<AppState | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [held, setHeld] = useState(false);

  // every change of the store is compared with the one before it: only the settings count
  useEffect(() => {
    if (!app) return;
    const before = seen.current;
    seen.current = app;
    if (!before || before === app) return;
    const change = settingsChange(before, app);
    if (change) setUndo((shown) => nextUndo(shown, change));
  }, [app]);

  useEffect(() => {
    if (!undo || held) return;
    const t = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [undo, held]);

  const restore = () => {
    if (!undo) return;
    const p = restorePatch(undo);
    if (p.settings) updateSettings(p.settings);
    if (p.app) update(p.app, { sync: true });
    // putting it back is no new change to undo
    seen.current = getAppState();
    setUndo(null);
    setHeld(false);
  };

  return (
    // always there, so a screen reader hears the bar when it comes
    <div
      role="status"
      className={inline ? "" : "pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-h)+0.75rem+env(safe-area-inset-bottom))] z-30 gutter lg:bottom-6"}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {undo && (
        <div className={`leaf pointer-events-auto mx-auto flex max-w-md flex-wrap items-center justify-between gap-x-4 py-0.5 pr-2 pl-4 ${inline ? "mb-2 !shadow-none" : "shadow-lg"}`}>
          <span className="text-[0.95rem] text-ink-2">বদলানো হয়েছে</span>
          <button type="button" onClick={restore} className="btn btn-text !px-3 text-[0.95rem]">
            আগের মতো করুন
          </button>
        </div>
      )}
    </div>
  );
}
