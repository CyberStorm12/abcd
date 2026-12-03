import Link from "next/link";
import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
import type { LibraryPassage } from "@/content/library-types";
import { parseRef } from "@/lib/refs";
import { refHref, sunnahUrl } from "@/lib/citation";
import { passageBn, reminderTitle, reminderUrl, type ReminderOf } from "@/lib/message";
import { doneKey, pickPassage } from "@/lib/schedule";
import type { Translation } from "@/lib/settings";
import { GradeBadge, GradeDetails, HadithBn, SourceLink } from "./passage";
import { AyahTexts, DoneToday, EnglishToggleText, FastSehri, MarkPrayed, PassageShare } from "./client-bits";
import { PassageListen } from "./listen";
import { Divider } from "./ornament";
import { TONE_LABEL } from "@/lib/tone";
import { AdhkarButton } from "./dua-links";

/** A reminder link's `day` as the pages accept it (MarkPrayed checks that it is a real day, not one to come). */
export const DAY_PARAM = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A passage's verified excerpt, with "…" where its text goes on before or after it (the words stay
 * verbatim); the whole text when it has none.
 */
export function excerptQuote(p: LibraryPassage): string {
  const ex = p.excerpt;
  if (!ex) return p.bn;
  const at = p.bn.indexOf(ex);
  if (at < 0) return ex;
  const words = (s: string) => /[\p{L}\p{N}]/u.test(s); // not just a closing quote or a danda
  return `${words(p.bn.slice(0, at)) ? "… " : ""}${ex}${words(p.bn.slice(at + ex.length)) ? " …" : ""}`;
}

/** What কপি, শেয়ার and শুনুন take: an ayah's whole text in each translation, as the page shows it; a hadith's quoted excerpt. */
function shareTexts(p: LibraryPassage): Record<Translation, string> {
  if (p.kind === "quran") return { zakaria: passageBn(p, "zakaria"), taisirul: passageBn(p, "taisirul"), muhiuddin: passageBn(p, "muhiuddin") };
  const q = excerptQuote(p);
  return { zakaria: q, taisirul: q, muhiuddin: q };
}

/**
 * What a reminder opens: the verified passage in full. Rendered from the
 * reminder library only, so the web server and the offline app show the same.
 * `day`: the day the reminder belongs to (its link's `day`), which "prayed" marks (and "আজ করেছি" for
 * last night's reminder opened before Fajr);
 * `test`: a sample reminder (its link's `test=1`), which marks nothing; `occasion`: what its
 * link says it was for (`o`, `n`: which fast, which Ramadan night), for its title; `mark`: the
 * link came from the phone's own "আদায় করেছি" (`mark=1`), so the prayer is marked as it opens.
 * A deed done at one sitting has "আজ করেছি" (schedule.ts DONE_DEEDS).
 */
