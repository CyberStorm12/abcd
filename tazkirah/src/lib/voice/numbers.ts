/**
 * Numbers as said (voice control): in digits of either script ("২৫৫", "255"), in Bengali words ("দুইশো পঞ্চান্ন",
 * "বারোশো পঁচিশ", "এক হাজার দুইশো পঁচিশ", "দেড়শো"), as ordinals ("ত্রিশতম", "১৩তম", "৩য়", "তেরো নম্বর",
 * "প্রথম"), and in English ("two hundred fifty five", "two fifty five", "thirtieth", "30th"). The words are read
 * by their folded keys (normalize.ts), so the usual spellings of each (পনেরো/পনের, ত্রিশ/তিরিশ, উনিশ/ঊনিশ)
 * are all one.
 *
 * Pure: understand.ts reads the numbers of what was heard through numbersIn().
 */
import { foldWord, heardWords } from "./normalize";

/** A number found among the words: its value, the words it took (`end` not included), and whether it was said as an ordinal or with "নম্বর". */
export type NumberSpan = { value: number; start: number; end: number; ordinal: boolean };

/** Bengali 0–100, with the spellings people and the recognizer use. */
const BN_WORDS: [number, string][] = [
  [0, "শূন্য শুন্য"],
  [1, "এক"],
  [2, "দুই দু দুয়ে"],
  [3, "তিন"],
  [4, "চার"],
  [5, "পাঁচ পাচ"],
  [6, "ছয় ছ ছয়"],
  [7, "সাত"],
  [8, "আট"],
  [9, "নয় নও"],
  [10, "দশ"],
  [11, "এগারো এগার"],
  [12, "বারো"],
  [13, "তেরো তের"],
  [14, "চৌদ্দ চোদ্দ চৌদ্দো"],
  [15, "পনেরো পনের"],
  [16, "ষোলো ষোল শোল"],
  [17, "সতেরো সতের"],
  [18, "আঠারো আঠার"],
  [19, "উনিশ ঊনিশ"],
  [20, "বিশ কুড়ি"],
  [21, "একুশ"],
  [22, "বাইশ"],
  [23, "তেইশ"],
  [24, "চব্বিশ"],
  [25, "পঁচিশ পচিশ"],
  [26, "ছাব্বিশ"],
  [27, "সাতাশ"],
  [28, "আটাশ"],
  [29, "ঊনত্রিশ উনত্রিশ উনতিরিশ"],
  [30, "ত্রিশ তিরিশ"],
  [31, "একত্রিশ"],
  [32, "বত্রিশ"],
  [33, "তেত্রিশ তেতিরিশ"],
  [34, "চৌত্রিশ চোত্রিশ"],
  [35, "পঁয়ত্রিশ পয়ত্রিশ"],
  [36, "ছত্রিশ"],
  [37, "সাঁইত্রিশ সাইত্রিশ"],
  [38, "আটত্রিশ"],
  [39, "ঊনচল্লিশ উনচল্লিশ"],
  [40, "চল্লিশ"],
  [41, "একচল্লিশ"],
  [42, "বিয়াল্লিশ বেয়াল্লিশ"],
  [43, "তেতাল্লিশ"],
  [44, "চুয়াল্লিশ চৌয়াল্লিশ"],
  [45, "পঁয়তাল্লিশ পয়তাল্লিশ"],
  [46, "ছেচল্লিশ ছেচল্লিশ"],
  [47, "সাতচল্লিশ"],
  [48, "আটচল্লিশ"],
  [49, "ঊনপঞ্চাশ উনপঞ্চাশ"],
  [50, "পঞ্চাশ"],
  [51, "একান্ন"],
  [52, "বাহান্ন বায়ান্ন"],
  [53, "তিপ্পান্ন তেপ্পান্ন"],
  [54, "চুয়ান্ন"],
  [55, "পঞ্চান্ন"],
  [56, "ছাপ্পান্ন"],
  [57, "সাতান্ন"],
  [58, "আটান্ন"],
  [59, "ঊনষাট উনষাট"],
  [60, "ষাট"],
  [61, "একষট্টি"],
  [62, "বাষট্টি"],
  [63, "তেষট্টি"],
  [64, "চৌষট্টি"],
  [65, "পঁয়ষট্টি পয়ষট্টি"],
  [66, "ছেষট্টি"],
  [67, "সাতষট্টি"],
  [68, "আটষট্টি"],
  [69, "ঊনসত্তর উনসত্তর"],
  [70, "সত্তর"],
  [71, "একাত্তর"],
  [72, "বাহাত্তর বায়াত্তর"],
  [73, "তিয়াত্তর তেয়াত্তর"],
  [74, "চুয়াত্তর"],
  [75, "পঁচাত্তর পচাত্তর"],
  [76, "ছিয়াত্তর"],
  [77, "সাতাত্তর"],
  [78, "আটাত্তর"],
  [79, "ঊনআশি উনআশি উনাশি"],
  [80, "আশি"],
  [81, "একাশি"],
  [82, "বিরাশি"],
  [83, "তিরাশি"],
  [84, "চুরাশি"],
  [85, "পঁচাশি পচাশি"],
  [86, "ছিয়াশি"],
  [87, "সাতাশি"],
  [88, "অষ্টাশি আটাশি"],
  [89, "ঊননব্বই উননব্বই"],
  [90, "নব্বই"],
  [91, "একানব্বই"],
  [92, "বিরানব্বই"],
  [93, "তিরানব্বই"],
  [94, "চুরানব্বই"],
  [95, "পঁচানব্বই পচানব্বই"],
  [96, "ছিয়ানব্বই"],
  [97, "সাতানব্বই"],
  [98, "আটানব্বই"],
  [99, "নিরানব্বই"],
  [100, "একশো একশ একশত"],
];

