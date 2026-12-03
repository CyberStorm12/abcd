/**
 * The printed Bangla books' hadith numbers, read from the corpus's own Bengali text.
 *
 * The Bengali of Sahih al-Bukhari and Sahih Muslim ends with the numbers of the printed
 * Bangla editions, e.g. "(আধুনিক প্রকাশনীঃ ৬৯৫, ইসলামিক ফাউন্ডেশনঃ)" or
 * "(ইসলামী ফাউন্ডেশন ১২২৫, ইসলামীক সেন্টার)". People quote hadith by those numbers
 * ("বুখারী আধুনিক ৬৯৫"), so the app maps them back to its records:
 *
 *   hadith_book(collection, ref, edition, num, part, ord)   in data/corpus.db
 *
 * Only numbers written after an edition's own label are taken, exactly as written: lists
 * ("৩৫১০/৩৫১১"), ranges ("১৮১৩-১৪"), Bengali or English digits. Nothing is guessed or
 * repaired: chapter and page numbers ("অনুচ্ছেদ ৫৯", "পৃঃ ২৩"), volumes ("৮ম খন্ড"), numbers in
 * square brackets and anything unlabeled are skipped, and a number far from its neighbours'
 * numbers (a slip such as "২১৩,৫" for ২১৩৫) is dropped rather than corrected. One printed
 * number can map to several records (a hadith split in parts), and one record to several numbers.
 *
 * Built by build.ts; to add or refresh the table in an existing corpus.db without a full rebuild:
 *   npx tsx scripts/data/book-numbers.ts [data/corpus.db]
 */
import Database from "better-sqlite3";
import path from "node:path";
import type { BookEdition } from "../../src/lib/book-numbers";

/** Labels as the source writes them (typos included), in the order tried. "ic" marks a boundary only. */
const LABELS: [BookEdition | "ic", RegExp][] = [
  ["ap", /আ?ধুনিক\s*প্রকাশনী|আ\.\s*প্র\.?/y],
  ["if", /ইসলামি?ী?ক?\s*ফাউন্ডেশন|ই[.,]\s*ফা\.?|\.ফা(?=[\s,)])/y],
  ["ic", /(?:বাংলাদেশ\s+)?ইসলামি?ী?ক?\s*সেন্টার|ই-সে/y],
];
const LABEL_START = /আ?ধুনিক\s*প্রকাশনী|আ\.\s*প্র|ইসলামি?ী?ক?\s*(?:ফাউন্ডেশন|সেন্টার)|ই[.,]\s*ফা|\.ফা(?=[\s,)])|ই-সে|বাংলাদেশ\s+ইসলামি?ী?ক?\s*সেন্টার/g;

const DIGITS = "০১২৩৪৫৬৭৮৯";
const toInt = (s: string) => Number(s.replace(/[০-৯]/g, (d) => String(DIGITS.indexOf(d))));

/** What part of the printed hadith a record is, when the bracket says so right after the number. */
const PARTS = [
  "প্রথমাংশ", "মধ্যমাংশ", "শেষাংশ", "শেষ অংশ", "প্রথম অংশ",
  "দ্বিতীয় অংশ", "তৃতীয় অংশ", "চতুর্থ অংশ", "পঞ্চম অংশ", "ষষ্ঠ অংশ", "সপ্তম অংশ", "অষ্টম অংশ",
];

export type BookMention = {
  edition: BookEdition;
  nums: number[];
  /** "শেষাংশ" etc., when written right after a single number. */
  part: string | null;
};