export function ReminderView({
  deedId,
  passage,
  prayer,
  kind,
  day,
  test = false,
  another,
  occasion = {},
  mark = false,
}: {
  deedId: string;
  passage: LibraryPassage;
  prayer?: PrayerName;
  kind: "main" | "followup";
  day?: string;
  test?: boolean;
  another?: LibraryPassage | null;
  occasion?: Pick<ReminderOf, "occasion" | "hijri">;
  mark?: boolean;
}) {
  const deed = DEED_BY_ID[deedId];
  // a sample (test=1) can't claim a time of night or a Friday it doesn't know (notify-plan testTitle)
  const title =
    test && SAMPLE_PLAIN.has(deedId) ? (deed?.title ?? reminderTitle({ deedId, prayer, kind })) : reminderTitle({ deedId, prayer, kind, day, ...occasion });
  const ref = parseRef(passage.ref);
  const sunnah = ref.kind === "hadith" ? sunnahUrl(ref.collection, ref.number) : null;

  return (
    <article className="rise mx-auto max-w-2xl gutter pt-8 sm:px-6">
      {/* most deeds' heading is the deed's own name: say it once */}
      {deed && deed.title !== title && <p className="eyebrow">{deed.title}</p>}
      <h1 className="display mt-1 text-[1.9rem] leading-snug text-ink">{title}</h1>
      {deedId === "fasting-sunnah" && occasion.occasion && !test && <FastSehri occasion={occasion.occasion} />}

      <div className="mt-8 space-y-6">
        <span className="rubric" data-tone={passage.tone}>
          {TONE_LABEL[passage.tone]}
        </span>

        {/* "ফোনের কণ্ঠে শুনুন" before the text, on the first screen: the chosen translation of an ayah, a hadith's excerpt */}
        <PassageListen texts={shareTexts(passage)} citation={passage.citation} />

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
            {passage.excerpt && <blockquote className="bn-quote text-[calc(1.3rem*var(--bn-scale,1))] leading-[1.85]">“{excerptQuote(passage)}”</blockquote>}
            <details className="group sunk p-4" open={!passage.excerpt}>
              <summary className="flex min-h-12 cursor-pointer list-none items-center text-[0.95rem] font-semibold text-green-2">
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
                  <a href={sunnah} target="_blank" rel="noreferrer" className="link inline-flex min-h-12 items-center text-[0.95rem]">
                    sunnah.com-এ মিলিয়ে দেখুন
                  </a>
                )}
              </div>
            </details>
          </div>
        )}

        <footer className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule pt-4">
          <span className="display cite text-[1.1rem] text-ink">— {passage.citation}</span>
          {passage.grade && ref.kind === "hadith" && <GradeBadge cls={passage.grade.class} grades={passage.grade.by} collection={ref.collection} />}
          <span className="flex-1" />
          <PassageShare
            texts={shareTexts(passage)}
            citation={passage.citation}
            ar={passage.kind === "quran" ? passage.ar : null}
            grade={ref.kind === "hadith" ? (passage.grade?.class ?? null) : null}
            quran={passage.kind === "quran"}
          />
          <SourceLink href={refHref(passage.ref)} label="মূল উৎসে" />
        </footer>
        {passage.grade && ref.kind === "hadith" && <GradeDetails grades={passage.grade.by} collection={ref.collection} />}
      </div>

      {/* the morning and evening dhikr's reminder: its page of the morning and evening amal (duas.tsx) */}
      {deedId === "adhkar" && (
        <div className="mt-10">
          <AdhkarButton />
        </div>
      )}

      {deedId === "salah" && prayer && !test && (
        <div className="mt-10">
          <MarkPrayed prayer={prayer} day={day} mark={mark} />
        </div>
      )}

      {doneKey({ deedId, prayer }) !== null && !test && (
        <div className="mt-10">
          <DoneToday deedId={deedId} prayer={prayer} day={day} />
        </div>
      )}

      {another && (
        <div className="mt-12">
          <Divider className="mb-6" />
          <Link
            href={`${reminderUrl({ deedId, prayer, kind: "main", day, ...occasion }, another.ref)}${test ? "&test=1" : ""}`}
            className="leaf block p-5 transition hover:!border-rule-strong"
          >
            <span className="eyebrow">এই আমল নিয়ে আরও</span>
            <span className="bn-text mt-2 line-clamp-3 block text-ink-2">“{excerptQuote(another)}”</span>
            <span className="mt-2 block text-[0.95rem] text-ink-3">— {another.citation}</span>
          </Link>
        </div>
      )}
    </article>
  );
}

/** Deeds whose title names a time ("সাহরির সময়", "রাতের শেষ তৃতীয়াংশ", "আজ জুমার দিন"): a sample's page shows the deed's own. */
const SAMPLE_PLAIN = new Set(["ramadan", "tahajjud", "jumuah"]);

/** Hadith refs renumbered since an older version's links: bukhari:2356 is now a merged number of 2357. */
const RENAMED: Record<string, string> = { "bukhari:2356": "bukhari:2357" };

/**
 * The passage a reminder's link names. A link made before the library changed can name a passage
 * since renumbered, widened (q:70:22-23 is now q:70:19-23) or taken out: then the one that now holds
 * those words, else one of the deed's own for that prayer, rather than nothing. The link can't tell
 * the reader's tone, so that one is never a warning while the deed has anything else.
 */
export function passageFor(list: LibraryPassage[], ref: string | null | undefined, prayer?: PrayerName): LibraryPassage | undefined {
  if (!ref || !list.length) return undefined;
  const exact = list.find((p) => p.ref === ref);
  if (exact) return exact;
  const moved = Object.prototype.hasOwnProperty.call(RENAMED, ref) ? list.find((p) => p.ref === RENAMED[ref]) : undefined;
  if (moved) return moved;
  const quran = (key: string) => {
    try {
      const r = parseRef(key);
      return r.kind === "quran" ? r : null;
    } catch {
      return null; // not a reference
    }
  };
  const old = quran(ref);
  const wider = old && list.find((p) => {
    const r = quran(p.ref);
    return r !== null && r.surah === old.surah && r.from <= old.from && r.to >= old.to;
  });
  return wider || pickPassage(list, "virtue", prayer, 0);
}

/**
 * Another passage of the same deed and tone, to keep reading. A narration about one prayer only
 * comes on that prayer's page, as in the reminders themselves (no evening dhikr under the morning's);
 * one about an occasion only on that occasion's (`occasion`: its page's), and then of any tone.
 */
export function pickAnother(
  list: LibraryPassage[],
  current: LibraryPassage,
  seed: number,
  prayer?: PrayerName,
  occasion?: ReminderOf["occasion"],
): LibraryPassage | null {
  const own = occasion ? list.filter((x) => x.occasions?.includes(occasion)) : [];
  const pool = own.length ? own : list.filter((x) => x.tone === current.tone && !x.occasions?.length);
  const others = pool.filter((x) => x.ref !== current.ref && (!x.prayers?.length || (prayer !== undefined && x.prayers.includes(prayer))));
  return others.length ? others[seed % others.length] : null;
}
