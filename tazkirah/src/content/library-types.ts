import type { Grade, GradeClass } from "@/lib/grades";
import type { Occasion, PassageTone, PrayerName } from "./deeds";

export type LibraryPassage = {
  ref: string;
  kind: "quran" | "hadith";
  tone: PassageTone;
  prayers?: PrayerName[];
  /** Only at these occasions' reminders (deeds.ts Passage.occasions). */
  occasions?: Occasion[];
  /** Bengali citation label, e.g. "সহীহ মুসলিম ৮২ক". */
  citation: string;
  ar: string;
  /** Full Bengali text (Quran: Abu Bakr Zakaria translation). */
  bn: string;
  bnAyahs?: { n: number; ar: string; bn: string; bnTaisirul: string; bnMuhiuddin: string; en: string }[];
  en: string;
  /** Verified verbatim substring of `bn`, used where space is short. */
  excerpt: string | null;
  grade: { class: GradeClass; by: Grade[] } | null;
};

export type Library = {
  generatedAt: string;
  deeds: Record<string, LibraryPassage[]>;
};
