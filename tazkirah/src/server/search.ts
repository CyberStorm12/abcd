import Database from "better-sqlite3";
import { corpus, type Ayah, type Hadith } from "./corpus";
import { getLibrary } from "./library";
import { getDuas } from "./duas";
import { SHORT_FORM, formLength, restOk, splitQuery, variantsFor, detectScript, queryTerms, type Script, type Seg } from "@/lib/search-shared";
import { PASTE_SHOW, Vocab, nearQueries, pasteAnchors, pasteSpan, pasteWords, type VocabRows } from "@/lib/search-fuzzy";
import { coverLibrary, coverOf, libraryEntries, searchLibrary, type CoverHit, type LibEntry, type LibHit } from "@/lib/search-library";

export { detectScript, parseJump } from "@/lib/search-shared";
import type { GradeClass } from "@/lib/grades";

const quote = (t: string) => `"${t.replace(/"/g, "")}"`;
const MULTI = /[\s\-'‘’ʼ`]+/;

/**
 * The index tokens a short form stands for ("সুদ" → সুদ, সুদের, সুদখোর…, not সুদূর); null if unknown.
 * `whole`: the word the form ends ("আ" of "দু'আ"), whose endings are the ones allowed.
 */
export type Expand = (form: string, whole?: string) => string[] | null;

/**
 * Each query word's spellings: its variants, folded like the app folds them, plus the word
 * as typed when folding changed it ("আল্লাহ্‌র"), since the index keeps that spelling.
 */
function wordForms(q: string, script: Script): string[][] {
  return splitQuery(q, script).map(({ raw, word }) => {
    const forms = script === "ar" ? [word] : variantsFor(word);
    return raw !== word && !forms.includes(raw) ? [...forms, raw] : forms;
  });
}

function ftsTerms(f: string, script: Script, expand?: Expand): string[] {
  const pieces = f.split(MULTI).filter(Boolean);
  if (!pieces.length) return [];
  if (pieces.length > 1) {
    // the index splits "জুমু‘আর" at the apostrophe: a phrase, whose last piece takes the word's endings
    const last = pieces[pieces.length - 1];
    const head = pieces.slice(0, -1).join(" ");
    if (script !== "ar" && formLength(f) > SHORT_FORM) return [quote(pieces.join(" ")) + "*"]; // as the app: a long form takes any ending
    const tokens = script !== "ar" && expand ? expand(last, f) : null; // "দু'আ": আ, আর, আয়… as endings of the whole word
    if (tokens) return (tokens.length ? tokens : [last]).map((t) => quote(`${head} ${t}`));
    return [quote(pieces.join(" ")) + (last.length > 2 ? "*" : "")];
  }
  if (script !== "ar" && formLength(f) <= SHORT_FORM && expand) {
    const tokens = expand(f);
    if (tokens) return tokens.length ? tokens.map(quote) : [quote(f)];
  }
  return [f.length <= 2 ? quote(f) : `${quote(f)}*`];
}

/**
 * Turns a user query into a safe FTS5 expression: every word, each by any of its spellings.
 * With `expand`, a short form matches only its own word and endings; without, any word it starts.
 */
export function buildFtsQuery(q: string, script: Script, expand?: Expand): string | null {
  return ftsOf(wordForms(q, script), script, expand);
}

/** Every word (each a list of spellings) by any of its spellings, as one FTS5 expression. */
function ftsOf(terms: string[][], script: Script, expand?: Expand, join = " AND "): string | null {
  const parts: string[] = [];
  for (const forms of terms) {
    const terms = [...new Set(forms.flatMap((f) => ftsTerms(f, script, expand)))];
    if (terms.length) parts.push(terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0]);
  }
  return parts.length ? parts.join(join) : null;
}

/**
 * For 2–4 word queries: NEAR groups over spelling-variant combinations, used to
 * rank passages where the words occur close together above scattered matches.
 */
export function buildNearQuery(q: string, script: Script): string | null {
  return nearOf(wordForms(q, script));
}

