"use client";

/**
 * The screen kept on while a reading page is open (the Quran reader, a hadith chapter): long reading
 * shouldn't be cut off by the phone's screen timeout. In the Android app through the window's
 * FLAG_KEEP_SCREEN_ON (PhoneCarePlugin.keepScreenOn); on the web through the Screen Wake Lock API, where
 * the browser has it. It lets go after IDLE_MS without a touch, scroll or key, so a phone put down with
 * the page open still sleeps; the next touch holds it again. Only while the page is open.
 */
import { useEffect } from "react";
import { IS_APP } from "./target";

/** No touch, scroll or key for this long: the phone's own screen timeout applies again. */
export const IDLE_MS = 10 * 60_000;

/** What starts (or restarts) the idle time. */
const ACTIVITY = ["pointerdown", "keydown", "scroll", "wheel", "touchstart"] as const;

type Sentinel = { release(): Promise<void>; addEventListener?(type: "release", fn: () => void): void };
type WakeLockApi = { request(type: "screen"): Promise<Sentinel> };

export function useKeepAwake(active = true): void {
  useEffect(() => {
    if (!active) return;
    let wanted = false; // hold the screen: a touch, scroll or key within IDLE_MS
    let gone = false; // the page has closed
    let lock: Sentinel | null = null;
    let asking = false;
    let idle: ReturnType<typeof setTimeout> | undefined;

    // the browser's lock: idempotent, so it can run on every touch (the browser drops it when the page hides)
    const web = () => {
      const wl = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
      if (!wl) return;
      if (wanted && !lock && !asking && document.visibilityState === "visible") {
        asking = true;
        wl.request("screen")
          .then((l) => {
            asking = false;
            if (!wanted || gone) return void l.release().catch(() => {});
            lock = l;
            l.addEventListener?.("release", () => {
              if (lock === l) lock = null;
            });
          })
          .catch(() => {
            asking = false;
          });
      } else if (!wanted && lock) {
        const l = lock;
        lock = null;
        void l.release().catch(() => {});
      }
    };
    const set = (on: boolean) => {
      if (IS_APP) {
        if (on === wanted) return;
        wanted = on;
        void import("./phone-care").then((m) => m.keepScreenOn(on)).catch(() => {});
        return;
      }
      wanted = on;
      web();
    };
    const touched = () => {
      clearTimeout(idle);
      idle = setTimeout(() => set(false), IDLE_MS);
      set(true);
    };
    const visibility = () => {
      if (document.visibilityState === "visible") touched();
    };

    touched();
    for (const e of ACTIVITY) window.addEventListener(e, touched, { passive: true, capture: true });
    document.addEventListener("visibilitychange", visibility);
    return () => {
      gone = true;
      clearTimeout(idle);
      for (const e of ACTIVITY) window.removeEventListener(e, touched, { capture: true });
      document.removeEventListener("visibilitychange", visibility);
      set(false);
    };
  }, [active]);
}