const SEP = /[\s:ঃ\-–—,.;]*/y;
/** Words that may stand between a label and its number. */
const FILLER = /(?:বাংলাদেশ(?![-‘'’])|[০-৯0-9]{1,2}\s*(?:ম|র্থ|ষ্ঠ|তম|য\u09BC|\u09DF)\s*খ[ণন]্?ড)(?=[\s,:ঃ\-–;]|$)/y;
/** A number followed by a word that makes it a chapter or page number, not the hadith's. */
const NOT_HADITH = /^(?:ম|র্থ|ষ্ঠ|তম|য\u09BC|\u09DF)|^[\s\-–]*(?:নং\s*)?(?:অনুচ্ছেদ|অনুঃ|পরিচ্ছেদ|অধ্যা(?:য\u09BC|\u09DF)|পৃঃ|পৃষ্ঠা|খ[ণন]্?ড)/;
/** A label followed by one of these means the numbers that follow are not hadith numbers. */
const NOT_HADITH_BEFORE = /^(?:অনুচ্ছেদ|অনুঃ|পরিচ্ছেদ|অধ্যা(?:য\u09BC|\u09DF)|পৃঃ|পৃষ্ঠা|কিতাব|খ[ণন]্?ড)/;
const NUMBER = /[০-৯0-9]+/y;
/** A letter or digit tagged on to a number: "১৬১৮(ক)", "১৬৯৬(২)", "১৪৭৯- ক", "৫৪৩/ক". */
const SUFFIX = /\s*(?:\((?:[কখগঘ]|[০-৯0-9])\)|[-/]\s*\(?[কখগঘ]\)?(?![ঀ-৿])|[কখগঘ](?![ঀ-৿]))/y;
const LIST_SEP = /\s*(?:[,/;]|\s(?:ও|এবং)\s)\s*/y;
const RANGE_SEP = /\s*[-–—]\s*/y;

function at(re: RegExp, s: string, i: number): RegExpExecArray | null {
  re.lastIndex = i;
  return re.exec(s);
}

/** Every edition mention in one record's Bengali text, in the order written. */
export function parseBookNumbers(text: string): BookMention[] {
  const t = text.normalize("NFC");
  const out: BookMention[] = [];
  const starts: number[] = [];
  for (const m of t.matchAll(LABEL_START)) starts.push(m.index!);
  for (let k = 0; k < starts.length; k++) {
    const start = starts[k];
    const end = k + 1 < starts.length ? starts[k + 1] : t.length;
    let edition: BookEdition | "ic" | null = null;
    let i = start;
    for (const [ed, re] of LABELS) {
      const m = at(re, t, start);
      if (m) {
        edition = ed;
        i = start + m[0].length;
        break;
      }
    }
    if (!edition || edition === "ic") continue;
    const seg = t.slice(0, end);
    // separators, then any fillers ("বাংলাদেশ", "৫ম খণ্ড"), each followed by separators
    for (;;) {
      i += at(SEP, seg, i)![0].length;
      const f = at(FILLER, seg, i);
      if (!f) break;
      i += f[0].length;
    }
    if (NOT_HADITH_BEFORE.test(seg.slice(i))) continue;
    const nums: number[] = [];
    let part: string | null = null;
    let ok = true;
    for (;;) {
      const n = at(NUMBER, seg, i);
      if (!n) break;
      i += n[0].length;
      let value = toInt(n[0]);
      if (NOT_HADITH.test(seg.slice(i))) {
        // "অনুচ্ছেদ ৫৯", "১৭২ অনুচ্ছেদ": a chapter, not a hadith; after a list, the list ends
        if (!nums.length) ok = false;
        break;
      }
      const suffix = at(SUFFIX, seg, i);
      if (suffix) i += suffix[0].length;
      // a range: "১৮৭৯-১৮৮০", or with the shared digits left out, "১৮১৩-১৪"
      const r = !suffix && at(RANGE_SEP, seg, i);
      const n2 = r ? at(NUMBER, seg, i + r[0].length) : null;
      if (r && n2 && !NOT_HADITH.test(seg.slice(i + r[0].length + n2[0].length))) {
        const a = n[0];
        const b = n2[0];
        const to = toInt(b.length < a.length ? a.slice(0, a.length - b.length) + b : b);
        if (to <= value || to - value > 20) {
          ok = false;
          break;
        }
        for (let v = value; v <= to; v++) nums.push(v);
        i += r[0].length + n2[0].length;
        value = -1;
      } else nums.push(value);
      const rest = seg.slice(i).replace(/^\s+/, "");
      const p = PARTS.find((w) => rest.startsWith(w));
      if (p) {
        part = nums.length === 1 ? p : null;
        i = seg.length - rest.length + p.length;
      }
      const l = at(LIST_SEP, seg, i);
      if (!l || !at(NUMBER, seg, i + l[0].length)) break;
      i += l[0].length;
    }
    if (!ok || !nums.length) continue;
    out.push({ edition, nums, part: nums.length === 1 ? part : null });
  }
  return out;
}

export type BookRow = { collection: string; ref: string; edition: BookEdition; num: number; part: string | null; ord: number };

/**
 * Drops numbers far out of line with the records around them (a slip in the source such as
 * "২১৩,৫" for ২১৩৫), by edition. A printed book runs in the corpus's order, so a record's
 * number minus its position changes slowly; a number whose offset is far from its neighbours'
 * offsets is left out, never corrected.
 */
export function checkBookNumbers(rows: { ref: string; mentions: BookMention[] }[], collection: string) {
  type Num = { r: number; edition: BookEdition; num: number; part: string | null; near: number; ok: boolean };
  const nums: Num[] = [];
  const editions = new Set(rows.flatMap((r) => r.mentions.map((m) => m.edition)));
  for (const edition of editions) {
    // each record's first number in this edition, as an offset from its position
    const line = rows
      .map((r, i) => ({ i, num: r.mentions.find((m) => m.edition === edition)?.nums[0] }))
      .filter((x): x is { i: number; num: number } => x.num !== undefined);
    line.forEach(({ i }, k) => {
      const around = [...line.slice(Math.max(0, k - 12), k), ...line.slice(k + 1, k + 13)].map((x) => x.num - x.i).sort((a, b) => a - b);
      const near = i + (around.length ? around[Math.floor(around.length / 2)] : 0);
      for (const m of rows[i].mentions)
        if (m.edition === edition)
          for (const num of m.nums) nums.push({ r: i, edition, num, part: m.part, near, ok: num >= 1 && num <= 9999 && Math.abs(num - near) <= 60 });
    });
  }
  // Sahih al-Bukhari's ইসলামিক ফাউন্ডেশন numbers are few and follow two numberings (about 6 above
  // the আধুনিক প্রকাশনী number in some books, about 104 below in others), so a number out of line with
  // its sparse neighbours still stands when it is close to the same record's number in the other edition.
  for (const n of nums)
    if (!n.ok && n.num >= 1 && n.num <= 9999)
      n.ok = nums.some((o) => o.r === n.r && o.edition !== n.edition && Math.abs(o.near - o.num) <= 60 && Math.abs(o.num - n.num) <= 120);
  const kept: BookRow[] = [];
  const ords = new Map<string, number>();
  for (const n of nums.filter((x) => x.ok).sort((a, b) => a.r - b.r)) {
    const key = `${n.r}:${n.edition}`;
    const ord = ords.get(key) ?? 0;
    ords.set(key, ord + 1);
    kept.push({ collection, ref: rows[n.r].ref, edition: n.edition, num: n.num, part: n.part, ord });
  }
  const dropped = nums.filter((x) => !x.ok).map((x) => ({ ref: rows[x.r].ref, edition: x.edition, num: x.num, near: x.near }));
  return { kept, dropped };
}

/** Writes hadith_book for Bukhari and Muslim into an open corpus database. */
export function writeBookNumbers(db: Database.Database, log = console.log) {
  db.exec(`
DROP TABLE IF EXISTS hadith_book;
CREATE TABLE hadith_book (
  collection TEXT NOT NULL, ref TEXT NOT NULL, edition TEXT NOT NULL, num INTEGER NOT NULL,
  part TEXT, ord INTEGER NOT NULL
);
`);
  const ins = db.prepare(`INSERT INTO hadith_book VALUES (?,?,?,?,?,?)`);
  const stats: Record<string, { records: number; numbers: number; dropped: number }> = {};
  for (const collection of ["bukhari", "muslim"]) {
    const rows = (
      db.prepare(`SELECT ref, seq, bn FROM hadith WHERE collection = ? AND bn IS NOT NULL AND bn <> '' ORDER BY seq`).all(collection) as {
        ref: string;
        seq: number;
        bn: string;
      }[]
    ).map((r) => ({ ref: r.ref, mentions: parseBookNumbers(r.bn) }));
    const { kept, dropped } = checkBookNumbers(rows, collection);
    db.transaction(() => {
      for (const r of kept) ins.run(r.collection, r.ref, r.edition, r.num, r.part, r.ord);
    })();
    for (const edition of new Set(kept.map((r) => r.edition))) {
      const mine = kept.filter((r) => r.edition === edition);
      stats[`${collection}/${edition}`] = {
        records: new Set(mine.map((r) => r.ref)).size,
        numbers: new Set(mine.map((r) => r.num)).size,
        dropped: dropped.filter((d) => d.edition === edition).length,
      };
    }
    if (dropped.length)
      log(`  ${collection}: dropped ${dropped.length} numbers far from their neighbours: ${dropped.slice(0, 12).map((d) => `${d.ref} ${d.edition} ${d.num} (near ${d.near})`).join(", ")}${dropped.length > 12 ? " …" : ""}`);
  }
  db.exec(`
CREATE INDEX hadith_book_num ON hadith_book(collection, edition, num);
CREATE INDEX hadith_book_ref ON hadith_book(collection, ref);
`);
  for (const [k, s] of Object.entries(stats)) log(`  ${k}: ${s.records} records, ${s.numbers} numbers (${s.dropped} dropped)`);
  return stats;
}

// npx tsx scripts/data/book-numbers.ts [data/corpus.db]: refresh the table in place
if (/book-numbers\.ts$/.test(process.argv[1] ?? "")) {
  const file = path.resolve(process.argv[2] ?? "data/corpus.db");
  const db = new Database(file);
  console.log(`Book numbers → ${file}`);
  writeBookNumbers(db);
  db.exec("ANALYZE hadith_book;");
  db.close();
}
