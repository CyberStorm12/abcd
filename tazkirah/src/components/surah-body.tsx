import Link from "next/link";
import type { Surah } from "@/server/corpus";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { toArabicDigits } from "@/lib/arabic";
import { quranHref } from "@/lib/hrefs";
import { bn } from "@/lib/bn";
import { AyahActions, AyahTr, PlaySurah } from "./quran-reader";
import { AyahNumber, Divider } from "./ornament";
import { IconBack, IconChevron } from "./icons";

const BISMILLAH = "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ";

export type SurahMeta = Pick<Surah, "id" | "name_ar" | "name_bn" | "revelation" | "ayah_count" | "bismillah">;
export type AyahRow = { id: number; ayah: number; ar: string; bn: string; links: number };

export function SurahHeader({ surah }: { surah: SurahMeta }) {
  return (
    <>
      <Link href="/quran" className="inline-flex items-center gap-1 text-[0.88rem] text-ink-3 hover:text-ink">
        <IconBack size={16} /> সূরার তালিকা
      </Link>
      <header className="rise mt-6 mb-10 text-center">
        <p className="font-quran text-[3rem] leading-tight text-ink" lang="ar" dir="rtl">
          {surah.name_ar}
        </p>
        <h1 className="display mt-2 text-[1.7rem] text-ink">সূরা {surah.name_bn}</h1>
        <p className="mt-1 text-[0.9rem] text-ink-3">
          {bn(surah.id)} নম্বর সূরা · {surah.revelation === "makkah" ? "মাক্কী" : "মাদানী"} · {bn(surah.ayah_count)} আয়াত
        </p>
        <PlaySurah />
        {surah.bismillah ? (
          <>
            <Divider className="mx-auto mt-8 max-w-xs" />
            <p className="ar-quran mt-5 !text-center !text-[1.9rem]" lang="ar">
              {BISMILLAH}
            </p>
          </>
        ) : null}
      </header>
    </>
  );
}

export function AyahItems({ ayahs }: { ayahs: AyahRow[] }) {
  return (
    <ol className="divide-y divide-rule">
      {ayahs.map((a) => (
        <li key={a.id} id={String(a.ayah)} data-ayah={a.ayah} className="scroll-mt-20 py-7">
          <AyahActions n={a.ayah} id={a.id} arabic={a.ar} linkCount={a.links} lead={<AyahNumber n={a.ayah} />} />
          <p className="ar-quran" lang="ar">
            {a.ar}
            <span className="mx-1 inline-block">{"۝" + toArabicDigits(a.ayah)}</span>
          </p>
          <div className="mt-3">
            <AyahTr n={a.ayah}>{a.bn}</AyahTr>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function SurahNav({ id }: { id: number }) {
  return (
    <>
      <nav className="mt-10 grid grid-cols-2 gap-3 border-t border-rule pt-6" aria-label="সূরা নেভিগেশন">
        {id > 1 ? (
          <Link href={quranHref(id - 1)} className="leaf flex items-center gap-2 p-4 !shadow-none hover:!border-rule-strong">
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
          <Link href={quranHref(id + 1)} className="leaf flex items-center justify-end gap-2 p-4 text-right !shadow-none hover:!border-rule-strong">
            <span>
              <span className="eyebrow block">পরের সূরা</span>
              <span className="font-semibold">{SURAH_NAMES_BN[id]}</span>
            </span>
            <IconChevron size={18} className="text-ink-3" />
          </Link>
        )}
      </nav>
      <p className="mt-6 text-center text-[0.78rem] text-ink-3">
        অনুবাদ: ড. আবু বকর মুহাম্মাদ যাকারিয়া (ডিফল্ট) · তিলাওয়াত: মিশারি রাশিদ আল-আফাসি (everyayah.com ও বিকল্প সার্ভার)
      </p>
    </>
  );
}
