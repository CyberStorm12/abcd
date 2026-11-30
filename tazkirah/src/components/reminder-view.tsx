import Link from "next/link";
import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
import type { LibraryPassage } from "@/content/library-types";
import { parseRef } from "@/lib/refs";
import { refHref, sunnahUrl } from "@/lib/citation";
import { reminderTitle, reminderUrl } from "@/lib/message";
import { GradeBadge, GradeDetails, HadithBn, SourceLink } from "./passage";
import { AyahTexts, CopyButton, EnglishToggleText, MarkPrayed, ShareButton } from "./client-bits";
import { Divider } from "./ornament";
import { TONE_LABEL } from "@/lib/tone";

/**
 * What a reminder opens: the verified passage in full. Rendered from the
 * reminder library only, so the web server and the offline app show the same.
 */
export function ReminderView({
  deedId,
  passage,
  prayer,
  kind,
  another,
}: {
  deedId: string;
  passage: LibraryPassage;
  prayer?: PrayerName;
  kind: "main" | "followup";
  another?: LibraryPassage | null;
}) {
  const deed = DEED_BY_ID[deedId];
  const title = reminderTitle({ deedId, prayer, kind });
  const ref = parseRef(passage.ref);
  const sunnah = ref.kind === "hadith" ? sunnahUrl(ref.collection, ref.number) : null;

  return (
    <article className="rise mx-auto max-w-2xl px-4 pt-8 sm:px-6">
      <p className="eyebrow">{deed?.title}</p>
      <h1 className="display mt-1 text-[1.9rem] leading-snug text-ink">{title}</h1>

      <div className="mt-8 space-y-6">
        <span className="rubric" data-tone={passage.tone}>
          {TONE_LABEL[passage.tone]}
        </span>

        {ref.kind === "quran" ? (
          <AyahTexts
            surah={ref.surah}
            ayahs={(passage.bnAyahs ?? []).map((a) => ({
              n: a.n,
              ar: a.ar,
              zakaria: a.bn,
              taisirul: a.bnTaisirul,
              muhiuddin: a.bnMuhiuddin,
              en: a.en,
            }))}
          />
        ) : (
          <div className="space-y-6">
            {passage.excerpt && <blockquote className="bn-quote text-[1.3rem] leading-[1.85]">“{passage.excerpt}”</blockquote>}
            <details className="group sunk p-4" open={!passage.excerpt}>
              <summary className="cursor-pointer list-none text-[0.9rem] font-semibold text-green-2">
                <span className="group-open:hidden">পূর্ণ হাদিস (আরবি ও বাংলা)</span>
                <span className="hidden group-open:inline">পূর্ণ হাদিস</span>
              </summary>
              <div className="mt-4 space-y-4">
                {passage.ar && (
                  <p className="ar-hadith" lang="ar">
                    {passage.ar}
                  </p>
                )}
                {passage.bn && <HadithBn text={passage.bn} />}
                <EnglishToggleText text={passage.en} />
                {sunnah && (
                  <a href={sunnah} target="_blank" rel="noreferrer" className="link text-[0.85rem]">
                    sunnah.com-এ মিলিয়ে দেখুন
                  </a>
                )}
              </div>
            </details>
          </div>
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

      {deedId === "salah" && prayer && (
        <div className="mt-10">
          <MarkPrayed prayer={prayer} />
        </div>
      )}

      {another && (
        <div className="mt-12">
          <Divider className="mb-6" />
          <Link href={reminderUrl({ deedId, prayer, kind: "main" }, another.ref)} className="leaf block p-5 transition hover:!border-rule-strong">
            <span className="eyebrow">এই আমল নিয়ে আরও</span>
            <span className="bn-text mt-2 line-clamp-3 block text-ink-2">“{another.excerpt ?? another.bn}”</span>
            <span className="mt-2 block text-[0.85rem] text-ink-3">— {another.citation}</span>
          </Link>
        </div>
      )}
    </article>
  );
}

/** Another passage of the same deed and tone, to keep reading. */
export function pickAnother(list: LibraryPassage[], current: LibraryPassage, seed: number): LibraryPassage | null {
  const others = list.filter((x) => x.ref !== current.ref && x.tone === current.tone);
  return others.length ? others[seed % others.length] : null;
}
