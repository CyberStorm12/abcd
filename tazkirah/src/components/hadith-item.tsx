import Link from "next/link";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { bnHadithNumber, sunnahUrl } from "@/lib/citation";
import { hadithHref, quranHref } from "@/lib/hrefs";
import { bn } from "@/lib/bn";
import type { Grade, GradeClass } from "@/lib/grades";
import { bookNumbersLine, type BookNum } from "@/lib/book-numbers";
import { GradeBadge, GradeDetails, HadithBn } from "./passage";
import { CopyButton, EnglishToggleText } from "./client-bits";
import { shareText } from "@/lib/share-text";
import { ShareMenu } from "./share-menu";
import { ListenButton } from "./listen";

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
  /** The number that was opened, when the source merged it into this record (bukhari 299 → 301). */
  alias?: string;
  /** Every number this record holds, when the source merged several (["299", "300", "301"]). */
  merged?: string[];
  /** Its numbers in the printed Bangla books (আধুনিক প্রকাশনী, ইসলামিক ফাউন্ডেশন), from the source's own brackets. */
  bk?: BookNum[];
};

/** "২৯৯–৩০১" for a run of plain numbers, else "২৮১৫, ২৮১৫খ". */
function numberList(refs: string[]): string {
  const plain = refs.every((r) => /^\d+$/.test(r));
  const run = plain && refs.every((r, i) => i === 0 || Number(r) === Number(refs[i - 1]) + 1);
  return run && refs.length > 1 ? `${bnHadithNumber(refs[0])}–${bnHadithNumber(refs[refs.length - 1])}` : refs.map(bnHadithNumber).join(", ");
}

export function HadithItem({ collection, h, standalone = false }: { collection: string; h: HadithData; standalone?: boolean }) {
  const meta = COLLECTION_BY_SLUG[collection];
  const citation = `${meta?.bn ?? collection} ${bnHadithNumber(h.ref)}`;
  const sunnah = sunnahUrl(collection, h.ref);
  const arOnly = !h.bn && !h.en;
  const note = h.alias
    ? `${meta?.short ?? collection} ${bnHadithNumber(h.alias)} নম্বরটি আমাদের উৎসে আলাদা নেই, ${bnHadithNumber(h.ref)}-এর সাথে একত্রে আছে।`
    : h.merged && h.merged.length > 1
      ? `আরবি ও ইংরেজি পাঠে ${numberList(h.merged)} নম্বর একত্রে আছে।`
      : null;
  return (
    <article id={`h-${h.ref}`} className={`scroll-mt-20 ${standalone ? "" : "border-b border-rule py-7"}`}>
      <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-2">
        <Link href={hadithHref(collection, h.ref)} className="display inline-flex min-h-12 items-center text-[1.05rem] text-ink hover:text-green">
          {standalone ? citation : `হাদিস ${bnHadithNumber(h.ref)}`}
        </Link>
        <GradeBadge cls={h.g} grades={h.gr} collection={collection} />
        <span className="flex-1" />
        {/* the copy as the share's text: the citation with its grade (and a ruling-out grader's words) */}
        <CopyButton text={shareText({ text: h.bn ?? h.en ?? h.ar, citation, grade: h.g, grades: h.gr })} />
        <ShareMenu passage={{ ar: h.ar, text: h.bn ?? h.en, citation, grade: h.g, grades: h.gr }} label={`${citation} শেয়ার`} />
      </div>
      {standalone && bookNumbersLine(h.bk) && <p className="-mt-2 mb-3 text-[0.95rem] leading-7 text-ink-3">বাংলা বইয়ে: {bookNumbersLine(h.bk)}</p>}

      {/* before the Arabic and the text itself: those who can't read it well find it first */}
      {h.bn && <ListenButton text={h.bn} citation={citation} className="mb-3" />}

      {note && <p className="mb-3 text-[0.95rem] text-ink-3">{note}</p>}
      {arOnly && (
        <p className="inline-block rounded-md bg-paper-sunk px-2 py-0.5 text-[0.95rem] text-ink-3">এই হাদিসের অনুবাদ আমাদের উৎসে নেই, শুধু আরবি পাঠ আছে।</p>
      )}

      {h.ar && (
        <details className="group mb-3" open={standalone || arOnly}>
          <summary className="inline-flex min-h-12 cursor-pointer list-none items-center gap-1 text-[0.95rem] font-medium text-ink-3 hover:text-ink">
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
      ) : h.en ? (
        <>
          <p className="mb-2 inline-block rounded-md bg-paper-sunk px-2 py-0.5 text-[0.95rem] text-ink-3">বাংলা অনুবাদ আমাদের উৎসে নেই, ইংরেজি অনুবাদ দেখুন</p>
          <p className="en-text">{h.en}</p>
        </>
      ) : null}

      {h.q.length > 0 && (
        <p className="mt-4 flex flex-wrap items-center gap-2 text-[0.95rem]">
          <span className="text-ink-3">এই হাদিসে উদ্ধৃত আয়াত:</span>
          {h.q.map(([s, a]) => (
            <Link key={`${s}:${a}`} href={quranHref(s, a)} className="inline-flex min-h-12 items-center rounded-full bg-green-wash px-3.5 font-medium text-green hover:underline">
              {SURAH_NAMES_BN[s - 1]} {bn(s)}:{bn(a)}
            </Link>
          ))}
        </p>
      )}

      {standalone && (
        <div className="mt-6 space-y-3 border-t border-rule pt-4">
          <GradeDetails grades={h.gr} collection={collection} />
          {(h.chapter != null && h.n != null) || sunnah ? (
            <p className="text-[0.95rem] text-ink-3">
              {h.chapter != null && h.n != null && `অধ্যায় ${bn(h.chapter)}, হাদিস ${bn(h.n)}`}
              {h.chapter != null && h.n != null && sunnah && " · "}
              {sunnah && (
                <a href={sunnah} target="_blank" rel="noreferrer" className="link inline-flex min-h-12 items-center">
                  sunnah.com-এ মিলিয়ে দেখুন
                </a>
              )}
            </p>
          ) : null}
        </div>
      )}
    </article>
  );
}