/** Bengali ordinals said as words; any number also takes "তম" ("ত্রিশতম", "তেরোতম"). */
const BN_ORDINALS: [number, string][] = [
  [1, "প্রথম"],
  [2, "দ্বিতীয়"],
  [3, "তৃতীয়"],
  [4, "চতুর্থ"],
  [5, "পঞ্চম"],
  [6, "ষষ্ঠ"],
  [7, "সপ্তম"],
  [8, "অষ্টম"],
  [9, "নবম"],
  [10, "দশম"],
  [11, "একাদশ"],
  [12, "দ্বাদশ"],
  [13, "ত্রয়োদশ"],
  [14, "চতুর্দশ"],
  [15, "পঞ্চদশ"],
  [16, "ষোড়শ"],
  [17, "সপ্তদশ"],
  [18, "অষ্টাদশ"],
  [19, "ঊনবিংশ উনবিংশ"],
  [20, "বিংশ"],
  [30, "ত্রিংশ"],
];

const EN_WORDS: [number, string][] = [
  [0, "zero"], [1, "one"], [2, "two"], [3, "three"], [4, "four"], [5, "five"], [6, "six"], [7, "seven"], [8, "eight"], [9, "nine"],
  [10, "ten"], [11, "eleven"], [12, "twelve"], [13, "thirteen"], [14, "fourteen"], [15, "fifteen"], [16, "sixteen"],
  [17, "seventeen"], [18, "eighteen"], [19, "nineteen"], [20, "twenty"], [30, "thirty"], [40, "forty fourty"], [50, "fifty"],
  [60, "sixty"], [70, "seventy"], [80, "eighty"], [90, "ninety"],
];
const EN_ORDINALS: [number, string][] = [
  [1, "first"], [2, "second"], [3, "third"], [4, "fourth"], [5, "fifth"], [6, "sixth"], [7, "seventh"], [8, "eighth"], [9, "ninth"],
  [10, "tenth"], [11, "eleventh"], [12, "twelfth"], [13, "thirteenth"], [14, "fourteenth"], [15, "fifteenth"], [16, "sixteenth"],
  [17, "seventeenth"], [18, "eighteenth"], [19, "nineteenth"], [20, "twentieth"], [30, "thirtieth"], [40, "fortieth"],
  [50, "fiftieth"], [60, "sixtieth"], [70, "seventieth"], [80, "eightieth"], [90, "ninetieth"], [100, "hundredth"],
];

