"use client";

import { useEffect, useState } from "react";
import { getJson } from "@/lib/app-data";
import { ReaderProvider } from "../quran-reader";
import { AyahItems, SurahHeader, SurahNav, type AyahRow, type SurahMeta } from "../surah-body";

type SurahFile = { ids: number[]; ar: string[]; links: number[]; zakaria: string[] };

/** App build: ayahs come from the bundled JSON, so each surah's text ships once. */
export function MobileSurah({ surah }: { surah: SurahMeta }) {
  const [ayahs, setAyahs] = useState<AyahRow[] | null>(null);

  useEffect(() => {
    setAyahs(null);
    getJson<SurahFile>(`/data/quran/${surah.id}.json`)
      .then((d) => setAyahs(d.ids.map((id, i) => ({ id, ayah: i + 1, ar: d.ar[i], bn: d.zakaria[i], links: d.links[i] }))))
      .catch(() => setAyahs([]));
  }, [surah.id]);

  // content arrives after the browser's own #ayah jump, so scroll once it's there
  useEffect(() => {
    if (!ayahs?.length || !location.hash) return;
    document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ block: "start" });
  }, [ayahs]);

  return (
    <ReaderProvider surah={surah.id} total={surah.ayah_count} observeKey={ayahs?.length ?? 0}>
      <article className="mx-auto max-w-3xl px-4 pt-6 sm:px-6">
        <SurahHeader surah={surah} />
        {ayahs ? <AyahItems ayahs={ayahs} /> : <div className="min-h-[60vh]" aria-busy />}
        <SurahNav id={surah.id} />
      </article>
    </ReaderProvider>
  );
}
