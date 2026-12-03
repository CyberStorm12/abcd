"use client";

import { useKeepAwake } from "@/lib/keep-awake";

/** The screen kept on while a reading page is open (lib/keep-awake.ts), for a page rendered on the server. */
export function KeepAwake() {
  useKeepAwake();
  return null;
}
