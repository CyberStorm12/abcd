import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CHAPTER_PAGE_SIZE, chapterPosition, getChapter, getCollection, getHadith, hadithNeighbours } from "@/server/corpus";
import { HadithCard } from "@/components/hadith-card";
import { KeepAwake } from "@/components/keep-awake";
import { IconBack, IconChevron } from "@/components/icons";
import { bnHadithNumber, parseHadithNumber } from "@/lib/citation";

type Params = Promise<{ collection: string; ref: string }>;

/** The number in the URL as cited: "82a", "৮২ক", "82%20A" → "82a". */
function refFrom(raw: string): string {
  let s = raw;
  try {
    s = decodeURIComponent(raw);
  } catch {
    // a malformed escape: use it as typed
  }
  return parseHadithNumber(s) ?? s.toLowerCase();
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { collection, ref } = await params;
  const c = getCollection(collection);
  return { title: c ? `${c.name_bn} ${bnHadithNumber(refFrom(ref))}` : "হাদিস" };
}

export default async function HadithPage({ params }: { params: Params }) {
  const { collection, ref: rawRef } = await params;
  const ref = refFrom(rawRef);
  const c = getCollection(collection);
  // Sahih Muslim: "82" → first chain "82a" when only lettered chains exist
  const h = c && (getHadith(collection, ref) ?? getHadith(collection, `${ref}a`));
  if (!c || !h) notFound();
  const ch = h.chapter != null ? getChapter(collection, h.chapter) : undefined;
  // the chapter page that lists this narration, so the #h- anchor finds it
  const page = ch ? Math.ceil(chapterPosition(h) / CHAPTER_PAGE_SIZE) : 1;
  const { prev, next } = hadithNeighbours(h);
  return (
    <div className="rise mx-auto max-w-3xl gutter pt-6 sm:px-6">
      <Link
        href={ch ? `/hadith/${collection}/book/${ch.num}${page > 1 ? `?page=${page}` : ""}#h-${h.ref}` : `/hadith/${collection}`}
        className="inline-flex min-h-12 items-center gap-1 text-[0.95rem] text-ink-2 hover:text-ink"
      >
        <IconBack size={16} /> {ch?.name_bn ?? ch?.name_en ?? c.name_bn}
      </Link>
      {/* the screen stays on while the hadith is read */}
      <KeepAwake />
      <div className="mt-6">
        <HadithCard h={h} standalone />
      </div>
      <nav className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-5" aria-label="হাদিস নেভিগেশন">
        {prev ? (
          <Link className="btn btn-quiet" href={`/hadith/${collection}/${prev}`}>
            <IconBack size={16} /> {bnHadithNumber(prev)}
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link className="btn btn-quiet ml-auto" href={`/hadith/${collection}/${next}`}>
            {bnHadithNumber(next)} <IconChevron size={16} />
          </Link>
        )}
      </nav>
    </div>
  );
}