const table = (rows: [number, string][]) => {
  const m = new Map<string, number>();
  for (const [n, forms] of rows) for (const f of forms.split(" ")) m.set(foldWord(f.normalize("NFC").toLowerCase()), n);
  return m;
};
const keysOf = (forms: string) => new Set(forms.split(" ").map((f) => foldWord(f.normalize("NFC").toLowerCase())));

const SMALL = new Map([...table(BN_WORDS), ...table(EN_WORDS)]);
const ORDINAL = new Map([...table(BN_ORDINALS), ...table(EN_ORDINALS)]);
/** দেড় 1½, আড়াই 2½: only before শো or হাজার ("দেড়শো" 150, "আড়াই হাজার" 2500). */
const HALVES = table([
  [1.5, "দেড়"],
  [2.5, "আড়াই"],
]);
/** "সাড়ে তিনশো": half more. */
const SARE = keysOf("সাড়ে সারে");
const HUNDRED = keysOf("শো শ শত শ' hundred");
const THOUSAND = keysOf("হাজার thousand");
const AND = keysOf("and");
/** Said before or after an English number ("a hundred", "one hundred and five"). */
const A = keysOf("a");
/** Words after a number that make it an ordinal or a numbered one ("৩০তম", "৩য়", "১৩ নম্বর", "30th"). */
const ORDINAL_AFTER = keysOf("তম ম য় র্থ ষ্ঠ th st nd rd নম্বর নম্বরের নাম্বার নাম্বারের নং no");
/** Classifiers a number word carries ("একটা", "দুটো", "তিনটি", "পাঁচখানা"). */
const CLASSIFIERS = ["টা", "টি", "টো", "টে", "খানা", "খানি", "জন"].map((c) => foldWord(c));

/** "একটু" (a little) reads like "এক" with the classifier "টো": it is no number. */
const LITTLE = foldWord("একটু");

/** A single word as a number below 100 (classifier and "তম" allowed): [value, ordinal]. */
function smallOf(key: string): [number, boolean] | null {
  if (/^\d+$/.test(key) || key === LITTLE) return null;
  const n = SMALL.get(key);
  if (n !== undefined) return [n, false];
  const o = ORDINAL.get(key);
  if (o !== undefined) return [o, true];
  for (const c of CLASSIFIERS) {
    if (key.length > c.length && key.endsWith(c)) {
      const v = SMALL.get(key.slice(0, -c.length));
      if (v !== undefined) return [v, false];
    }
  }
  const tom = foldWord("তম");
  if (key.length > tom.length && key.endsWith(tom)) {
    const v = SMALL.get(key.slice(0, -tom.length));
    if (v !== undefined) return [v, true];
  }
  return null;
}

/** A word that is a count joined to শো/শ/শত or হাজার ("দুইশো", "একশ", "বারোশো", "দেড়শো", "একহাজার"). */
function joinedOf(key: string): { value: number; unit: 100 | 1000 } | null {
  for (const [unit, ends] of [
    [1000, ["হাজার"]],
    [100, ["শো", "শত", "শ"]],
  ] as const) {
    for (const e of ends) {
      const k = foldWord(e);
      if (key.length <= k.length || !key.endsWith(k)) continue;
      const head = key.slice(0, -k.length);
      const v = SMALL.get(head) ?? HALVES.get(head);
      if (v !== undefined && v > 0) return { value: v * unit, unit };
    }
  }
  return null;
}

/**
 * The number that starts at word `i` of `keys` (the words' folded keys), read as far as it goes, or null.
 * "দুইশো পঞ্চান্ন" is one number, "তিন চার" is two (only the first is read here).
 */