function nearOf(words: string[][]): string | null {
  if (words.length < 2 || words.length > 4) return null;
  const options = words.map((forms) => {
    // a form another form already covers as a prefix adds nothing ("নামাজের" next to "নামাজ")
    const own = forms.filter((f) => !MULTI.test(f) && !forms.some((g) => g !== f && formLength(g) > SHORT_FORM && f.startsWith(g)));
    return [...new Set(own.map((f) => (f.length <= 2 ? quote(f) : `${quote(f)}*`)))];
  });
  if (options.some((o) => !o.length)) return null;
  let combos: string[][] = [[]];
  for (const opts of options) combos = combos.flatMap((c) => opts.map((o) => [...c, o])).slice(0, 16);
  return combos.map((c) => `NEAR(${c.join(" ")}, 8)`).join(" OR ");
}

/**
 * The index's own word lists (fts5vocab), read through a second read-only connection: the
 * shared one is query_only, which also forbids the temp tables fts5vocab needs.
 */
let vocabDb: Database.Database | null | undefined;
const vocabStmt: Partial<Record<"quran" | "hadith", Database.Statement>> = {};
const expanded = new Map<string, string[]>();
function vocabExpand(table: "quran" | "hadith"): Expand {
  return (f, whole = f) => {
    const key = `${table}\n${f}\n${whole}`;
    const known = expanded.get(key);
    if (known) return known;
    if (vocabDb === undefined) {
      try {
        const db = new Database(corpus().name, { readonly: true, fileMustExist: true });
        db.exec(`CREATE VIRTUAL TABLE temp.quran_vocab USING fts5vocab(main, 'quran_fts', 'row');
                 CREATE VIRTUAL TABLE temp.hadith_vocab USING fts5vocab(main, 'hadith_fts', 'row');`);
        vocabDb = db;
      } catch {
        vocabDb = null;
      }
    }
    if (!vocabDb) return null;
    const stmt = (vocabStmt[table] ??= vocabDb.prepare(`SELECT term FROM temp.${table}_vocab WHERE term >= ? AND term < ?`));
    const tokens = (stmt.all(f, `${f}\u{10FFFF}`) as { term: string }[]).map((r) => r.term).filter((t) => restOk(whole, t.slice(f.length)));
    if (expanded.size > 5000) expanded.clear();
    expanded.set(key, tokens);
    return tokens;
  };
}

export type AyahHit = Pick<Ayah, "id" | "surah" | "ayah" | "ar"> & { snippet: string; text: string };
export type HadithHit = Pick<Hadith, "id" | "collection" | "ref"> & {
  snippet: string;
  grade_class: GradeClass;
  has_bn: boolean;
};

const MARK_OPEN = "\u0001";
const MARK_CLOSE = "\u0002";

/** `terms`: the words to look for instead of the query's own (the near spellings: nearSearch). */
export function searchQuran(q: string, limit = 20, offset = 0, terms?: string[][]): { total: number; hits: AyahHit[] } {
  const script = detectScript(q);
  const fts = terms ? ftsOf(terms, script, vocabExpand("quran")) : buildFtsQuery(q, script, vocabExpand("quran"));
  if (!fts) return { total: 0, hits: [] };
  const col =
    script === "bn" ? "{bn_zakaria bn_taisirul bn_muhiuddin}" : script === "ar" ? "ar_plain" : "en_sahih";
  const snippetCol = script === "bn" ? 0 : script === "ar" ? 4 : 3;
  const match = `${col} : (${fts})`;
  const near = terms ? nearOf(terms) : buildNearQuery(q, script);
  const db = corpus();
  try {
    const total = (db.prepare(`SELECT COUNT(*) n FROM quran_fts WHERE quran_fts MATCH ?`).get(match) as { n: number }).n;
    const closeness = near ? `(a.id IN (SELECT rowid FROM quran_fts WHERE quran_fts MATCH ?)) DESC,` : "";
    const hits = db
      .prepare(
        `SELECT a.id, a.surah, a.ayah, a.ar,
                snippet(quran_fts, ${snippetCol}, '${MARK_OPEN}', '${MARK_CLOSE}', '…', 28) AS snippet,
                ${script === "en" ? "a.en_sahih" : "a.bn_zakaria"} AS text
         FROM quran_fts JOIN ayah a ON a.id = quran_fts.rowid
         WHERE quran_fts MATCH ? ORDER BY ${closeness} rank LIMIT ? OFFSET ?`,
      )
      // in the order the placeholders appear: WHERE, then the ORDER BY subquery
      .all(match, ...(near ? [`${col} : (${near})`] : []), limit, offset) as AyahHit[];
    return { total, hits };
  } catch {
    return { total: 0, hits: [] };
  }
}

