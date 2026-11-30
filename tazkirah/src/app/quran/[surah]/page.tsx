import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAyahs, getSurah, linkCountsForSurah } from "@/server/corpus";
import { AyahActions, AyahTr, ReaderProvider } from "@/components/quran-reader";
import { AyahNumber, Divider } from "@/components/ornament";
import { IconBack, IconChevron } from "@/components/icons";
import { bn } from "@/lib/bn";
import { toArabicDigits } from "@/lib/arabic";
import { SURAH_NAMES_BN } from "@/content/surah-names";

type Params = Promise<{ surah: string }>;

export function generateStaticParams() {
  return Array.from({ length: 114 }, (_, i) => ({ surah: String(i + 1) }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const s = getSurah(Number((await params).surah));
  return { title: s ? `সূরা ${s.name_bn}` : "সূরা" };
}

const BISMILLAH = "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ";

export default async function SurahPage({ params }: { params: Params }) {
  const id = Number((await params).surah);
  const surah = Number.isInteger(id) ? getSurah(id) : undefined;
  if (!surah) notFound();
  const ayahs = getAyahs(id);
  const links = linkCountsForSurah(id);

  return (
    <ReaderProvider surah={id} total={surah.ayah_count}>
      <article className="mx-auto max-w-3xl px-4 pt-6 sm:px-6">
        <Link href="/quran" className="inline-flex items-center gap-1 text-[0.88rem] text-ink-3 hover:text-ink">
          <IconBack size={16} /> সূরার তালিকা
        </Link>

        <header className="rise mt-6 mb-10 text-center">
          <p className="font-quran text-[3rem] leading-tight text-ink" lang="ar" dir="rtl">
            {surah.name_ar}
          </p>
          <h1 className="display mt-2 text-[1.7rem] text-ink">
            সূরা {surah.name_bn}
          </h1>
          <p className="mt-1 text-[0.9rem] text-ink-3">
            {bn(surah.id)} নম্বর সূরা · {surah.revelation === "makkah" ? "মাক্কী" : "মাদানী"} · {bn(surah.ayah_count)} আয়াত
          </p>
          {surah.bismillah ? (
            <>
              <Divider className="mx-auto mt-8 max-w-xs" />
              <p className="ar-quran mt-5 !text-center !text-[1.9rem]" lang="ar">
                {BISMILLAH}
              </p>
            </>
          ) : null}
        </header>

        <ol className="divide-y divide-rule">
          {ayahs.map((a) => (
            <li key={a.id} id={String(a.ayah)} data-ayah={a.ayah} className="scroll-mt-20 py-7">
              <AyahActions n={a.ayah} id={a.id} arabic={a.ar} linkCount={links[a.ayah] ?? 0} lead={<AyahNumber n={a.ayah} />} />
              <p className="ar-quran" lang="ar">
                {a.ar}
                <span className="mx-1 inline-block">{"۝" + toArabicDigits(a.ayah)}</span>
              </p>
              <div className="mt-3">
                <AyahTr n={a.ayah}>{a.bn_zakaria}</AyahTr>
              </div>
            </li>
          ))}
        </ol>

        <nav className="mt-10 grid grid-cols-2 gap-3 border-t border-rule pt-6" aria-label="সূরা নেভিগেশন">
          {id > 1 ? (
            <Link href={`/quran/${id - 1}`} className="leaf flex items-center gap-2 p-4 !shadow-none hover:!border-rule-strong">
              <IconBack size={18} className="text-ink-3" />
              <span>
                <span className="eyebrow block">আগের সূরা</span>
                <span className="font-semibold">{SURAH_NAMES_BN[id - 2]}</span>
              </span>
            </Link>
          ) : (
            <span />
          )}
          {id < 114 && (
            <Link href={`/quran/${id + 1}`} className="leaf flex items-center justify-end gap-2 p-4 text-right !shadow-none hover:!border-rule-strong">
              <span>
                <span className="eyebrow block">পরের সূরা</span>
                <span className="font-semibold">{SURAH_NAMES_BN[id]}</span>
              </span>
              <IconChevron size={18} className="text-ink-3" />
            </Link>
          )}
        </nav>
        <p className="mt-6 text-center text-[0.78rem] text-ink-3">
          অনুবাদ: ড. আবু বকর মুহাম্মাদ যাকারিয়া (ডিফল্ট) · তিলাওয়াত: মিশারি রাশিদ আল-আফাসি (everyayah.com)
        </p>
      </article>
    </ReaderProvider>
  );
}
