/**
 * A search that forgives spelling (search ১১), the same in both builds.
 *
 * Typed Bengali slips in ways the texts don't: ী/ি, ূ/ু, ৃ/রি, ড়/র, য/জ, শ/ষ/স, ন/ণ, ং/ঙ, ৎ/ত, ো/ু, a
 * হসন্ত or a joined letter typed apart, a য-ফলা or ব-ফলা left out, a letter doubled or not, Bengali or
 * English digits. slipKey() writes a word the way all its slips write it, and the collection's own words
 * (scripts/data/search-vocab.ts: every word of the texts searched, with how often it occurs) are looked up
 * by that key. So the search only ever looks for words the texts really have; nothing is rewritten.
 *
 * The exact search (search-shared.ts) runs first and its results always come first. Only when it finds
 * almost nothing does the search try nearQueries(): each word also by the collection's words with its key,
 * and a word the collection never uses also by its words one or two letters away, or split in two where
 * a space was left out ("কাছাকাছি মিল"). A long text, pasted to check it, is matched word by word
 * (pasteWords, search-shared.ts coverText): how much of it each record holds — never a verdict on it.
 */
import { bn } from "./bn";
import { foldBn, splitQuery, variantsFor, type Script } from "./search-shared";

// ───────────────────────────── words and keys ─────────────────────────────

const WORD_SEP = /[^\p{L}\p{M}\p{Nd}]+/u;

/** The words of a text as the search's vocabulary counts them: lowercased, the joiners folded away. */
export function textTokens(text: string): string[] {
  return foldBn(text.normalize("NFC"))
    .toLowerCase()
    .split(WORD_SEP)
    .filter((t) => t && !/^\p{M}/u.test(t));
}

const BN = /[ঀ-৿]/;
const ONE_OF: Record<string, string> = {
  "ী": "ি", "ূ": "ু", "ঈ": "ই", "ঊ": "উ", "য": "জ", "শ": "স", "ষ": "স", "ছ": "স", "ণ": "ন", "ঙ": "ং", "ৎ": "ত",
  "ো": "ু", "ও": "উ", "ঁ": "", "ঃ": "",
};
const ONE_OF_RE = /[ীূঈঊযশষছণঙৎোওঁঃ]/g;

/**
 * A word as all its common slips write it: "নামায", "নামাজ" → "নামাজ"; "পড়া", "পরা" → "পরা"; "শির্ক",
 * "শিরক" → "সিরক"; "ছদকা", "সদকা" → "সদকা"; "সময়", "সময" → "সমজ"; "আল্লাহ", "আলাহ" → "আলাহ"; "৬৯৫", "695" → "695". English:
 * lowercased, doubled letters once.
 * For looking words up only: never shown.
 */
export function slipKey(word: string): string {
  let s = foldBn(word.normalize("NFC")).toLowerCase().replace(/['‘’ʼ`\-]/g, "");
  if (!BN.test(s)) return s.replace(/([a-z])\1+/g, "$1");
  s = s
    .replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
    .replace(/ক্ষ/g, "খ")
    .replace(/[ঋৃ]/g, "রি")
    .replace(/[ডঢ]়/g, "র")
    .replace(/য়/g, "য") // য় typed as য ("সময়", "সময")
    .replace(/্[যব]/g, "") // য-ফলা, ব-ফলা ("ব্যক্তি", "দ্বীন")
    .replace(/্/g, "") // joined letters, typed apart or in another order ("প্রথম", "পর্থম")
    .replace(ONE_OF_RE, (c) => ONE_OF[c])
    .replace(/([ক-হ])\1+/g, "$1"); // "আল্লাহ", "আলাহ"; "ধৈর্য্য", "ধৈর্য"
  return s;
}

/** Whether a and b are at most `max` letters apart (insert, delete, change). */
export function editWithin(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  if (a === b) return true;
  let prev = new Array<number>(b.length + 1);
  let cur = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let low = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
      cur[j] = v;
      if (v < low) low = v;
    }
    if (low > max) return false;
    [prev, cur] = [cur, prev];
  }
  return prev[b.length] <= max;
}

