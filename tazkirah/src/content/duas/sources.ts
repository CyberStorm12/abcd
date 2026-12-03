/**
 * The shape of the dua lists (occasions.ts, adhkar.ts, quran.ts). Every text a card shows is cut verbatim
 * from a verified corpus record: scripts/data/duas.ts checks each piece against the record, with the grade
 * rule of the reminders, and writes src/content/generated/duas.json. Nothing here is typed out by hand
 * except the app's own labels and the reasons in `why`, which are never shown as religious text.
 */
import type { DuaTime } from "@/content/duas-types";

/** One verbatim piece, or several in the record's order (shown one under another, never joined). */
export type Pieces = string | string[];

/**
 * An occasion a dua is listed under. scripts/data/duas.ts checks that the record's Arabic (`whenAr` and the
 * dua's own words) names it.
 */
export type DuaOccasion =
  | "after-salah"
  | "sleep"
  | "wake"
  | "home-leave"
  | "masjid-enter"
  | "masjid-leave"
  | "eating"
  | "iftar"
  | "toilet-enter"
  | "toilet-leave"
  | "travel"
  | "travel-return"
  | "travel-stop"
  | "distress"
  | "wudu"
  | "adhan"
  | "istighfar"
  | "anger"
  | "rain";

/** A dua (or a dhikr) from a hadith. */
export type HadithDuaSource = {
  /** Unique across all lists; the card's anchor. */
  id: string;
  ref: string;
  /** The app's short label of when (occasion lists). */
  label?: string;
  on?: DuaOccasion;
  /** The times the hadith names (the adhkar page): its own words in `whenAr` and `whenBn` must name each. */
  times?: DuaTime[];
  /** The record's Arabic that says when (and how many times). */
  whenAr?: Pieces;
  /** The record's Bengali that says the same (needed for `times`, `count` and `target`). */
  whenBn?: Pieces;
  /** How many times, shown as "N বার": only where the hadith says it, in both `whenAr` and `whenBn`. */
  count?: number;
  /** The counter's goal (a long buzz) where the hadith gives a total but no "times" for the words shown. */
  target?: number;
  /**
   * Dhikrs one after another, each counted as the hadith gives it (34, 33, 33): the counter buzzes at the end
   * of each, the last long, instead of at each 33. Each number must be in the record's words, Arabic and Bengali;
   * a last single one may instead complete a hundred in them (Muslim 597: 33, 33, 33, 1 — «تَمَامَ الْمِائَةِ»).
   */
  steps?: number[];
  /** The words to say (Arabic) and their meaning (the Bengali as reminders show it). */
  ar: Pieces;
  bn: Pieces;
  /** The hadith's own words on how to do it (Bengali), shown above the dua. */
  note?: string;
  /** The Arabic shown is the hadith's instruction, not words to say (e.g. the counts of a tasbih). */
  instruction?: true;
};

/** A hadith that says when to read a Quran passage, in its own words. */
export type ClaimSource = {
  ref: string;
  times: DuaTime[];
  whenAr: Pieces;
  whenBn: Pieces;
  count?: number;
  /** The hadith's own words on how (Bengali), shown under the citation. */
  note?: string;
};

/** Quran passages read together, with the hadiths that place them (adhkar page). */
export type QuranDuaSource = {
  id: string;
  /** The app's heading for several passages read as one ("সূরা ইখলাস, ফালাক ও নাস"). */
  title?: string;
  /** "112" (a whole surah), "2:255", "2:285-286". */
  quran: string[];
  claims: ClaimSource[];
};

export type GroupSource<T> = { id: string; title: string; items: T[] };

/** A Quranic supplication: whole ayahs, and why they were chosen (not shown). */
export type QuranListSource = { ref: string; why: string };
