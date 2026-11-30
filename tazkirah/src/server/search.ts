import { corpus, type Ayah, type Hadith } from "./corpus";
import { normalizeArabic } from "@/lib/arabic";
import { detectScript, variantIndex, type Script } from "@/lib/search-shared";

export { detectScript, parseJump } from "@/lib/search-shared";
import type { GradeClass } from "@/lib/grades";

const quote = (t: string) => `"${t.replace(/"/g, "")}"`;

/** Turns a user query into a safe FTS5 expression. */
export function buildFtsQuery(q: string, script: Script): string | null {
  let text = q.normalize("NFC");
  if (script === "ar") text = normalizeArabic(text);
  const words = text
    .toLowerCase()
    .split(/[\s,.;:!?'"“”‘’()\[\]{}\-–—।]+/u)
    .filter(Boolean)
    .slice(0, 8);
  if (!words.length) return null;
  const parts = words.map((w) => {
    const forms = variantIndex.get(w) ?? [w];
    const terms = forms.map((f) => {
      const pieces = f.toLowerCase().split(/[\s\-'‘’]+/).filter(Boolean);
      if (pieces.length > 1) return quote(pieces.join(" ")); // multi-token variant → phrase
      return f.length <= 2 ? quote(f) : `${quote(f)}*`;
    });
    return terms.length > 1 ? `(${terms.join(" OR ")})` : terms[0];
  });
  return parts.join(" AND ");
}

/**
 * For 2–4 word queries: NEAR groups over spelling-variant combinations, used to
 * rank passages where the words occur close together above scattered matches.
 */
export function buildNearQuery(q: string, script: Script): string | null {
  let text = q.normalize("NFC");
  if (script === "ar") text = normalizeArabic(text);
  const words = text
    .toLowerCase()
    .split(/[\s,.;:!?'"“”‘’()\[\]{}\-–—।]+/u)
    .filter(Boolean);
  if (words.length < 2 || words.length > 4) return null;
  const options = words.map((w) =>
    (variantIndex.get(w) ?? [w]).filter((f) => !/[\s\-'‘’]/.test(f)).map((f) => (f.length <= 2 ? quote(f) : `${quote(f)}*`)),
  );
  let combos: string[][] = [[]];
  for (const opts of options) combos = combos.flatMap((c) => opts.map((o) => [...c, o])).slice(0, 16);
  return combos.map((c) => `NEAR(${c.join(" ")}, 8)`).join(" OR ");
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
  const fts = buildFtsQuery(q, script);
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
      .all(...(near ? [`${col} : (${near})`] : []), match, limit, offset) as AyahHit[];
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
  const fts = buildFtsQuery(q, script);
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

