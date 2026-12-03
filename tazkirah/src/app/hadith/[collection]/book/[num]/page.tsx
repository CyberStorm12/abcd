import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CHAPTER_PAGE_SIZE as PER_PAGE, chapterHadiths, getChapter, getCollection, listChapters } from "@/server/corpus";
import { HadithCard } from "@/components/hadith-card";
import { KeepAwake } from "@/components/keep-awake";
import { IconBack, IconChevron } from "@/components/icons";
import { bn } from "@/lib/bn";

type Params = Promise<{ collection: string; num: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { collection, num } = await params;
  const c = getCollection(collection);
  return { title: c ? `${c.name_bn} · অধ্যায় ${bn(num)}` : "হাদিস" };
}

export default async function ChapterPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { collection, num } = await params;
  const c = getCollection(collection);
  const ch = c && getChapter(collection, Number(num));
  if (!c || !ch) notFound();
  const pages = Math.max(1, Math.ceil(ch.count / PER_PAGE));
  const sp = (await searchParams).page;
  const page = Math.min(pages, Math.max(1, Math.floor(Number(Array.isArray(sp) ? sp[0] : sp)) || 1));
  const list = chapterHadiths(collection, ch.num, (page - 1) * PER_PAGE, PER_PAGE);
  const chapters = listChapters(collection);
  const idx = chapters.findIndex((x) => x.num === ch.num);
  const next = chapters[idx + 1];

  return (
    <div className="rise mx-auto max-w-3xl gutter pt-6 sm:px-6">
      <Link href={`/hadith/${collection}`} className="inline-flex min-h-12 items-center gap-1 text-[0.95rem] text-ink-2 hover:text-ink">
        <IconBack size={16} /> {c.name_bn}
      </Link>
      <header className="mt-5 mb-4 border-b border-rule pb-6">
        <p className="eyebrow">অধ্যায় {bn(ch.num)} · {bn(ch.count)} হাদিস</p>
        <h1 className="display mt-1 text-[1.6rem] leading-snug text-ink">{ch.name_bn || ch.name_en || ch.name_ar}</h1>
        {ch.name_ar && (
          <p className="mt-1 font-arabic text-[1.3rem] text-ink-2" lang="ar" dir="rtl">
            {ch.name_ar}
          </p>
        )}
      </header>
      {/* the screen stays on while the chapter is read */}
      <KeepAwake />
      {list.map((h) => (
        <HadithCard key={h.id} h={h} />
      ))}
      <nav className="mt-8 flex flex-wrap items-center justify-between gap-3" aria-label="পাতা">
        {page > 1 ? (
          <Link className="btn btn-quiet" href={`?page=${page - 1}`}>
            <IconBack size={16} /> আগের পাতা
          </Link>
        ) : (
          <span />
        )}
        <span className="text-[0.95rem] text-ink-3">
          পাতা {bn(page)} / {bn(pages)}
        </span>
        {page < pages ? (
          <Link className="btn btn-quiet" href={`?page=${page + 1}`}>
            পরের পাতা <IconChevron size={16} />
          </Link>
        ) : next ? (
          <Link className="btn btn-quiet" href={`/hadith/${collection}/book/${next.num}`}>
            পরের অধ্যায় <IconChevron size={16} />
          </Link>
        ) : (
          <span />
        )}
      </nav>
    </div>
  );
}
