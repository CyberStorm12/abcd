/**
 * The verified library in the search (search ১১): the reminder passages (library.json) and the dua pages'
 * cards (duas.json), searched before the whole corpus and shown first under their own heading. Both builds
 * make the same list from the same files: the server from src/content/generated, the app from its bundled
 * copies. Their texts are the pages' own (verbatim from the corpus, checked when they were generated).
 */
import type { Library } from "@/content/library-types";
import type { DuaHadith, DuaQuran, Duas } from "@/content/duas-types";
import { DEEDS } from "@/content/deeds";
import type { GradeClass } from "./grades";
import { normalizeArabic } from "./arabic";
import { IS_APP } from "./target";
import { coverText, matchText, snippet, type Range, type Script, type Seg } from "./search-shared";

export type LibKind = "reminder" | "dua" | "adhkar" | "quran-dua";

export type LibEntry = {
  kind: LibKind;
  /** The passage's ref (reminders), or the card's id on its page. */
  id: string;
  /** The reminder's deed. */
  deed?: string;
  /** Where in the app it is: the deed's title, or the dua page's. */
  place: string;
  citation: string;
  /** A hadith's grade; null for the Quran. */
  grade: GradeClass | null;
  /** Its texts in each script, as its page shows them (Arabic in the search's plain form). */
  bn: string[];
  en: string[];
  ar: string[];
};

const PAGE_TITLE: Record<Exclude<LibKind, "reminder">, string> = {
  dua: "দোয়া ও যিকির",
  adhkar: "সকাল-সন্ধ্যার আমল",
  "quran-dua": "কুরআনের দোয়া",
};

/** The page an entry opens: the reminder's, or the dua card on its page. */
export function libraryHref(e: Pick<LibEntry, "kind" | "id" | "deed">): string {
  const slash = IS_APP ? "/" : "";
  if (e.kind === "reminder") return `/r${slash}?${new URLSearchParams({ d: e.deed ?? "", ref: e.id })}`;
  const page = e.kind === "dua" ? "/dua" : e.kind === "adhkar" ? "/adhkar" : "/dua/quran";
  return `${page}${slash}#${encodeURIComponent(e.id)}`;
}

const plainAr = (s: string) => normalizeArabic(s);

function hadithCard(item: DuaHadith, kind: LibKind): LibEntry {
  return {
    kind,
    id: item.id,
    place: PAGE_TITLE[kind as Exclude<LibKind, "reminder">],
    citation: item.citation,
    grade: item.grade.class,
    bn: [[...item.bn, item.note ?? ""].filter(Boolean).join(" … ")],
    en: [],
    ar: [plainAr(item.ar.join(" … "))],
  };
}

function quranCard(item: DuaQuran, kind: LibKind): LibEntry {
  const ayahs = item.passages.flatMap((p) => p.ayahs);
  return {
    kind,
    id: item.id,
    place: PAGE_TITLE[kind as Exclude<LibKind, "reminder">],
    citation: item.passages.map((p) => p.citation).join(" · "),
    grade: null,
    bn: [ayahs.map((a) => a.zakaria).join(" "), ayahs.map((a) => a.taisirul).join(" "), ayahs.map((a) => a.muhiuddin).join(" ")],
    en: [],
    ar: [plainAr(ayahs.map((a) => a.ar).join(" "))],
  };
}

/**
 * The library's entries, the dua cards first (a hadith that is both a dua card and a reminder's passage
 * is listed once, as the card).
 */
