import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import path from "node:path";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { parseRef } from "@/lib/refs";
import type { Grade, GradeClass } from "@/lib/grades";
import { BOOK_COLLECTIONS, type BookCollection, type BookEdition, type BookHit, type BookNum, type BookQuery } from "@/lib/book-numbers";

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
  /** The number that was asked for, when the source merged it into this record (bukhari 299 → 301). */
  alias?: string;
  /** Every number this record holds, in order, when the source merged several (["299", "300", "301"]). */
  merged?: string[];
};

export type Collection = {
  slug: string;
  name_bn: string;
  name_en: string;
  name_ar: string;
  total: number;
  has_bn: number;
  has_en: number;
  graded: number;
  grp: "sihah" | "other" | "forty";
};

/** Narrations per page on the web chapter pages (book/[num]). */
export const CHAPTER_PAGE_SIZE = 25;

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
  return withMerged(
    collection,
    (
      corpus()
        .prepare(`SELECT ${HADITH_COLS} FROM hadith WHERE collection = ? AND chapter = ? ORDER BY seq, id LIMIT ? OFFSET ?`)
        .all(collection, num, limit, offset) as HadithRow[]
    ).map(toHadith),
  );
}

let aliasTable: boolean | null = null;
/** hadith_alias exists in databases built since merged numbers were recorded. */
function hasAliases(): boolean {
  aliasTable ??= Boolean(corpus().prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'hadith_alias'`).get());
  return aliasTable;
}

/** Fills `merged` for records the source holds under several numbers (one collection). */
function withMerged(collection: string, list: Hadith[]): Hadith[] {
  if (!list.length || !hasAliases()) return list;
  const rows = corpus()
    .prepare(
      `SELECT a.canonical, a.ref, a.seq, h.seq AS canonical_seq FROM hadith_alias a
       JOIN hadith h ON h.collection = a.collection AND h.ref = a.canonical
       WHERE a.collection = ? AND a.canonical IN (${list.map(() => "?").join(",")})`,
    )
    .all(collection, ...list.map((h) => h.ref)) as { canonical: string; ref: string; seq: number; canonical_seq: number }[];
  if (!rows.length) return list;
  const byCanonical = new Map<string, { ref: string; seq: number }[]>();
  for (const r of rows) {
    const refs = byCanonical.get(r.canonical) ?? [{ ref: r.canonical, seq: r.canonical_seq }];
    refs.push({ ref: r.ref, seq: r.seq });
    byCanonical.set(r.canonical, refs);
  }
  return list.map((h) => {
    const refs = byCanonical.get(h.ref);
    return refs ? { ...h, merged: refs.sort((a, b) => a.seq - b.seq).map((r) => r.ref) } : h;
  });
}

/**
 * A narration by its cited number. A number the source merged into another record
 * (bukhari 2172 → 2173) returns that record, with `alias` set to the number asked for.
 */
export function getHadith(collection: string, ref: string): Hadith | undefined {
  const db = corpus();
  const byRef = db.prepare(`SELECT ${HADITH_COLS} FROM hadith WHERE collection = ? AND ref = ?`);
  const row = byRef.get(collection, ref) as HadithRow | undefined;
  if (row) return withMerged(collection, [toHadith(row)])[0];
  if (!hasAliases()) return undefined;
  const alias = db.prepare(`SELECT canonical FROM hadith_alias WHERE collection = ? AND ref = ?`).get(collection, ref) as
    | { canonical: string }
    | undefined;
  const canonical = alias && (byRef.get(collection, alias.canonical) as HadithRow | undefined);
  return canonical ? { ...withMerged(collection, [toHadith(canonical)])[0], alias: ref } : undefined;
}

export function getHadithById(id: number): Hadith | undefined {
  const row = corpus().prepare(`SELECT ${HADITH_COLS} FROM hadith WHERE id = ?`).get(id) as HadithRow | undefined;
  return row && withMerged(row.collection, [toHadith(row)])[0];
}

/** 1-based position of a narration in its chapter, in the order the chapter pages list them. */
export function chapterPosition(h: Pick<Hadith, "id" | "collection" | "chapter">): number {
  const r = corpus()
    .prepare(
      `SELECT COUNT(*) AS n FROM hadith x, (SELECT seq FROM hadith WHERE id = ?) me
       WHERE x.collection = ? AND x.chapter = ? AND (x.seq < me.seq OR (x.seq = me.seq AND x.id <= ?))`,
    )
    .get(h.id, h.collection, h.chapter, h.id) as { n: number };
  return Math.max(1, r.n);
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

/** The ayah's Arabic as normalised words (see lib/arabic.ts), as used to find quotations. */
export function getAyahPlain(id: number): string | undefined {
  return (corpus().prepare(`SELECT ar_plain FROM ayah WHERE id = ?`).get(id) as { ar_plain: string } | undefined)?.ar_plain;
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

// ───────────────────────────── printed Bangla books' numbers ─────────────────────────────
// hadith_book (scripts/data/book-numbers.ts): "আধুনিক প্রকাশনী ৬৯৫" → bukhari 739

let bookTable = false;
function hasBookTable(): boolean {
  // an older corpus.db has no such table; once it is there it stays
  bookTable ||= Boolean(corpus().prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'hadith_book'`).get());
  return bookTable;
}

/** A record's numbers in the printed Bangla books, in the order its text gives them. */
export function bookNumbersOf(collection: string, ref: string): BookNum[] {
  if (!hasBookTable()) return [];
  const rows = corpus()
    .prepare(`SELECT edition, num, part FROM hadith_book WHERE collection = ? AND ref = ? ORDER BY edition, ord`)
    .all(collection, ref) as { edition: BookEdition; num: number; part: string | null }[];
  return rows.map((r) => (r.part ? { e: r.edition, n: r.num, p: r.part } : { e: r.edition, n: r.num }));
}

/** The records a printed book's number covers (null when this corpus has no book numbers). */
export function findByBookNumber(q: BookQuery): BookHit[] | null {
  if (!hasBookTable()) return null;
  const cols = q.collection ? [q.collection] : [...BOOK_COLLECTIONS];
  const rows = corpus()
    .prepare(
      `SELECT b.collection, b.ref, b.part FROM hadith_book b JOIN hadith h ON h.collection = b.collection AND h.ref = b.ref
       WHERE b.collection IN (${cols.map(() => "?").join(",")}) AND b.edition = ? AND b.num = ?
       GROUP BY b.collection, b.ref ORDER BY b.collection = 'bukhari' DESC, h.seq`,
    )
    .all(...cols, q.edition, q.num) as { collection: BookCollection; ref: string; part: string | null }[];
  return rows.map((r) => ({ collection: r.collection, ref: r.ref, part: r.part }));
}
