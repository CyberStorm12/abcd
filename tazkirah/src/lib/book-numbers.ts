/**
 * Hadith numbers of the printed Bangla books, as the corpus's own Bengali text gives them
 * (Sahih al-Bukhari: আধুনিক প্রকাশনী, and a few ইসলামিক ফাউন্ডেশন numbers; Sahih Muslim:
 * ইসলামিক ফাউন্ডেশন). scripts/data/book-numbers.ts reads them into the corpus at data-build time.
 *
 * People quote hadith by these numbers ("বুখারী আধুনিক ৬৯৫", "মুসলিম ইফা ১২২৫"): parseBookQuery
 * reads such a query, and the search opens the record (or lists the records the number covers).
 * A book number says nothing about a hadith's grade.
 */
import { bn } from "./bn";

export type BookEdition = "ap" | "if";
export const BOOK_EDITIONS: BookEdition[] = ["ap", "if"];
export const EDITION_BN: Record<BookEdition, string> = { ap: "আধুনিক প্রকাশনী", if: "ইসলামিক ফাউন্ডেশন" };
/** The books whose Bengali carries these numbers. */
export const BOOK_COLLECTIONS = ["bukhari", "muslim"] as const;
export type BookCollection = (typeof BOOK_COLLECTIONS)[number];

/** A record's number in a printed book, and which part of that book's hadith it is ("শেষাংশ"), if the source says. */
export type BookNum = { e: BookEdition; n: number; p?: string };

/** The app's lookup file, /data/books/{collection}.json: edition → number → refs. */
export type BookIndex = Partial<Record<BookEdition, Record<string, string[]>>>;

/** A record a book number leads to. */
export type BookHit = { collection: BookCollection; ref: string; part: string | null };

/** "৩৫১০, ৩৫১১", "১৮১৩–১৮১৫" for a run of three or more. */
function numbers(list: BookNum[]): string {
  const out: string[] = [];
  for (let i = 0; i < list.length; ) {
    let j = i;
    while (j + 1 < list.length && list[j + 1].n === list[j].n + 1 && !list[j].p && !list[j + 1].p) j++;
    if (j - i >= 2) out.push(`${bn(list[i].n)}–${bn(list[j].n)}`);
    else for (let k = i; k <= j; k++) out.push(list[k].p ? `${bn(list[k].n)} (${list[k].p})` : bn(list[k].n));
    i = j + 1;
  }
  return out.join(", ");
}

/** "আধুনিক প্রকাশনী ৬৯৫ · ইসলামিক ফাউন্ডেশন ৭০২", or null when the record has none. */
export function bookNumbersLine(list: BookNum[] | null | undefined): string | null {
  if (!list?.length) return null;
  const parts: string[] = [];
  for (const e of BOOK_EDITIONS) {
    const mine = list.filter((x) => x.e === e);
    const seen = new Set<string>();
    const unique = mine.filter((x) => {
      const k = `${x.n}:${x.p ?? ""}`;
      return seen.has(k) ? false : (seen.add(k), true);
    });
    if (unique.length) parts.push(`${EDITION_BN[e]} ${numbers(unique)}`);
  }
  return parts.join(" · ") || null;
}

export type BookQuery = { collection: BookCollection | null; edition: BookEdition; num: number };

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
/** Bengali letters folded the way people mix them up: ী/ি, ূ/ু, য/জ, ষ/শ/স. */
const fold = (s: string) =>
  s
    .replace(/ী/g, "ি")
    .replace(/ূ/g, "ু")
    .replace(/[ঈ]/g, "ই")
    .replace(/[ঊ]/g, "উ")
    .replace(/য(?!়)/g, "জ")
    .replace(/[শষ]/g, "স");

