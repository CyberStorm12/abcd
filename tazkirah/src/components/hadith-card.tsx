import Link from "next/link";
import type { Hadith } from "@/server/corpus";
import { ayahsQuotedInHadith } from "@/server/corpus";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { bnHadithNumber, sunnahUrl } from "@/lib/citation";
import { bn } from "@/lib/bn";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { GradeBadge, GradeDetails, HadithBn } from "./passage";
import { CopyButton, EnglishToggleText } from "./client-bits";

export function HadithCard({ h, standalone = false }: { h: Hadith; standalone?: boolean }) {
  const meta = COLLECTION_BY_SLUG[h.collection];
  const quoted = ayahsQuotedInHadith(h.id);
  const citation = `${meta?.bn ?? h.collection} ${bnHadithNumber(h.ref)}`;
  const sunnah = sunnahUrl(h.collection, h.ref);
  return (
    <article id={`h-${h.ref}`} className={`scroll-mt-20 ${standalone ? "" : "border-b border-rule py-7"}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href={`/hadith/${h.collection}/${h.ref}`} className="display text-[1.05rem] text-ink hover:text-green">
          {standalone ? citation : `হাদিস ${bnHadithNumber(h.ref)}`}
        </Link>
        <GradeBadge cls={h.grade_class} grades={h.grades} collection={h.collection} />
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

      {quoted.length > 0 && (
        <p className="mt-4 flex flex-wrap items-center gap-2 text-[0.82rem]">
          <span className="text-ink-3">এই হাদিসে উদ্ধৃত আয়াত:</span>
          {quoted.map((a) => (
            <Link key={a.id} href={`/quran/${a.surah}#${a.ayah}`} className="rounded-full bg-green-wash px-2.5 py-0.5 font-medium text-green hover:underline">
              {SURAH_NAMES_BN[a.surah - 1]} {bn(a.surah)}:{bn(a.ayah)}
            </Link>
          ))}
        </p>
      )}

      {standalone && (
        <div className="mt-6 space-y-3 border-t border-rule pt-4">
          <GradeDetails grades={h.grades} collection={h.collection} />
          <p className="text-[0.82rem] text-ink-3">
            অধ্যায় {bn(h.chapter ?? 0)}, হাদিস {bn(h.in_chapter ?? 0)}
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
