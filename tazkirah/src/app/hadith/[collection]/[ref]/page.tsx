import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getChapter, getCollection, getHadith, hadithNeighbours } from "@/server/corpus";
import { HadithCard } from "@/components/hadith-card";
import { IconBack, IconChevron } from "@/components/icons";
import { bnHadithNumber } from "@/lib/citation";

type Params = Promise<{ collection: string; ref: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { collection, ref } = await params;
  const c = getCollection(collection);
  return { title: c ? `${c.name_bn} ${bnHadithNumber(decodeURIComponent(ref))}` : "হাদিস" };
}

export default async function HadithPage({ params }: { params: Params }) {
  const { collection, ref: rawRef } = await params;
  const ref = decodeURIComponent(rawRef).toLowerCase();
  const c = getCollection(collection);
  // Sahih Muslim: "82" → first chain "82a" when only lettered chains exist
  const h = c && (getHadith(collection, ref) ?? getHadith(collection, `${ref}a`));
  if (!c || !h) notFound();
  const ch = h.chapter != null ? getChapter(collection, h.chapter) : undefined;
  const { prev, next } = hadithNeighbours(h);
  return (
    <div className="rise mx-auto max-w-3xl px-4 pt-6 sm:px-6">
      <Link href={ch ? `/hadith/${collection}/book/${ch.num}#h-${h.ref}` : `/hadith/${collection}`} className="inline-flex items-center gap-1 text-[0.88rem] text-ink-3 hover:text-ink">
        <IconBack size={16} /> {ch?.name_bn ?? ch?.name_en ?? c.name_bn}
      </Link>
      <div className="mt-6">
        <HadithCard h={h} standalone />
      </div>
      <nav className="mt-10 flex items-center justify-between gap-3 border-t border-rule pt-5" aria-label="হাদিস নেভিগেশন">
        {prev ? (
          <Link className="btn btn-quiet" href={`/hadith/${collection}/${prev}`}>
            <IconBack size={16} /> {bnHadithNumber(prev)}
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link className="btn btn-quiet" href={`/hadith/${collection}/${next}`}>
            {bnHadithNumber(next)} <IconChevron size={16} />
          </Link>
        )}
      </nav>
    </div>
  );
}
