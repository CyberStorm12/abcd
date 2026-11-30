import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
import { findPassage, getLibrary } from "@/server/library";
import { getAyahs, getHadith } from "@/server/corpus";
import { parseRef } from "@/lib/refs";
import { refHref, sunnahUrl } from "@/lib/citation";
import { reminderTitle } from "@/lib/message";
import { PRAYERS } from "@/lib/settings";
import { GradeBadge, GradeDetails, HadithBn, SourceLink } from "@/components/passage";
import { AyahTexts, CopyButton, EnglishToggleText, MarkPrayed, ShareButton } from "@/components/client-bits";
import { Divider } from "@/components/ornament";

export const metadata: Metadata = { title: "রিমাইন্ডার" };

type Search = Promise<{ d?: string; ref?: string; p?: string; k?: string }>;

export default async function ReminderPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const deed = q.d ? DEED_BY_ID[q.d] : undefined;
  const passage = deed && q.ref ? findPassage(deed.id, q.ref) : undefined;
  if (!deed || !passage) notFound();
  const prayer = PRAYERS.includes(q.p as PrayerName) ? (q.p as PrayerName) : undefined;
  const kind = q.k === "followup" ? "followup" : "main";
  const title = reminderTitle({ deedId: deed.id, prayer, kind });
  const ref = parseRef(passage.ref);

  // another passage for the same deed, to keep reading
  const others = (getLibrary().deeds[deed.id] ?? []).filter((x) => x.ref !== passage.ref && x.tone === passage.tone);
  const another = others[Math.floor(Date.now() / 60_000) % Math.max(1, others.length)];

  return (
    <article className="rise mx-auto max-w-2xl px-4 pt-8 sm:px-6">
      <p className="eyebrow">{deed.title}</p>
      <h1 className="display mt-1 text-[1.9rem] leading-snug text-ink">{title}</h1>

      <div className="mt-8 space-y-6">
        <span className="rubric" data-tone={passage.tone}>
          {passage.tone === "warning" ? "সতর্কবাণী" : "ফজিলত"}
        </span>

        {ref.kind === "quran" ? (
          <AyahTexts
            surah={ref.surah}
            ayahs={getAyahs(ref.surah, ref.from, ref.to).map((a) => ({
              n: a.ayah,
              ar: a.ar,
              zakaria: a.bn_zakaria,
              taisirul: a.bn_taisirul,
              muhiuddin: a.bn_muhiuddin,
              en: a.en_sahih,
            }))}
          />
        ) : (
          <HadithReminder collection={ref.collection} number={ref.number} excerpt={passage.excerpt} />
        )}

        <footer className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule pt-4">
          <span className="display text-[1.1rem] text-ink">— {passage.citation}</span>
          {passage.grade && ref.kind === "hadith" && <GradeBadge cls={passage.grade.class} grades={passage.grade.by} collection={ref.collection} />}
          <span className="flex-1" />
          <CopyButton text={`${passage.excerpt ?? passage.bn}\n— ${passage.citation}`} />
          <ShareButton text={`“${passage.excerpt ?? passage.bn}”\n— ${passage.citation}`} path={refHref(passage.ref)} />
          <SourceLink href={refHref(passage.ref)} label="মূল উৎসে" />
        </footer>
        {passage.grade && ref.kind === "hadith" && <GradeDetails grades={passage.grade.by} collection={ref.collection} />}
      </div>

      {deed.id === "salah" && prayer && (
        <div className="mt-10">
          <MarkPrayed prayer={prayer} />
        </div>
      )}

      {another && (
        <div className="mt-12">
          <Divider className="mb-6" />
          <Link
            href={`/r?${new URLSearchParams({ d: deed.id, ref: another.ref, ...(prayer ? { p: prayer } : {}) })}`}
            className="leaf block p-5 transition hover:!border-rule-strong"
          >
            <span className="eyebrow">এই আমল নিয়ে আরও</span>
            <span className="bn-text mt-2 line-clamp-3 block text-ink-2">“{another.excerpt ?? another.bn}”</span>
            <span className="mt-2 block text-[0.85rem] text-ink-3">— {another.citation}</span>
          </Link>
        </div>
      )}
    </article>
  );
}

function HadithReminder({ collection, number, excerpt }: { collection: string; number: string; excerpt: string | null }) {
  const h = getHadith(collection, number);
  if (!h) return null;
  const sunnah = sunnahUrl(collection, number);
  return (
    <div className="space-y-6">
      {excerpt && <blockquote className="bn-quote text-[1.3rem] leading-[1.85]">“{excerpt}”</blockquote>}
      <details className="group sunk p-4" open={!excerpt}>
        <summary className="cursor-pointer list-none text-[0.9rem] font-semibold text-green-2">
          <span className="group-open:hidden">পূর্ণ হাদিস (আরবি ও বাংলা)</span>
          <span className="hidden group-open:inline">পূর্ণ হাদিস</span>
        </summary>
        <div className="mt-4 space-y-4">
          {h.ar && (
            <p className="ar-hadith" lang="ar">
              {h.ar}
            </p>
          )}
          {h.bn && <HadithBn text={h.bn} />}
          <EnglishToggleText text={h.en} />
          {sunnah && (
            <a href={sunnah} target="_blank" rel="noreferrer" className="link text-[0.85rem]">
              sunnah.com-এ মিলিয়ে দেখুন
            </a>
          )}
        </div>
      </details>
    </div>
  );
}