export function libraryEntries(lib: Library | null, duas: Duas | null): LibEntry[] {
  const out: LibEntry[] = [];
  const seen = new Set<string>();
  const add = (e: LibEntry, ref: string) => {
    if (seen.has(ref)) return;
    seen.add(ref);
    out.push(e);
  };
  for (const s of duas?.occasions ?? []) for (const it of s.items) add(hadithCard(it, "dua"), it.ref);
  for (const s of duas?.adhkar ?? []) {
    for (const it of s.items) add(it.kind === "hadith" ? hadithCard(it, "adhkar") : quranCard(it, "adhkar"), it.kind === "hadith" ? it.ref : `card:${it.id}`);
  }
  for (const it of duas?.quran ?? []) add(quranCard(it, "quran-dua"), `card:${it.id}`);
  const title = new Map(DEEDS.map((d) => [d.id, d.title]));
  for (const [deed, list] of Object.entries(lib?.deeds ?? {})) {
    for (const p of list) {
      const bn = p.kind === "quran" && p.bnAyahs?.length ? [p.bn, p.bnAyahs.map((a) => a.bnTaisirul).join(" "), p.bnAyahs.map((a) => a.bnMuhiuddin).join(" ")] : [p.bn];
      add(
        {
          kind: "reminder",
          id: p.ref,
          deed,
          place: title.get(deed) ?? "",
          citation: p.citation,
          grade: p.kind === "hadith" ? (p.grade?.class ?? null) : null,
          bn: bn.filter(Boolean),
          en: p.en ? [p.en] : [],
          ar: p.ar ? [plainAr(p.ar)] : [],
        },
        p.ref,
      );
    }
  }
  return out;
}

export type LibHit = { e: LibEntry; segs: Seg[]; score: number };

/** The entries that have every query word (terms as search-shared.ts queryTerms gives them), best first. */
export function searchLibrary(entries: LibEntry[], terms: string[][], script: Script): LibHit[] {
  if (!terms.length) return [];
  const hits: LibHit[] = [];
  for (const e of entries) {
    for (const text of e[script]) {
      const m = matchText(text, terms, script);
      if (!m) continue;
      // Arabic is matched in a plain form that is not the text itself: no excerpt
      hits.push({ e, segs: script === "ar" ? [] : snippet(text, m), score: m.score });
      break;
    }
  }
  return hits.sort((a, b) => b.score - a.score);
}

/** A pasted text's words, each with how much it tells (search-fuzzy.ts pasteWords). */
export type WeightedWords = { word: string; forms: string[]; weight: number }[];

/** The share of a pasted text's words (by weight) that were found. */
export function coverShare(found: boolean[], words: WeightedWords): number {
  let all = 0;
  let have = 0;
  for (let i = 0; i < words.length; i++) {
    all += words[i].weight;
    if (found[i]) have += words[i].weight;
  }
  return all ? have / all : 0;
}

/** `missing`: the pasted words this stretch does not have, in the text's order (at most 12). */
export type CoverHit = { share: number; inOrder: number; segs: Seg[]; missing: string[] };

/**
 * How much of a pasted text `text` holds in one stretch of `span` letters (search-fuzzy.ts pasteSpan), with
 * the excerpt where it is; null below `min`.
 */
export function coverOf(text: string, words: WeightedWords, script: Script, min: number, span: number): CoverHit | null {
  const c = coverText(text, words, script, span);
  if (!c) return null;
  const share = coverShare(c.found, words);
  if (share < min) return null;
  const missing = words.filter((_, i) => !c.found[i]).map((w) => w.word);
  return { share, inOrder: c.inOrder, segs: script === "ar" ? [] : snippet(text, { hits: c.hits, focus: c.focus as Range }), missing: missing.slice(0, 12) };
}

/** The entries that hold at least `min` of a pasted text, most first. */
export function coverLibrary(entries: LibEntry[], words: WeightedWords, script: Script, min: number, span: number): (CoverHit & { e: LibEntry })[] {
  const out: (CoverHit & { e: LibEntry })[] = [];
  for (const e of entries) {
    let best: CoverHit | null = null;
    for (const text of e[script]) {
      const c = coverOf(text, words, script, min, span);
      if (c && (!best || c.share > best.share)) best = c;
    }
    if (best) out.push({ ...best, e });
  }
  return out.sort((a, b) => b.share - a.share || b.inOrder - a.inOrder);
}
