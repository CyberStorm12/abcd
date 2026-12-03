import type { Hadith } from "@/server/corpus";
import { ayahsQuotedInHadith, bookNumbersOf } from "@/server/corpus";
import { HadithItem } from "./hadith-item";

/** Server wrapper: adds the ayahs this hadith quotes, then renders the shared view. */
export function HadithCard({ h, standalone = false }: { h: Hadith; standalone?: boolean }) {
  const q = ayahsQuotedInHadith(h.id).map((a) => [a.surah, a.ayah] as [number, number]);
  return (
    <HadithItem
      collection={h.collection}
      standalone={standalone}
      h={{
        ref: h.ref, n: h.in_chapter, chapter: h.chapter, ar: h.ar, bn: h.bn, en: h.en,
        g: h.grade_class, gr: h.grades, q, alias: h.alias, merged: h.merged,
        ...(standalone ? { bk: bookNumbersOf(h.collection, h.ref) } : {}),
      }}
    />
  );
}
