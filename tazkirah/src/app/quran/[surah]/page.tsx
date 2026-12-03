import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAyahs, getSurah, linkCountsForSurah } from "@/server/corpus";
import { ReaderProvider } from "@/components/quran-reader";
import { AyahItems, SurahHeader, SurahNav } from "@/components/surah-body";

type Params = Promise<{ surah: string }>;

export function generateStaticParams() {
  return Array.from({ length: 114 }, (_, i) => ({ surah: String(i + 1) }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const s = getSurah(Number((await params).surah));
  return { title: s ? `সূরা ${s.name_bn}` : "সূরা" };
}

export default async function SurahPage({ params }: { params: Params }) {
  const id = Number((await params).surah);
  const surah = Number.isInteger(id) ? getSurah(id) : undefined;
  if (!surah) notFound();
  const ayahs = getAyahs(id);
  const links = linkCountsForSurah(id);

  return (
    <ReaderProvider surah={id} total={surah.ayah_count}>
      <article className="mx-auto max-w-3xl gutter pt-6 sm:px-6">
        <SurahHeader surah={surah} />
        <AyahItems ayahs={ayahs.map((a) => ({ id: a.id, ayah: a.ayah, ar: a.ar, bn: a.bn_zakaria, links: links[a.ayah] ?? 0 }))} />
        <SurahNav id={id} />
      </article>
    </ReaderProvider>
  );
}
