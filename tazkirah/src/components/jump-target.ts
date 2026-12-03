"use client";

import { useEffect } from "react";

/** How long after a jump the part is kept in view while parts above it come in. */
const HOLD_MS = 2500;
/** What the person does that takes the page over from the jump. */
const TAKE_OVER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * A jump to a part of a page from another page ("/amal#alarm": the Ramadan card; "/amal#qada-added": the
 * home's qada line) or a quick link: the part comes after the page's first paint, later than the browser
 * looks for it, so once it is there (`ready`) it scrolls into view. Parts above it that come in later still
 * (the notifications card loads on its own) would push it down out of sight, so for a moment, until the
 * person scrolls or taps, it is brought back into view each time the page's height changes.
 */
export function useJumpTarget(id: string, ready: boolean) {
  useEffect(() => {
    if (!ready || window.location.hash !== `#${id}`) return;
    const jump = () => document.getElementById(id)?.scrollIntoView({ block: "start" });
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => jump());
    const stop = () => {
      resized?.disconnect();
      clearTimeout(first);
      clearTimeout(end);
      TAKE_OVER.forEach((e) => window.removeEventListener(e, stop));
    };
    const first = setTimeout(() => {
      jump();
      resized?.observe(document.body);
    }, 60);
    const end = setTimeout(stop, HOLD_MS);
    TAKE_OVER.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return stop;
  }, [id, ready]);
}
