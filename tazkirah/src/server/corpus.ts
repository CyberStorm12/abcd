import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import path from "node:path";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { parseRef } from "@/lib/refs";
import type { Grade, GradeClass } from "@/lib/grades";

const CORPUS_PATH = process.env.CORPUS_DB ?? path.join(process.cwd(), "data", "corpus.db");

let handle: Database.Database | null = null;
export function corpus(): Database.Database {
  if (!handle) {
    handle = new Database(CORPUS_PATH, { readonly: true, fileMustExist: true });
    handle.pragma("query_only = ON");
  }
  return handle;
}

// ───────────────────────────── types ─────────────────────────────
export type Surah = {
  id: number;
  name_bn: string;
  name_ar: string;
  name_en: string;
  meaning_en: string | null;
  revelation: "makkah" | "madinah";
  ayah_count: number;
  bismillah: number;
};

export type Ayah = {
  id: number;
  surah: number;
  ayah: number;
  juz: number;
  ar: string;
  bn_zakaria: string;
  bn_taisirul: string;
  bn_muhiuddin: string;
  en_sahih: string;
};

export type Hadith = {
  id: number;
  collection: string;
  ref: string;
  chapter: number | null;
  in_chapter: number | null;
  ar: string | null;
  bn: string | null;
  en: string | null;
  grades: Grade[];
  grade_class: GradeClass;
};

export type Collection = {
  slug: string;
  name_bn: string;
  name_en: string;
  name_ar: string;
  total: number;
  has_bn: number;
  graded: number;
  grp: "sihah" | "other" | "forty";
};

export type Chapter = {
  collection: string;
  num: number;
  name_bn: string | null;
  name_en: string | null;
  name_ar: string | null;
  count: number;
  first_id: number;
};

let chapterNamesBn: Record<string, Record<string, string>> | null = null;
/** Bengali chapter titles (navigation labels), src/content/chapter-names-bn.json */
function bnChapterName(collection: string, num: number): string | null {
  if (!chapterNamesBn) {
    try {
      chapterNamesBn = JSON.parse(readFileSync(path.join(process.cwd(), "src", "content", "chapter-names-bn.json"), "utf8"));
    } catch {
      chapterNamesBn = {};
    }
  }
  return chapterNamesBn?.[collection]?.[String(num)] ?? null;
}
const withBn = (c: Omit<Chapter, "name_bn">): Chapter => ({ ...c, name_bn: bnChapterName(c.collection, c.num) });

type HadithRow = Omit<Hadith, "grades"> & { grades: string | null };
const toHadith = (r: HadithRow): Hadith => ({ ...r, grades: r.grades ? JSON.parse(r.grades) : [] });
const HADITH_COLS = "id, collection, ref, chapter, in_chapter, ar, bn, en, grades, grade_class";
const AYAH_COLS = "id, surah, ayah, juz, ar, bn_zakaria, bn_taisirul, bn_muhiuddin, en_sahih";

// ───────────────────────────── Quran ─────────────────────────────
export function listSurahs(): Surah[] {
  return corpus().prepare(`SELECT * FROM surah ORDER BY id`).all() as Surah[];
}

export function getSurah(id: number): Surah | undefined {
  return corpus().prepare(`SELECT * FROM surah WHERE id = ?`).get(id) as Surah | undefined;
}

export function getAyahs(surah: number, from = 1, to = 999): Ayah[] {
  return corpus()
    .prepare(`SELECT ${AYAH_COLS} FROM ayah WHERE surah = ? AND ayah BETWEEN ? AND ? ORDER BY ayah`)
    .all(surah, from, to) as Ayah[];
}

export function getAyahById(id: number): Ayah | undefined {
  return corpus().prepare(`SELECT ${AYAH_COLS} FROM ayah WHERE id = ?`).get(id) as Ayah | undefined;
}

export function listJuz(): { id: number; start_surah: number; start_ayah: number }[] {
  return corpus().prepare(`SELECT id, start_surah, start_ayah FROM juz ORDER BY id`).all() as never;
}

// ───────────────────────────── Hadith ─────────────────────────────
export function listCollections(): Collection[] {
  return corpus().prepare(`SELECT * FROM collection ORDER BY ord`).all() as Collection[];
}

export function getCollection(slug: string): Collection | undefined {
  return corpus().prepare(`SELECT * FROM collection WHERE slug = ?`).get(slug) as Collection | undefined;
}

export function listChapters(collection: string): Chapter[] {
  return (
    corpus()
      .prepare(`SELECT collection, num, name_en, name_ar, count, first_id FROM chapter WHERE collection = ? ORDER BY num`)
      .all(collection) as Omit<Chapter, "name_bn">[]
  ).map(withBn);
}

