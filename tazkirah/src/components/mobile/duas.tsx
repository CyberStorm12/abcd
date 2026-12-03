"use client";

import { useEffect, useState } from "react";
import type { Duas } from "@/content/duas-types";
import { getJson } from "@/lib/app-data";
import { AdhkarIndex, DuaIndex, QuranDuaIndex } from "../duas";

/** The dua pages in the offline app, from the bundled /data/duas.json (scripts/data/mobile.ts). */
export function MobileDuas({ page }: { page: "dua" | "adhkar" | "quran" }) {
  const [duas, setDuas] = useState<Duas | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    getJson<Duas>("/data/duas.json")
      .then((d) => {
        setDuas(d);
        // a link to a card (#id): there once the page is
        const id = decodeURIComponent(window.location.hash.slice(1));
        if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
      })
      .catch(() => setFailed(true));
  }, []);
  if (failed) return <p className="mx-auto max-w-2xl gutter py-16 text-ink-3">দোয়াগুলো খোলা গেল না। অ্যাপটি বন্ধ করে আবার খুলুন।</p>;
  if (!duas) return <div className="min-h-[60vh]" aria-busy />;
  if (page === "adhkar") return <AdhkarIndex sections={duas.adhkar} />;
  if (page === "quran") return <QuranDuaIndex items={duas.quran} />;
  return <DuaIndex sections={duas.occasions} />;
}
