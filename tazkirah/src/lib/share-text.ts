/**
 * A passage to share, and its text (search ৯): what lib/share.ts sends and share-image.ts draws, and what a
 * hadith's copy button copies. Pure, so a server-rendered page can use it too.
 */
import { GRADE_CLASS_BN, gradeBn, graderBn, severeGrades, type Grade, type GradeClass } from "./grades";

export type SharePassage = {
  /** The Arabic as the page shows it; none where the page shows none. */
  ar?: string | null;
  /** The Bengali as the page shows it (in the reader's translation); English where there is no Bengali. */
  text?: string | null;
  /** "সহীহ বুখারী ৭৩৯", "সূরা আল-বাকারা ২:২৫৫". */
  citation: string;
  /** A hadith's grade, as its badge shows it; none for the Quran. */
  grade?: GradeClass | null;
  /**
   * A hadith's gradings, as its page lists them (GradeDetails): one that rules it out (very weak,
   * fabricated, munkar, batil) goes out with it in the grader's words, and there is no picture of it.
   */
  grades?: Grade[] | null;
  /** The Quran's Bengali translation shown, by its name ("তাইসীরুল কুরআন"). */
  translation?: string | null;
  /** The Quran's Arabic (its own typeface in a picture), not a hadith's. */
  quran?: boolean;
};

/**
 * The citation's line: "— সহীহ বুখারী ৭৩৯ (সহীহ)", "— সূরা আল-বাকারা ২:২৫৫ (অনুবাদ: তাইসীরুল কুরআন)", a ruled-out
 * narration with its graders' words: "— সুনান ইবনে মাজাহ ১ (যঈফ; আলবানী: মাওযূ)".
 */
export function shareCitation(p: Pick<SharePassage, "citation" | "grade" | "grades" | "translation">): string {
  const severe = severeGrades(p.grades ?? []).map((g) => `${graderBn(g.name)}: ${gradeBn(g.grade)}`);
  const grade = [p.grade ? GRADE_CLASS_BN[p.grade] : "", ...severe].filter(Boolean).join("; ");
  const notes = [grade, p.translation ? `অনুবাদ: ${p.translation}` : ""].filter(Boolean);
  return `— ${p.citation}${notes.length ? ` (${notes.join("; ")})` : ""}`;
}

/** Whether a picture of the passage may be made: never of a narration a grader rules out (severeGrades). */
export function pictureAllowed(p: Pick<SharePassage, "grades">): boolean {
  return severeGrades(p.grades ?? []).length === 0;
}

/** The passage as text: Arabic, Bengali, the citation with the grade, each apart. */
export function shareText(p: SharePassage): string {
  return [p.ar?.trim(), p.text?.trim(), shareCitation(p)].filter(Boolean).join("\n\n");
}