// ───────────────────────────── the collection's words ─────────────────────────────

/** [word, how often it occurs], as scripts/data/search-vocab.ts lists them. */
export type VocabRows = [string, number][];

/**
 * How far a word the collection doesn't have may be from one it has: none for short words. Bengali counts
 * its vowel signs as letters, so its words are longer for the same sound.
 */
const nearMax = (key: string) => (BN.test(key) ? (key.length >= 7 ? 2 : key.length >= 4 ? 1 : 0) : key.length >= 9 ? 2 : key.length >= 4 ? 1 : 0);

/** One script's words, by how they are written and by their key. */
export class Vocab {
  private count = new Map<string, number>();
  private byKey = new Map<string, string[]>();
  private keyCount = new Map<string, number>();
  private keysByLength: string[][] | null = null;

  constructor(rows: VocabRows = []) {
    this.add(rows, 0, rows.length);
    this.done();
  }

  /**
   * The same, a slice at a time with `pause()` between (the app: the screen stays responsive on a slow
   * phone while some 70,000 words are read).
   */
  static async build(rows: VocabRows, pause: () => Promise<boolean>, slice = 4000): Promise<Vocab | null> {
    const v = new Vocab();
    for (let i = 0; i < rows.length; i += slice) {
      v.add(rows, i, Math.min(rows.length, i + slice));
      if (!(await pause())) return null;
    }
    v.done();
    return v;
  }

  private add(rows: VocabRows, from: number, to: number) {
    for (let i = from; i < to; i++) {
      const [t, n] = rows[i] ?? [];
      if (typeof t !== "string" || !t || typeof n !== "number") continue;
      this.count.set(t, (this.count.get(t) ?? 0) + n);
      const k = slipKey(t);
      if (!k) continue;
      const list = this.byKey.get(k);
      if (list) list.push(t);
      else this.byKey.set(k, [t]);
      this.keyCount.set(k, (this.keyCount.get(k) ?? 0) + n);
    }
  }

  private done() {
    for (const list of this.byKey.values()) if (list.length > 1) list.sort((a, b) => (this.count.get(b) ?? 0) - (this.count.get(a) ?? 0));
  }

  get size(): number {
    return this.count.size;
  }

  /** How often the texts use this very word. */
  uses(word: string): number {
    return this.count.get(word) ?? 0;
  }

  /** How often the texts use a word with this word's key. */
  usesKey(word: string): number {
    return this.keyCount.get(slipKey(word)) ?? 0;
  }

  /** The collection's words with this word's key, most used first: its spellings, slips aside. */
  slipForms(word: string, limit = 8): string[] {
    return (this.byKey.get(slipKey(word)) ?? []).slice(0, limit);
  }