export function readNumberAt(keys: readonly string[], i: number): NumberSpan | null {
  const at = (j: number) => keys[j] ?? "";
  let j = i;
  let total = 0; // thousands and hundreds so far
  let small: number | null = null; // the last count below 100, waiting for শো/হাজার or the end
  let ordinal = false;
  let unitSeen: 0 | 100 | 1000 = 0; // the smallest unit said so far
  let found = false; // whether any number word was read
  // a digit number stands by itself ("২৫৫"), then its ordinal word if any
  if (/^\d{1,6}$/.test(at(j))) {
    const value = Number(at(j));
    j++;
    if (ORDINAL_AFTER.has(at(j))) {
      ordinal = true;
      j++;
    } else if (CLASSIFIERS.includes(at(j))) j++; // "৩ টা"
    return { value, start: i, end: j, ordinal };
  }
  if (A.has(at(j)) && (HUNDRED.has(at(j + 1)) || THOUSAND.has(at(j + 1)))) {
    small = 1;
    found = true;
    j++;
  }
  for (; j < keys.length; j++) {
    const k = at(j);
    if (SARE.has(k)) {
      // "সাড়ে তিনশো", "সাড়ে তিন হাজার": the count and half of the unit after it
      const next = joinedOf(at(j + 1));
      const n2 = SMALL.get(at(j + 1));
      if (next && small === null) {
        const half = next.unit / 2;
        if (unitSeen && next.unit >= unitSeen) break;
        total += next.value + half;
        unitSeen = next.unit;
        found = true;
        j++;
        continue;
      }
      if (n2 !== undefined && (HUNDRED.has(at(j + 2)) || THOUSAND.has(at(j + 2))) && small === null) {
        const unit = HUNDRED.has(at(j + 2)) ? 100 : 1000;
        if (unitSeen && unit >= unitSeen) break;
        total += (n2 + 0.5) * unit;
        unitSeen = unit;
        found = true;
        j += 2;
        continue;
      }
      break;
    }
    const joined = joinedOf(k);
    if (joined) {
      if (small !== null || (unitSeen && joined.unit >= unitSeen)) break;
      total += joined.value;
      unitSeen = joined.unit;
      found = true;
      continue;
    }
    const half = HALVES.get(k);
    if (half !== undefined) {
      const unitWord = at(j + 1);
      const unit = HUNDRED.has(unitWord) ? 100 : THOUSAND.has(unitWord) ? 1000 : 0;
      if (!unit || small !== null || (unitSeen && unit >= unitSeen)) break;
      total += half * unit;
      unitSeen = unit;
      found = true;
      j++;
      continue;
    }
    if (HUNDRED.has(k) || THOUSAND.has(k)) {
      const unit = HUNDRED.has(k) ? 100 : 1000;
      if (small === null || (unitSeen && unit >= unitSeen)) break;
      total += small * unit;
      small = null;
      unitSeen = unit;
      continue;
    }
    if (AND.has(k) && found && small === null && unitSeen && smallOf(at(j + 1))) continue; // "two hundred and five"
    const s = smallOf(k);
    if (s) {
      const [v, ord] = s;
      if (small !== null) {
        // "fifty five", "twenty first": tens then a unit, in English
        if (small >= 20 && small % 10 === 0 && v >= 1 && v <= 9 && /^[a-z]+$/.test(k)) {
          small += v;
          ordinal = ord;
          if (ord) {
            j++;
            break;
          }
          continue;
        }
        // "two fifty five" (255): a count of hundreds then the rest, in English
        if (!unitSeen && small >= 1 && small <= 9 && v >= 10 && /^[a-z]+$/.test(k) && /^[a-z]+$/.test(at(j - 1))) {
          total += small * 100;
          unitSeen = 100;
          small = v;
          ordinal = ord;
          continue;
        }
        break;
      }
      small = v;
      found = true;
      if (ord) {
        ordinal = true;
        j++;
        break;
      }
      continue;
    }
    break;
  }
  if (!found) return null;
  const value = total + (small ?? 0);
  if (!Number.isInteger(value)) return null;
  if (!ordinal && ORDINAL_AFTER.has(at(j))) {
    ordinal = true;
    j++;
  }
  return { value, start: i, end: j, ordinal };
}

/** Every number among the words (their folded keys), left to right, none overlapping. */
export function numbersIn(keys: readonly string[]): NumberSpan[] {
  const out: NumberSpan[] = [];
  for (let i = 0; i < keys.length; ) {
    const n = readNumberAt(keys, i);
    if (n) {
      out.push(n);
      i = n.end;
    } else i++;
  }
  return out;
}

/** A whole text read as one number ("দুইশো পঞ্চান্ন" → 255, "৩০তম" → 30), or null when it is not just a number. */
export function parseNumber(text: string): number | null {
  const keys = heardWords(text).words.map((w) => w.key);
  if (!keys.length) return null;
  const n = readNumberAt(keys, 0);
  return n && n.end === keys.length ? n.value : null;
}
