import Link from "next/link";
import type { Surah } from "@/server/corpus";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { toArabicDigits } from "@/lib/arabic";
import { quranHref } from "@/lib/hrefs";
import { bn } from "@/lib/bn";
import { AyahActions, AyahTr, PlaySurah, ReadingSettings, ReadLink, ReciterCredit, TranslationCredit } from "./quran-reader";
import { SurahDownload } from "./surah-download";
import { AyahNumber, Divider } from "./ornament";
import { IconBack, IconChevron } from "./icons";

const BISMILLAH = "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ";

export type SurahMeta = Pick<Surah, "id" | "name_ar" | "name_bn" | "revelation" | "ayah_count" | "bismillah">;
export type AyahRow = { id: number; ayah: number; ar: string; bn: string; links: number };

export function SurahHeader({ surah }: { surah: SurahMeta }) {
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <Link href="/quran" className="inline-flex min-h-12 items-center gap-1 text-[0.95rem] text-ink-3 hover:text-ink">
          <IconBack size={16} /> সূরার তালিকা
        </Link>
        <ReadingSettings />
      </div>
      <header className="rise mt-3 mb-10 text-center">
        <p className="font-quran text-[3rem] leading-tight text-ink" lang="ar" dir="rtl">
          {surah.name_ar}
        </p>
        <h1 className="display mt-2 text-[1.7rem] text-ink">সূরা {surah.name_bn}</h1>
        <p className="mt-1 text-[0.95rem] text-ink-3">
          {bn(surah.id)} নম্বর সূরা · {surah.revelation === "makkah" ? "মাক্কী" : "মাদানী"} · {bn(surah.ayah_count)} আয়াত
        </p>
        <PlaySurah />
        <SurahDownload surah={surah.id} />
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
        // off screen, a row is laid out only when it comes near (a long surah opens and scrolls lightly); the one
        // being listened to is marked (data-current, set by its AyahActions)
        <li
          key={a.id}
          id={String(a.ayah)}
          data-ayah={a.ayah}
          className="-mx-[min(0.75rem,3vw)] px-[min(0.75rem,3vw)] py-7 transition-colors [contain-intrinsic-size:auto_26rem] [content-visibility:auto] data-[current]:bg-green-wash/60"
        >
          <AyahActions n={a.ayah} id={a.id} arabic={a.ar} tr={a.bn} linkCount={a.links} lead={<AyahNumber n={a.ayah} />} />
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
          <ReadLink surah={id - 1} href={quranHref(id - 1)} className="leaf flex items-center gap-2 p-4 !shadow-none hover:!border-rule-strong">
            <IconBack size={18} className="text-ink-3" />
            <span>
              <span className="eyebrow block">আগের সূরা</span>
              <span className="font-semibold">{SURAH_NAMES_BN[id - 2]}</span>
            </span>
          </ReadLink>
        ) : (
          <span />
        )}
        {id < 114 && (
          <ReadLink surah={id + 1} href={quranHref(id + 1)} className="leaf flex items-center justify-end gap-2 p-4 text-right !shadow-none hover:!border-rule-strong">
            <span>
              <span className="eyebrow block">পরের সূরা</span>
              <span className="font-semibold">{SURAH_NAMES_BN[id]}</span>
            </span>
            <IconChevron size={18} className="text-ink-3" />
          </ReadLink>
        )}
      </nav>
      <p className="mt-6 text-center text-[0.95rem] text-ink-3">
        <TranslationCredit /> · <ReciterCredit />
      </p>
    </>
  );
}
