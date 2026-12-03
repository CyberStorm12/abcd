/**
 * The words the search can be forgiving with (src/lib/search-fuzzy.ts): every word of the Bengali and
 * English texts the search looks in, with how often it occurs.
 *
 *   search_vocab(script, token, n)   in data/corpus.db
 *
 * A typed word the collection never uses, or a query that finds almost nothing, is looked up here: words
 * spelt the same but for a common slip (ী/ি, শ/ষ/স, ড়/র…), or one letter apart, are what the search
 * offers as "কাছাকাছি মিল". The app gets the same list (scripts/data/mobile.ts: search/vocab-{bn,en}.json).
 * Words only: nothing here is shown as text.
 *
 * Built by build.ts; to add or refresh the table in an existing corpus.db without a full rebuild:
 *   npx tsx scripts/data/search-vocab.ts [data/corpus.db]
 */
import Database from "better-sqlite3";
import path from "node:path";
import { textTokens } from "../../src/lib/search-fuzzy";

export type VocabScript = "bn" | "en";

/** Counts the words of every text the search reads: hadith (Bengali, English) and the Quran's translations. */
export function vocabCounts(db: Database.Database): Record<VocabScript, Map<string, number>> {
  const out: Record<VocabScript, Map<string, number>> = { bn: new Map(), en: new Map() };
  const add = (script: VocabScript, text: string | null) => {
    if (!text) return;
    const m = out[script];
    for (const t of textTokens(text)) m.set(t, (m.get(t) ?? 0) + 1);
  };
  for (const r of db.prepare(`SELECT bn, en FROM hadith`).iterate() as Iterable<{ bn: string | null; en: string | null }>) {
    add("bn", r.bn);
    add("en", r.en);
  }
  for (const r of db.prepare(`SELECT bn_zakaria, bn_taisirul, bn_muhiuddin, en_sahih FROM ayah`).iterate() as Iterable<Record<string, string | null>>) {
    add("bn", r.bn_zakaria);
    add("bn", r.bn_taisirul);
    add("bn", r.bn_muhiuddin);
    add("en", r.en_sahih);
  }
  // a Bengali text's English words (and the other way round) are not that script's vocabulary
  for (const [w] of out.bn) if (!/[ঀ-৿]/.test(w)) out.bn.delete(w);
  for (const [w] of out.en) if (!/^[a-z0-9]+$/.test(w)) out.en.delete(w);
  return out;
}

/** Writes search_vocab into an open corpus database. */
export function writeSearchVocab(db: Database.Database, log = console.log) {
  const counts = vocabCounts(db);
  db.exec(`
DROP TABLE IF EXISTS search_vocab;
CREATE TABLE search_vocab (script TEXT NOT NULL, token TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (script, token)) WITHOUT ROWID;
`);
  const ins = db.prepare(`INSERT INTO search_vocab VALUES (?,?,?)`);
  db.transaction(() => {
    for (const script of ["bn", "en"] as const) for (const [t, n] of counts[script]) ins.run(script, t, n);
  })();
  const stats = { bn: counts.bn.size, en: counts.en.size };
  log(`  search vocabulary: ${stats.bn} Bengali words, ${stats.en} English`);
  return stats;
}

// npx tsx scripts/data/search-vocab.ts [data/corpus.db]: refresh the table in place
if (/search-vocab\.ts$/.test(process.argv[1] ?? "")) {
  const file = path.resolve(process.argv[2] ?? "data/corpus.db");
  const db = new Database(file);
  console.log(`Search vocabulary → ${file}`);
  writeSearchVocab(db);
  db.close();
}
