/**
 * The dua and adhkar data as the pages read it: src/content/generated/duas.json, written by
 * scripts/data/duas.ts from src/content/duas/*.ts (every text verbatim from the corpus, checked there).
 */
import type { Grade, GradeClass } from "@/lib/grades";

/** When a hadith says to say it, in its own words. */
export type DuaTime = "morning" | "evening" | "bedtime" | "night";

export type DuaGrade = { class: GradeClass; by: Grade[] };

/** A dua or dhikr from a hadith, as a card shows it. */
export type DuaHadith = {
  kind: "hadith";
  id: string;
  ref: string;
  /** "সহীহ মুসলিম ৫৯১". */
  citation: string;
  grade: DuaGrade;
  /** The app's label of when (an occasion, or the times the hadith names). */
  label: string | null;
  /** How many times, where the hadith says it. */
  count: number | null;
  /** The counter's goal where the hadith gives a total but no "times" for these words. */
  target: number | null;
  /** Dhikrs one after another, each counted as the hadith gives it (34, 33, 33): the counter buzzes at the end of each. */
  steps: number[] | null;
  /** The words to say (or, for `instruction`, the hadith's instruction): verbatim pieces of the record's Arabic. */
  ar: string[];
  /** Their meaning: verbatim pieces of the record's Bengali, as reminders show it. */
  bn: string[];
  /** The hadith's own words on how to do it (verbatim Bengali). */
  note: string | null;
  instruction: boolean;
  times: DuaTime[];
};

export type DuaAyah = { n: number; ar: string; zakaria: string; taisirul: string; muhiuddin: string };

export type DuaPassage = {
  /** "q:2:285-286". */
  ref: string;
  surah: number;
  from: number;
  to: number;
  /** "সূরা আল-বাকারা ২:২৮৫–২৮৬". */
  citation: string;
  ayahs: DuaAyah[];
};

/** A hadith that places a Quran passage (morning, evening, bedtime…). */
export type DuaSource = {
  ref: string;
  citation: string;
  grade: DuaGrade;
  times: DuaTime[];
  /** "সকালে ও সন্ধ্যায় · ৩ বার". */
  label: string;
  count: number | null;
  note: string | null;
};

/** Quran passages read as one card: a Quranic supplication, or a passage of the morning and evening amal. */
export type DuaQuran = {
  kind: "quran";
  id: string;
  title: string | null;
  passages: DuaPassage[];
  sources: DuaSource[];
  /** The counter's goal: the count its sources give, when they all give the same. */
  count: number | null;
};

export type DuaSection<T> = { id: string; title: string; items: T[] };

export type Duas = {
  generatedAt: string;
  /** দোয়া ও যিকির, by occasion. */
  occasions: DuaSection<DuaHadith>[];
  /** সকাল-সন্ধ্যার আমল, in its sections' order. */
  adhkar: DuaSection<DuaHadith | DuaQuran>[];
  /** কুরআনের দোয়া. */
  quran: DuaQuran[];
};
