"use client";

import { useEffect, useMemo, useState } from "react";
import type { Library } from "@/content/library-types";
import { DEED_BY_ID } from "@/content/deeds";
import { localDayIndex, passageForDay } from "@/lib/daily";
import { citeBn, refHref } from "@/lib/citation";
import { getJson } from "@/lib/app-data";
import { useAppState } from "@/lib/store";
import { Today } from "../today";

type Epigraph = { ar: string; bn: string; citation: string; href: string } | null;

/**
 * Home in the offline app: today's passage is picked on the phone, for the reader's own calendar day,
 * from the bundled library (which also lets each of today's reminders open its passage).
 */
export function MobileHome({ epigraph }: { epigraph: Epigraph }) {
  const app = useAppState();
  const [lib, setLib] = useState<Library | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    getJson<Library>("/data/library.json").then(setLib).catch(() => {});
  }, []);
  useEffect(() => {
    // the app can stay open, or come back from the background, across midnight
    const tick = () => setNow(Date.now());
    const t = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const day = localDayIndex(now, app?.settings.place?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const daily = useMemo(() => {
    const pick = lib ? passageForDay(lib, day) : null;
    return pick
      ? { deedTitle: DEED_BY_ID[pick.deedId]?.title ?? "", passage: pick.passage, citation: citeBn(pick.passage.ref), href: refHref(pick.passage.ref) }
      : null;
  }, [lib, day]);
  return <Today daily={daily} epigraph={epigraph} library={lib?.deeds ?? null} />;
}
