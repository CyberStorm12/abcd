import Link from "next/link";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { bnHadithNumber, sunnahUrl } from "@/lib/citation";
import { hadithHref, quranHref } from "@/lib/hrefs";
import { bn } from "@/lib/bn";
import type { Grade, GradeClass } from "@/lib/grades";
import { GradeBadge, GradeDetails, HadithBn } from "./passage";
import { CopyButton, EnglishToggleText } from "./client-bits";

/** One narration as stored for display (server corpus or the app's bundled JSON). */
export type HadithData = {
  ref: string;
  n?: number | null;
  chapter?: number | null;
  ar: string | null;
  bn: string | null;
  en: string | null;
  g: GradeClass;
  gr: Grade[];
  /** ayahs quoted in this hadith: [surah, ayah] */
  q: [number, number][];
};

export function HadithItem({ collection, h, standalone = false }: { collection: string; h: HadithData; standalone?: boolean }) {
  const meta = COLLECTION_BY_SLUG[collection];
  const citation = `${meta?.bn ?? collection} ${bnHadithNumber(h.ref)}`;
  const sunnah = sunnahUrl(collection, h.ref);
  return (
    <article id={`h-${h.ref}`} className={`scroll-mt-20 ${standalone ? "" : "border-b border-rule py-7"}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href={hadithHref(collection, h.ref)} className="display text-[1.05rem] text-ink hover:text-green">
          {standalone ? citation : `হাদিস ${bnHadithNumber(h.ref)}`}
        </Link>
        <GradeBadge cls={h.g} grades={h.gr} collection={collection} />
        <span className="flex-1" />
        <CopyButton text={`${h.bn ?? h.en ?? ""}\n— ${citation}`} />
      </div>

      {h.ar && (
        <details className="group mb-3" open={standalone}>
          <summary className="mb-2 inline-flex cursor-pointer list-none items-center gap-1 text-[0.8rem] font-medium text-ink-3 hover:text-ink">
            <span className="group-open:hidden">আরবি পাঠ দেখুন</span>
            <span className="hidden group-open:inline">আরবি পাঠ</span>
          </summary>
          <p className="ar-hadith" lang="ar">
            {h.ar}
          </p>
        </details>
      )}

      {h.bn ? (
        <>
          <HadithBn text={h.bn} />
          <EnglishToggleText text={h.en} />
        </>
      ) : (
        <>
          <p className="mb-2 inline-block rounded-md bg-paper-sunk px-2 py-0.5 text-[0.75rem] text-ink-3">বাংলা অনুবাদ আমাদের উৎসে নেই — ইংরেজি অনুবাদ</p>
          <p className="en-text">{h.en}</p>
        </>
      )}

      {h.q.length > 0 && (
        <p className="mt-4 flex flex-wrap items-center gap-2 text-[0.82rem]">
          <span className="text-ink-3">এই হাদিসে উদ্ধৃত আয়াত:</span>
          {h.q.map(([s, a]) => (
            <Link key={`${s}:${a}`} href={quranHref(s, a)} className="rounded-full bg-green-wash px-2.5 py-0.5 font-medium text-green hover:underline">
              {SURAH_NAMES_BN[s - 1]} {bn(s)}:{bn(a)}
            </Link>
          ))}
        </p>
      )}

      {standalone && (
        <div className="mt-6 space-y-3 border-t border-rule pt-4">
          <GradeDetails grades={h.gr} collection={collection} />
          <p className="text-[0.82rem] text-ink-3">
            অধ্যায় {bn(h.chapter ?? 0)}, হাদিস {bn(h.n ?? 0)}
            {sunnah && (
              <>
                {" · "}
                <a href={sunnah} target="_blank" rel="noreferrer" className="link">
                  sunnah.com-এ মিলিয়ে দেখুন
                </a>
              </>
            )}
          </p>
        </div>
      )}
    </article>
  );
}