export function searchHadith(
  q: string,
  opts: { limit?: number; offset?: number; collection?: string; acceptedOnly?: boolean; terms?: string[][] } = {},
): { total: number; hits: HadithHit[] } {
  const { limit = 20, offset = 0, collection, acceptedOnly, terms } = opts;
  const script = detectScript(q);
  const fts = terms ? ftsOf(terms, script, vocabExpand("hadith")) : buildFtsQuery(q, script, vocabExpand("hadith"));
  if (!fts) return { total: 0, hits: [] };
  const col = script === "bn" ? "bn" : script === "ar" ? "ar_plain" : "en";
  const snippetCol = script === "bn" ? 0 : script === "ar" ? 2 : 1;
  const match = `${col} : (${fts})`;
  const near = terms ? nearOf(terms) : buildNearQuery(q, script);
  const where: string[] = ["hadith_fts MATCH ?"];
  const args: unknown[] = [match];
  if (collection) {
    where.push("h.collection = ?");
    args.push(collection);
  }
  if (acceptedOnly) where.push("h.grade_class IN ('sahih','hasan')");
  const db = corpus();
  try {
    const total = (
      db
        .prepare(`SELECT COUNT(*) n FROM hadith_fts JOIN hadith h ON h.id = hadith_fts.rowid WHERE ${where.join(" AND ")}`)
        .get(...args) as { n: number }
    ).n;
    const hits = db
      .prepare(
        `SELECT h.id, h.collection, h.ref, h.grade_class, (h.bn IS NOT NULL) AS has_bn,
                snippet(hadith_fts, ${snippetCol}, '${MARK_OPEN}', '${MARK_CLOSE}', '…', 30) AS snippet
         FROM hadith_fts JOIN hadith h ON h.id = hadith_fts.rowid
         WHERE ${where.join(" AND ")}
         ORDER BY ${near ? "(h.id IN (SELECT rowid FROM hadith_fts WHERE hadith_fts MATCH ?)) DESC," : ""}
                  rank + (CASE h.collection WHEN 'bukhari' THEN -2 WHEN 'muslim' THEN -1.5 ELSE 0 END)
         LIMIT ? OFFSET ?`,
      )
      .all(...args, ...(near ? [`${col} : (${near})`] : []), limit, offset) as HadithHit[];
    return { total, hits: hits.map((h) => ({ ...h, has_bn: Boolean(h.has_bn) })) };
  } catch {
    return { total: 0, hits: [] };
  }
}

/** Splits a snippet with \u0001…\u0002 markers into segments for safe rendering. */
export function splitSnippet(s: string): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  const re = new RegExp(`${MARK_OPEN}([^${MARK_CLOSE}]*)${MARK_CLOSE}`, "g");
  let last = 0;
  for (const m of s.matchAll(re)) {
    if (m.index! > last) out.push({ text: s.slice(last, m.index), hit: false });
    out.push({ text: m[1], hit: true });
    last = m.index! + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), hit: false });
  return out;
}


// ───────────────────────────── the verified library, near spellings, a pasted text ─────────────────────────────

