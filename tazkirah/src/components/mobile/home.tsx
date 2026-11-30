"use client";

import { useEffect, useState } from "react";
import type { Library } from "@/content/library-types";
import { DEED_BY_ID } from "@/content/deeds";
import { passageForDay, dhakaDayIndex } from "@/lib/daily";
import { citeBn, refHref } from "@/lib/citation";
import { getJson } from "@/lib/app-data";
import { Today } from "../today";

type Epigraph = { ar: string; bn: string; citation: string; href: string } | null;

/** Home in the offline app: today's passage is picked on the phone, from the bundled library. */
export function MobileHome({ epigraph }: { epigraph: Epigraph }) {
  const [daily, setDaily] = useState<Parameters<typeof Today>[0]["daily"]>(null);
  useEffect(() => {
    getJson<Library>("/data/library.json")
      .then((lib) => {
        const pick = passageForDay(lib, dhakaDayIndex());
        if (pick) {
          setDaily({
            deedTitle: DEED_BY_ID[pick.deedId]?.title ?? "",
            passage: pick.passage,
            citation: citeBn(pick.passage.ref),
            href: refHref(pick.passage.ref),
          });
        }
      })
      .catch(() => {});
  }, []);
  return <Today daily={daily} epigraph={epigraph} />;
}
