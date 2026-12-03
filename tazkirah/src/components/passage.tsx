import type { PassageTone } from "@/content/deeds";
import { TONE_LABEL } from "@/lib/tone";
import Link from "next/link";
import { GRADE_CLASS_BN, gradeBn, gradeDisagreement, graderBn, realGrades, type Grade, type GradeClass } from "@/lib/grades";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { IconArrowUpRight } from "./icons";
import { ListenButton } from "./listen";

export function GradeBadge({ cls, grades, collection }: { cls: GradeClass; grades: Grade[]; collection: string }) {
  const meta = COLLECTION_BY_SLUG[collection];
  const real = realGrades(grades);
  const tone =
    cls === "sahih" || cls === "hasan"
      ? "bg-green-wash text-green"
      : cls === "daif"
        ? "bg-madder-wash text-madder"
        : "bg-paper-sunk text-ink-3";
  const title = meta?.sahihByDefault
    ? `${meta.bn}: সকল হাদিস সহীহ হিসেবে গৃহীত`
    : real.length
      ? real.map((g) => `${graderBn(g.name)}: ${gradeBn(g.grade)}`).join(" · ")
      : grades.length || meta?.graded
        ? "এই হাদিসের মান আমাদের উৎসে উল্লেখ নেই"
        : "এই গ্রন্থের জন্য মান-নির্ণয় তথ্য আমাদের উৎসে নেই";
  return (
    <span title={title} className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[0.95rem] font-semibold ${tone}`}>
      {GRADE_CLASS_BN[cls]}
    </span>
  );
}

export function GradeDetails({ grades, collection }: { grades: Grade[]; collection: string }) {
  const meta = COLLECTION_BY_SLUG[collection];
  if (meta?.sahihByDefault) {
    return <p className="text-[0.95rem] text-ink-3">{meta.bn}-এর সকল হাদিস সহীহ হিসেবে উম্মাহর নিকট গৃহীত।</p>;
  }
  const real = realGrades(grades);
  if (!real.length) {
    return (
      <p className="text-[0.95rem] text-ink-3">
        {grades.length || meta?.graded ? "এই হাদিসের মান মুহাদ্দিসগণ আমাদের উৎসে উল্লেখ করেননি।" : "এই গ্রন্থের জন্য মুহাদ্দিসদের মান-নির্ণয় আমাদের উৎসে অন্তর্ভুক্ত নেই।"}
      </p>
    );
  }
  const split = gradeDisagreement(real);
  return (
    <div className="space-y-1">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[0.95rem]">
        {real.map((g) => (
          <div key={g.name} className="contents">
            <dt className="text-ink-3">{graderBn(g.name)}</dt>
            <dd className="font-medium text-ink-2">{gradeBn(g.grade)}</dd>
          </div>
        ))}
      </dl>
      {split && <p className="text-[0.95rem] text-ink-3">{split}</p>}
    </div>
  );
}

/**
 * The narrator chain at the start of a Bengali hadith text, which the editions shorten with
 * "..." / "....." (e.g. "কুতায়বা (রহঃ) ..."), or null. Not when the text before the dots already
 * has a sentence end, a quotation or a verb of narrating: then the dots elide a later chain and
 * the statement itself comes first (bukhari 865).
 */
export function chainPrefix(text: string): string | null {
  const m = /^(.{0,220}?\.{3,}\s*)/.exec(text);
  if (!m || /[।?!“]|‘‘|বর্ণিত|বলেছেন|ইরশাদ|শুনেছি|বললেন/.test(m[1])) return null;
  return m[1];
}

/** Splits the Bengali hadith text so the chain of narrators reads quieter than the statement. */
export function HadithBn({ text, className = "" }: { text: string; className?: string }) {
  const chain = chainPrefix(text);
  if (chain) {
    return (
      <p className={`bn-text ${className}`}>
        <span className="text-ink-3">{chain}</span>
        {text.slice(chain.length)}
      </p>
    );
  }
  return <p className={`bn-text ${className}`}>{text}</p>;
}

export function SourceLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="inline-flex min-h-12 items-center gap-1 text-[0.95rem] font-medium text-green-2 hover:underline">
      {label}
      <IconArrowUpRight size={15} />
    </Link>
  );
}

/** Large verbatim pull-quote with its citation, and "ফোনের কণ্ঠে শুনুন" for its Bengali (listen.tsx). */
export function Quote({
  text,
  citation,
  href,
  arabic,
  arabicKind,
  tone,
  extra,
}: {
  text: string;
  citation: string;
  href?: string;
  arabic?: string;
  arabicKind?: "quran" | "hadith";
  tone?: PassageTone;
  extra?: React.ReactNode;
}) {
  return (
    <figure className="space-y-4">
      {tone && (
        <span className="rubric" data-tone={tone}>
          {TONE_LABEL[tone]}
        </span>
      )}
      {arabic && (
        <p className={arabicKind === "quran" ? "ar-quran" : "ar-hadith line-clamp-4"} lang="ar">
          {arabic}
        </p>
      )}
      <blockquote className="bn-quote">“{text}”</blockquote>
      <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="display text-[1.02rem] text-ink-2">— {citation}</span>
        {extra}
        {href && <SourceLink href={href} label="মূল উৎসে দেখুন" />}
      </figcaption>
      <ListenButton text={text} citation={citation} />
    </figure>
  );
}