let libCache: { lib: object; duas: object; entries: LibEntry[] } | null = null;
/** The reminder passages and the dua cards (search-library.ts), rebuilt when their files change. */
export function libraryList(): LibEntry[] {
  const lib = getLibrary();
  const duas = getDuas();
  if (!libCache || libCache.lib !== lib || libCache.duas !== duas) libCache = { lib, duas, entries: libraryEntries(lib, duas) };
  return libCache.entries;
}

/** The verified library's entries that have every word of `q`, best first (search ১১: shown first). */
export function searchLibraryFor(q: string): LibHit[] {
  const script = detectScript(q);
  return searchLibrary(libraryList(), queryTerms(q, script), script);
}

const vocabs: Partial<Record<"bn" | "en", Vocab | null>> = {};
/** The texts' own words (search_vocab, scripts/data/search-vocab.ts), or null for an older corpus.db. */
export function serverVocab(script: Script): Vocab | null {
  if (script === "ar") return null;
  if (vocabs[script] !== undefined) return vocabs[script]!;
  try {
    const rows = corpus().prepare(`SELECT token, n FROM search_vocab WHERE script = ?`).raw().all(script) as VocabRows;
    vocabs[script] = rows.length ? new Vocab(rows) : null;
  } catch {
    vocabs[script] = null;
  }
  return vocabs[script]!;
}

export type NearResult = { words: string[]; library: LibHit[]; quran: { total: number; hits: AyahHit[] }; hadith: { total: number; hits: HadithHit[] } };

/**
 * The query read with near spellings ("কাছাকাছি মিল"), for when the exact search finds almost nothing:
 * the first reading that finds anything, leaving out what the exact search showed. Null when the query
 * has no near spelling or none finds anything.
 */
export function nearSearch(
  q: string,
  opts: { acceptedOnly?: boolean; quranLimit?: number; hadithLimit?: number; skipAyahs?: number[]; skipHadith?: number[]; skipLibrary?: string[] } = {},
): NearResult | null {
  const script = detectScript(q);
  const { quranLimit = 6, hadithLimit = 8 } = opts;
  const skipA = new Set(opts.skipAyahs ?? []);
  const skipH = new Set(opts.skipHadith ?? []);
  const skipL = new Set(opts.skipLibrary ?? []);
  for (const n of nearQueries(q, script, serverVocab(script)).slice(0, 2)) {
    // the verified library first, as in the exact search
    const library = searchLibrary(libraryList(), n.terms, script).filter((h) => !skipL.has(`${h.e.kind}:${h.e.id}`));
    const quran = searchQuran(q, quranLimit + skipA.size, 0, n.terms);
    const hadith = searchHadith(q, { limit: hadithLimit + skipH.size, acceptedOnly: opts.acceptedOnly, terms: n.terms });
    const qa = quran.hits.filter((a) => !skipA.has(a.id)).slice(0, quranLimit);
    const hh = hadith.hits.filter((h) => !skipH.has(h.id)).slice(0, hadithLimit);
    if (library.length || qa.length || hh.length) {
      return {
        words: n.words,
        library,
        quran: { total: quran.total - (quran.hits.length - quran.hits.filter((a) => !skipA.has(a.id)).length), hits: qa },
        hadith: { total: hadith.total - (hadith.hits.length - hadith.hits.filter((h) => !skipH.has(h.id)).length), hits: hh },
      };
    }
  }
  return null;
}

/** `to`: the next ayah too, when the text runs on into it. */
export type PasteAyah = CoverHit & { id: number; surah: number; ayah: number; to?: number };
export type PasteHadith = CoverHit & { id: number; collection: string; ref: string; grade_class: GradeClass };
export type PasteResult = { library: (CoverHit & { e: LibEntry })[]; quran: PasteAyah[]; hadith: PasteHadith[] };

/**
 * A pasted text (search-fuzzy.ts isPaste) checked against the collection: the records that hold the most of
 * its words, most first, each with how much. Candidates are the records with its rarest words (pasteAnchors);
 * how much each holds is counted word by word (search-library.ts coverOf). Never a verdict on the text.
 */
