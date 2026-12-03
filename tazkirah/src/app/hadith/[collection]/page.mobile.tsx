import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCollection, listChapters, listCollections } from "@/server/corpus";
import { JumpToNumber } from "@/components/mobile/hadith-pages";
import { IconBack } from "@/components/icons";
import { chapterHref } from "@/lib/hrefs";
import { bn } from "@/lib/bn";

type Params = Promise<{ collection: string }>;

export function generateStaticParams() {
  return listCollections().map((c) => ({ collection: c.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const c = getCollection((await params).collection);
  return { title: c?.name_bn ?? "হাদিস" };
}

/** Android build: chapter list, prerendered for each of the 17 books. */
export default async function CollectionPage({ params }: { params: Params }) {
  const { collection } = await params;
  const c = getCollection(collection);
  if (!c) notFound();
  const chapters = listChapters(collection);
  return (
    <div className="rise mx-auto max-w-3xl gutter pt-6 sm:px-6">
      <Link href="/hadith/" className="inline-flex min-h-12 items-center gap-1 text-[0.95rem] text-ink-2 hover:text-ink">
        <IconBack size={16} /> সব গ্রন্থ
      </Link>
      <header className="mt-5 mb-8">
        <p className="font-arabic text-[1.8rem] text-ink-2" lang="ar" dir="rtl">
          {c.name_ar}
        </p>
        <h1 className="display text-[2rem] text-ink">{c.name_bn}</h1>
        <p className="mt-1 text-[0.95rem] text-ink-3">
          {c.name_en} · {bn(c.total.toLocaleString("en-US"))} হাদিস · {bn(chapters.length)}টি অধ্যায়
        </p>
        <JumpToNumber collection={collection} />
      </header>
      <ol className="divide-y divide-rule border-y border-rule">
        {chapters.map((ch) => (
          <li key={ch.num}>
            <Link href={chapterHref(collection, ch.num)} className="group flex items-center gap-4 py-3.5">
              <span className="w-9 shrink-0 text-right font-semibold text-ink-3 tabular-nums">{bn(ch.num)}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-ink group-hover:text-green">{ch.name_bn || ch.name_en || ch.name_ar}</span>
              </span>
              <span className="shrink-0 text-[0.95rem] text-ink-3">{bn(ch.count)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