const COLLECTION_WORDS: [BookCollection, RegExp][] = [
  ["bukhari", /^(?:বুখারি|বোখারি|বুখারির|বুখারিতে|bukhari|bukhary|bokhari)$/],
  ["muslim", /^(?:মুসলিম|মুসলিমের|মুসলিমে|muslim)$/],
];
/** Book names, longest first; matched on the folded, space-separated query. */
const EDITION_WORDS: [BookEdition, RegExp][] = [
  ["ap", /(?:^| )(?:আধুনিক(?: ?প্রকাসনি| ?প্রকাসন(?:ির)?)?|আপ্র|আ প্র|adhunik(?: ?prokashoni| ?prokashani)?)(?= |$)/],
  ["if", /(?:^| )(?:ইফাবা|ইফা|ই ফা(?: বা)?|ইসলামি?ক? ?ফাউন্ডেসন(?: বাংলাদেস)?|ইসলামি?ক? ?ফাউন্ডেসনের|islamic ?foundation|ifa|ifb)(?= |$)/],
];
/** Short Latin abbreviations count only next to a book's name ("bukhari ap 695"), never alone ("what if 5"). */
const LATIN_EDITION: [BookEdition, RegExp][] = [
  ["ap", /(?:^| )ap(?= |$)/],
  ["if", /(?:^| )if(?= |$)/],
];
const FILLERS = /^(?:সহিহ|সাহিহ|sahih|sahi|সরিফ|sharif|shareef|হাদিস|হাদিসঃ|হাদিছ|hadith|hadis|নং|নম্বর|নাম্বার|নম্বরঃ|no|number|হা|হাঃ|প্রকাসনি|প্রকাসনির|এর|বই|বইয়ের|বইয়ে|book)$/;

/** "বুখারী আধুনিক ৬৯৫", "মুসলিম (ইফা) ১২২৫", "Bukhari IF 2500" → what to look up; null for anything else. */
export function parseBookQuery(q: string): BookQuery | null {
  let s = fold(q.normalize("NFC").toLowerCase())
    .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
    .replace(/(\S)[.।](?=\S)/g, "$1") // আ.প্র., ই.ফা.বা. → আপ্র, ইফাবা
    .replace(/[()[\]{},:;ঃ\-–—#/"'“”‘’.।!?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s || s.length > 80) return null;
  let edition: BookEdition | null = null;
  for (const [e, re] of EDITION_WORDS) {
    const m = re.exec(s);
    if (m) {
      edition = e;
      s = (s.slice(0, m.index) + " " + s.slice(m.index + m[0].length)).trim();
      break;
    }
  }
  let collection: BookCollection | null = null;
  const rest: string[] = [];
  let num: number | null = null;
  for (const w of s.split(" ")) {
    if (!w) continue;
    const c = COLLECTION_WORDS.find(([, re]) => re.test(w));
    if (c && !collection) collection = c[0];
    else if (/^\d{1,4}$/.test(w) && num === null) num = Number(w);
    else rest.push(w);
  }
  if (!edition && collection) {
    const left = rest.join(" ");
    for (const [e, re] of LATIN_EDITION) {
      const m = re.exec(left);
      if (m) {
        edition = e;
        rest.splice(0, rest.length, ...(left.slice(0, m.index) + " " + left.slice(m.index + m[0].length)).trim().split(" ").filter(Boolean));
        break;
      }
    }
  }
  if (!edition || num === null || num < 1) return null;
  if (!rest.every((w) => FILLERS.test(w))) return null;
  return { collection, edition, num };
}

/** Records a book number leads to, from the app's lookup files (one per collection). */
export function lookupBookIndex(index: Partial<Record<BookCollection, BookIndex>>, q: BookQuery): BookHit[] {
  const out: BookHit[] = [];
  for (const c of q.collection ? [q.collection] : BOOK_COLLECTIONS) {
    for (const entry of index[c]?.[q.edition]?.[String(q.num)] ?? []) {
      // "739" or "484|প্রথমাংশ"
      const bar = entry.indexOf("|");
      out.push({ collection: c, ref: bar < 0 ? entry : entry.slice(0, bar), part: bar < 0 ? null : entry.slice(bar + 1) });
    }
  }
  return out;
}

/** "সহীহ বুখারী, আধুনিক প্রকাশনী ৬৯৫" (for messages). */
export function bookQueryLabel(q: BookQuery, collectionName?: string): string {
  return `${collectionName ? `${collectionName}, ` : ""}${EDITION_BN[q.edition]} ${bn(q.num)}`;
}