export function pasteSearch(q: string, limit = 8): PasteResult {
  const script = detectScript(q);
  const vocab = serverVocab(script);
  const words = pasteWords(q, script, vocab);
  const span = pasteSpan(q);
  const out: PasteResult = { library: coverLibrary(libraryList(), words, script, PASTE_SHOW, span).slice(0, limit), quran: [], hadith: [] };
  const anchors = pasteAnchors(words, vocab);
  const fts = ftsOf(
    anchors.map((a) => a.forms),
    script,
    undefined,
    " OR ",
  );
  if (!fts) return out;
  const db = corpus();
  try {
    const qcol = script === "bn" ? "{bn_zakaria bn_taisirul bn_muhiuddin}" : script === "ar" ? "ar_plain" : "en_sahih";
    const ayahs = db
      .prepare(
        `SELECT a.id, a.surah, a.ayah, a.bn_zakaria, a.bn_taisirul, a.bn_muhiuddin, a.en_sahih, a.ar_plain
         FROM quran_fts JOIN ayah a ON a.id = quran_fts.rowid WHERE quran_fts MATCH ? ORDER BY rank LIMIT 150`,
      )
      .all(`${qcol} : (${fts})`) as Record<string, string | number>[];
    const textsOf = (a: Record<string, string | number>) =>
      (script === "bn" ? [a.bn_zakaria, a.bn_taisirul, a.bn_muhiuddin] : script === "ar" ? [a.ar_plain] : [a.en_sahih]).map((t) => (typeof t === "string" ? t : ""));
    const byId = new Map(ayahs.map((a) => [a.id as number, a]));
    const covered = new Set<number>();
    for (const a of ayahs) {
      let best: (CoverHit & { to?: number }) | null = null;
      for (const t of textsOf(a)) {
        const c = t ? coverOf(t, words, script, PASTE_SHOW, span) : null;
        if (c && (!best || c.share > best.share)) best = c;
      }
      // a text that runs on into the next ayah: the two together
      const next = byId.get((a.id as number) + 1);
      if (next && next.surah === a.surah) {
        const tn = textsOf(next);
        textsOf(a).forEach((t, i) => {
          const c = t && tn[i] ? coverOf(`${t} ${tn[i]}`, words, script, PASTE_SHOW, span * 2) : null;
          if (c && (!best || c.share > best.share + 0.05)) best = { ...c, to: next.ayah as number };
        });
      }
      if (best) out.quran.push({ ...best, id: a.id as number, surah: a.surah as number, ayah: a.ayah as number });
      if (best?.to) covered.add((a.id as number) + 1);
    }
    // an ayah shown with the one before it is not shown again alone
    out.quran = out.quran.filter((a) => a.to || !covered.has(a.id));
    const hcol = script === "bn" ? "bn" : script === "ar" ? "ar_plain" : "en";
    const rows = db
      .prepare(
        `SELECT h.id, h.collection, h.ref, h.grade_class, h.${hcol} AS text
         FROM hadith_fts JOIN hadith h ON h.id = hadith_fts.rowid WHERE hadith_fts MATCH ? ORDER BY rank LIMIT 300`,
      )
      .all(`${hcol} : (${fts})`) as { id: number; collection: string; ref: string; grade_class: GradeClass; text: string | null }[];
    for (const h of rows) {
      const c = h.text ? coverOf(h.text, words, script, PASTE_SHOW, span) : null;
      if (c) out.hadith.push({ ...c, id: h.id, collection: h.collection, ref: h.ref, grade_class: h.grade_class });
    }
  } catch {
    /* a malformed expression finds nothing */
  }
  const order = (a: CoverHit, b: CoverHit) => b.share - a.share || b.inOrder - a.inOrder;
  out.quran = out.quran.sort(order).slice(0, limit);
  out.hadith = out.hadith.sort(order).slice(0, limit);
  return out;
}

export type { Seg };
