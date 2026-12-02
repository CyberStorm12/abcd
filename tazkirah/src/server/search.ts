import Database from "better-sqlite3";
import { corpus, type Ayah, type Hadith } from "./corpus";
import { SHORT_FORM, formLength, restOk, splitQuery, variantsFor, detectScript, type Script } from "@/lib/search-shared";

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
  const parts: string[] = [];
  for (const forms of wordForms(q, script)) {
    const terms = [...new Set(forms.flatMap((f) => ftsTerms(f, script, expand)))];
    if (terms.length) parts.push(terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0]);
  }
  return parts.length ? parts.join(" AND ") : null;
}

/**
 * For 2–4 word queries: NEAR groups over spelling-variant combinations, used to
 * rank passages where the words occur close together above scattered matches.
 */
export function buildNearQuery(q: string, script: Script): string | null {
  const words = wordForms(q, script);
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

export function searchQuran(q: string, limit = 20, offset = 0): { total: number; hits: AyahHit[] } {
  const script = detectScript(q);
  const fts = buildFtsQuery(q, script, vocabExpand("quran"));
  if (!fts) return { total: 0, hits: [] };
  const col =
    script === "bn" ? "{bn_zakaria bn_taisirul bn_muhiuddin}" : script === "ar" ? "ar_plain" : "en_sahih";
  const snippetCol = script === "bn" ? 0 : script === "ar" ? 4 : 3;
  const match = `${col} : (${fts})`;
  const near = buildNearQuery(q, script);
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
  opts: { limit?: number; offset?: number; collection?: string; acceptedOnly?: boolean } = {},
): { total: number; hits: HadithHit[] } {
  const { limit = 20, offset = 0, collection, acceptedOnly } = opts;
  const script = detectScript(q);
  const fts = buildFtsQuery(q, script, vocabExpand("hadith"));
  if (!fts) return { total: 0, hits: [] };
  const col = script === "bn" ? "bn" : script === "ar" ? "ar_plain" : "en";
  const snippetCol = script === "bn" ? 0 : script === "ar" ? 2 : 1;
  const match = `${col} : (${fts})`;
  const near = buildNearQuery(q, script);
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