  /**
   * The collection's words one letter from this word's key (two for long words), the nearest first, then
   * the most used: for a word the collection doesn't have. Nothing for words of three letters or fewer.
   */
  nearForms(word: string, limit = 8): string[] {
    const k = slipKey(word);
    const max = nearMax(k);
    if (!max) return [];
    if (!this.keysByLength) {
      this.keysByLength = [];
      for (const key of this.byKey.keys()) (this.keysByLength[key.length] ??= []).push(key);
    }
    const found: [string, number, number][] = [];
    for (let len = k.length - max; len <= k.length + max; len++) {
      for (const key of this.keysByLength[len] ?? []) {
        // a slip seldom changes the first letter ("kurbani" is not "turban")
        if (key !== k && key[0] === k[0] && editWithin(k, key, max))
          found.push([key, max > 1 && !editWithin(k, key, 1) ? 2 : 1, this.keyCount.get(key) ?? 0]);
      }
    }
    // a word one letter away before a more usual one two letters away
    found.sort((a, b) => a[1] - b[1] || b[2] - a[2]);
    const out: string[] = [];
    for (const [key] of found) {
      for (const t of this.byKey.get(key)!) {
        out.push(t);
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  /**
   * A long word typed without its space ("জান্নাতুলফেরদাউস"): the two words of the collection it is made
   * of, or null. Each part at least three letters, so a word with a slip is not cut into small words.
   */
  split(word: string): [string, string] | null {
    const k = slipKey(word);
    if (k.length < 6 || this.byKey.has(k)) return null;
    let best: [string, string] | null = null;
    let bestUse = 0;
    for (let i = 3; i <= k.length - 3; i++) {
      const a = this.byKey.get(k.slice(0, i));
      const b = this.byKey.get(k.slice(i));
      if (!a || !b) continue;
      const use = Math.min(this.keyCount.get(k.slice(0, i)) ?? 0, this.keyCount.get(k.slice(i)) ?? 0);
      if (use > bestUse) {
        bestUse = use;
        best = [a[0], b[0]];
      }
    }
    return best;
  }

  /** Two words typed apart that the collection writes as one ("পিতা মাতা" → "পিতামাতা"), or null. */
  join(a: string, b: string): string | null {
    return this.byKey.get(slipKey(a) + slipKey(b))?.[0] ?? null;
  }
}

// ───────────────────────────── the near search ─────────────────────────────

/** Fewer exact results than this, and the search also tries near spellings ("কাছাকাছি মিল"). */
export const FEW = 5;

/** A way to read the query with near spellings: each word with its forms, and the words to suggest. */
export type NearQuery = { terms: string[][]; words: string[] };

/**
 * The query read with near spellings, or none when no word has any (Arabic, or every word is the
 * collection's own and has no other spelling). Each word keeps its exact forms (search-shared.ts
 * variantsFor) and adds the collection's words with its key; a word the collection never uses also adds
 * its words a letter or two away, or is split in two where a space was left out. Two words typed apart
 * that the collection writes as one give a second reading.
 */
export function nearQueries(q: string, script: Script, vocab: Vocab | null): NearQuery[] {
  if (script === "ar" || !vocab) return [];
  const words = splitQuery(q, script).map((w) => w.word);
  if (!words.length) return [];
  const terms: string[][] = [];
  const shown: string[] = [];
  let changed = false;
  for (const w of words) {
    const exact = variantsFor(w);
    const typed = Math.max(vocab.uses(w), ...exact.map((f) => vocab.uses(f)));
    const known = typed > 0;
    // a word the texts use keeps to its own spellings, unless another is far more usual ("পরা" → "পড়া")
    const slips = vocab.slipForms(w).filter((f) => !exact.includes(f) && (!known || vocab.uses(f) >= typed * 5));
    const near = known || slips.length ? [] : vocab.nearForms(w);
    const parts = !known && !slips.length && !near.length ? vocab.split(w) : null;
    if (parts) {
      changed = true;
      for (const p of parts) {
        terms.push([...new Set([p, ...vocab.slipForms(p)])]);
        shown.push(p);
      }
      continue;
    }
    // each spelling found with its own variants ("সদকা" → সাদাকা, সাদকা…)
    const forms = [...new Set([...exact, ...[...slips, ...near].flatMap((f) => variantsFor(f))])];
    if (forms.length > exact.length) changed = true;
    terms.push(forms);
    // the word to suggest: the typed one, unless the texts use another spelling of it more
    shown.push(slips[0] && vocab.uses(slips[0]) > typed ? slips[0] : known ? w : (near[0] ?? w));
  }
  const out: NearQuery[] = changed ? [{ terms, words: shown }] : [];
  // "পিতা মাতা": the collection's one word for two typed apart
  for (let i = 0; i + 1 < words.length; i++) {
    const joined = vocab.join(words[i], words[i + 1]);
    if (!joined) continue;
    const t = [...terms.slice(0, i), [...new Set([joined, ...vocab.slipForms(joined)])], ...terms.slice(i + 2)];
    out.push({ terms: t, words: [...shown.slice(0, i), joined, ...shown.slice(i + 2)] });
    break;
  }
  return out.filter((n) => n.terms.length && n.terms.every((t) => t.length));
}

// ───────────────────────────── a pasted text ─────────────────────────────

/** From this many words a query is a text to check, matched word by word, not a search for all its words. */
export const PASTE_WORDS = 7;
/** How much of a pasted text a record must hold to be shown, and to count as the same text. */
export const PASTE_SHOW = 0.4;
export const PASTE_STRONG = 0.8;
/**
 * The longest query, in letters: a pasted text is checked from its start up to this. The web's search is a
 * GET form, the query in the address: a Bengali letter is about nine bytes there, and 600 of them stay
 * under the 8 KB a server's request line commonly allows (a longer one is refused before the page). Both
 * builds' boxes take no more (maxLength), and the page says when a text was this long.
 */
export const PASTE_MAX = 600;

/** All the query's words, as many as there are (splitQuery keeps the first 8). */
function allWords(q: string, script: Script): string[] {
  return splitQuery(q.replace(/\s+/g, " "), script, Infinity).map((w) => w.word);
}

/** Whether the query is a text to check ("লেখাটি মিলিয়ে দেখা"). */
export function isPaste(q: string, script: Script): boolean {
  return allWords(q, script).length >= PASTE_WORDS;
}

/** A word of a pasted text: the forms it is found by, and how much it tells (rare words more than common ones). */
export type PasteWord = { word: string; forms: string[]; weight: number };

/**
 * A pasted text's words, each once, in order: numbers left out (a citation's "৫২৭" is not the text).
 * A word the collection never uses is also found by its spellings and its near words.
 */
export function pasteWords(q: string, script: Script, vocab: Vocab | null): PasteWord[] {
  const seen = new Set<string>();
  const out: PasteWord[] = [];
  for (const w of allWords(q, script)) {
    if (/^[\d০-৯]+$/.test(w)) continue;
    const key = script === "ar" ? w : slipKey(w);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    let forms = script === "ar" ? [w] : variantsFor(w);
    let use = 0;
    if (vocab && script !== "ar") {
      use = forms.reduce((n, f) => n + vocab.uses(f), 0);
      if (!use) {
        const more = vocab.slipForms(w);
        const near = more.length ? [] : vocab.nearForms(w, 4);
        forms = [...new Set([...forms, ...more, ...near])];
        use = vocab.usesKey(w) + near.reduce((n, f) => n + vocab.uses(f), 0);
      }
    }
    // a word every text has tells little; a word the collection doesn't have counts in full (it is missing)
    out.push({ word: w, forms, weight: 1 / (1 + Math.log10(1 + use)) });
  }
  return out;
}

/** The pasted words that pick out texts best: rare ones the collection has, at most `n`. */
export function pasteAnchors(words: PasteWord[], vocab: Vocab | null, n = 8): PasteWord[] {
  const usable = words.filter((w) => w.word.length >= 3 && (!vocab || w.forms.some((f) => vocab.uses(f) > 0)));
  return [...usable].sort((a, b) => b.weight - a.weight).slice(0, n);
}

/** The longest stretch of a record a pasted text is looked for in: a little more than its own length. */
export const pasteSpan = (q: string) => Math.max(160, Math.round(q.replace(/\s+/g, " ").trim().length * 1.5));

/** How many of the anchors a text must have to be looked at closely. */
export const anchorsNeeded = (anchors: number) => Math.min(2, anchors);

/** A share in whole fives, rounded down: 0.78 is 75, never "about 80" for less than 0.8. */
export const shareFives = (share: number) => Math.max(0, Math.min(100, Math.floor(share * 20 + 1e-9) * 5));

/** "প্রায় ৭৫%": a share in fives, rounded down, for the reader. */
export function shareLabel(share: number): string {
  return bn(shareFives(share));
}

/**
 * Whether a record holds (nearly) all of a pasted text: its label (shareLabel) is ৮০ or more. The same
 * test for the note above the list and each row's words, so they never disagree.
 */
export const pasteStrong = (share: number) => shareFives(share) >= PASTE_STRONG * 100;