export function getChapter(collection: string, num: number): Chapter | undefined {
  const row = corpus()
    .prepare(`SELECT collection, num, name_en, name_ar, count, first_id FROM chapter WHERE collection = ? AND num = ?`)
    .get(collection, num) as Omit<Chapter, "name_bn"> | undefined;
  return row && withBn(row);
}

export function chapterHadiths(collection: string, num: number, offset = 0, limit = 30): Hadith[] {
  return (
    corpus()
      .prepare(`SELECT ${HADITH_COLS} FROM hadith WHERE collection = ? AND chapter = ? ORDER BY seq LIMIT ? OFFSET ?`)
      .all(collection, num, limit, offset) as HadithRow[]
  ).map(toHadith);
}

export function getHadith(collection: string, ref: string): Hadith | undefined {
  const row = corpus()
    .prepare(`SELECT ${HADITH_COLS} FROM hadith WHERE collection = ? AND ref = ?`)
    .get(collection, ref) as HadithRow | undefined;
  return row && toHadith(row);
}

export function getHadithById(id: number): Hadith | undefined {
  const row = corpus().prepare(`SELECT ${HADITH_COLS} FROM hadith WHERE id = ?`).get(id) as HadithRow | undefined;
  return row && toHadith(row);
}

/** Neighbouring narrations for prev/next navigation. */
export function hadithNeighbours(h: Hadith): { prev?: string; next?: string } {
  const db = corpus();
  const prev = db
    .prepare(`SELECT ref FROM hadith WHERE collection = ? AND id < ? ORDER BY id DESC LIMIT 1`)
    .get(h.collection, h.id) as { ref: string } | undefined;
  const next = db
    .prepare(`SELECT ref FROM hadith WHERE collection = ? AND id > ? ORDER BY id LIMIT 1`)
    .get(h.collection, h.id) as { ref: string } | undefined;
  return { prev: prev?.ref, next: next?.ref };
}

// ───────────────────────────── Quran ↔ hadith ─────────────────────────────
export type LinkedHadith = Hadith & { coverage: number };
export function hadithsQuotingAyah(ayahId: number, limit = 40): LinkedHadith[] {
  return (
    corpus()
      .prepare(
        `SELECT ${HADITH_COLS.split(", ").map((c) => "h." + c).join(", ")}, l.coverage
         FROM ayah_hadith l JOIN hadith h ON h.id = l.hadith_id
         WHERE l.ayah_id = ? ORDER BY l.score DESC LIMIT ?`,
      )
      .all(ayahId, limit) as (HadithRow & { coverage: number })[]
  ).map((r) => ({ ...toHadith(r), coverage: r.coverage }));
}

export function ayahsQuotedInHadith(hadithId: number): (Ayah & { coverage: number })[] {
  return corpus()
    .prepare(
      `SELECT ${AYAH_COLS.split(", ").map((c) => "a." + c).join(", ")}, l.coverage
       FROM ayah_hadith l JOIN ayah a ON a.id = l.ayah_id
       WHERE l.hadith_id = ? ORDER BY a.id`,
    )
    .all(hadithId) as (Ayah & { coverage: number })[];
}

export function linkCountsForSurah(surah: number): Record<number, number> {
  const rows = corpus()
    .prepare(
      `SELECT a.ayah, COUNT(*) n FROM ayah_hadith l JOIN ayah a ON a.id = l.ayah_id
       WHERE a.surah = ? GROUP BY a.ayah`,
    )
    .all(surah) as { ayah: number; n: number }[];
  return Object.fromEntries(rows.map((r) => [r.ayah, r.n]));
}

// ───────────────────────────── reference resolution ─────────────────────────────
export type ResolvedRef =
  | { kind: "quran"; key: string; surah: Surah; ayahs: Ayah[] }
  | { kind: "hadith"; key: string; hadith: Hadith; collectionName: string };

export function resolveRef(key: string): ResolvedRef | null {
  const ref = parseRef(key);
  if (ref.kind === "quran") {
    const surah = getSurah(ref.surah);
    const ayahs = surah ? getAyahs(ref.surah, ref.from, ref.to) : [];
    if (!surah || ayahs.length !== ref.to - ref.from + 1) return null;
    return { kind: "quran", key, surah, ayahs };
  }
  const hadith = getHadith(ref.collection, ref.number);
  if (!hadith) return null;
  return { kind: "hadith", key, hadith, collectionName: COLLECTION_BY_SLUG[ref.collection]?.bn ?? ref.collection };
}
