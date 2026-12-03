/**
 * What was heard, cleaned for matching (voice control: understand.ts and its helpers). The phone's recognizer
 * writes one word many ways ("সূরা ইয়াসিন শোনাও" comes back as "সুরা ইয়াসীন শুনাও"), and people say the
 * Arabic names in many ways (যোহর, জোহর, যুহর), so every word also gets a folded key that writes those ways
 * alike. Only matching uses the keys: a search or a topic keeps the words as they were said.
 *
 * Pure and quick: no I/O, nothing kept between calls.
 */
import { fromBnDigits } from "@/lib/bn";
import { foldBn } from "@/lib/search-shared";

/** One word of what was heard. */
export type Word = {
  /** As said (NFC, joiners removed), for queries and topics. */
  raw: string;
  /** Lowercased, Bengali digits as ASCII: for numbers and exact words. */
  norm: string;
  /** Folded: the spelling noise absorbed, for comparing (never shown). */
  key: string;
};

/** What was heard, as words; `asked`: it ended in a question mark (the recognizer adds one now and then). */
export type Heard = { words: Word[]; asked: boolean };

const BENGALI = /[ঀ-৿]/;

/**
 * The words of a text. Punctuation (। ? ! , . " ' - : ; …) separates words, except an apostrophe inside a word
 * ("দু'আ", "qur'an" are one word) and a colon between two numbers ("২:২৫৫" keeps its ":" as a word of its own).
 * A number written against letters is split from them ("৩০তম" → "৩০" "তম", "30th" → "30" "th").
 */
export function heardWords(text: string): Heard {
  let s = foldBn(String(text ?? "").normalize("NFC"));
  const asked = /[?？]/.test(s);
  s = s
    .replace(/(\p{Nd}),(?=\p{Nd}{3}(?!\p{Nd}))/gu, "$1") // 1,225 → 1225
    .replace(/(\p{Nd})\s*[:：]\s*(?=\p{Nd})/gu, "$1 : ") // ২:২৫৫ → ২ : ২৫৫
    .replace(/(?<=[\p{L}\p{M}])['’‘ʼ`](?=\p{L})/gu, "") // দু'আ → দুআ
    .replace(/(\p{Nd})(?=\p{L})/gu, "$1 ") // ৩০তম → ৩০ তম
    .replace(/([\p{L}\p{M}])(?=\p{Nd})/gu, "$1 "); // সূরা৩৬ → সূরা ৩৬
  const words: Word[] = [];
  for (const chunk of s.split(/[^\p{L}\p{M}\p{Nd}:]+/u)) {
    if (!chunk) continue;
    const parts = chunk === ":" ? [":"] : chunk.split(":").filter(Boolean);
    for (const raw of parts) {
      if (/^\p{M}+$/u.test(raw)) continue; // a stray vowel sign is no word
      const norm = fromBnDigits(raw).toLowerCase();
      words.push({ raw, norm, key: foldWord(norm) });
    }
  }
  return { words, asked };
}

/** A text's words as their folded keys, space-separated (the catalog's phrases are written in plain text). */
export function foldPhrase(text: string): string[] {
  return heardWords(text).words.map((w) => w.key);
}

/* ───────────────────────────── folding ───────────────────────────── */

/** Bengali letters that stand for one another in what the recognizer and people write. */
const BN_ONE_OF: Record<string, string> = {
  "ী": "ি", "ূ": "ু", "ঈ": "ই", "ঊ": "উ", "য": "জ", "শ": "স", "ষ": "স", "ছ": "স", "ণ": "ন", "ং": "ঙ", "ৎ": "ত",
  "ো": "ু", "ৌ": "ু", "ও": "উ", "ঁ": "", "ঃ": "",
};
const BN_ONE_OF_RE = /[ীূঈঊযশষছণংৎোৌওঁঃ]/g;

/**
 * A Bengali word as all its common spellings write it: ী/ি, ূ/ু, ঈ/ই, ঊ/উ, য/জ (but not য়), শ/ষ/ছ/স, ণ/ন,
 * ং/ঙ, ৎ/ত, ো/ৌ/ু, ও/উ alike; ঁ and ঃ dropped; ড় and ঢ় as র (পড়েছি = পরেছি, as many write it); ক্ষ as খ; ঋ
 * and ৃ as রি; য-ফলা and ব-ফলা dropped (ক্বাফ = কাফ); joined letters as if written apart or the হসন্ত left out
 * (তাহাজ্জুদ = তাহাজজুদ = তাহাজুদ); a doubled letter once; ইয় as য় (ইয়াসিন = য়াসীন). য় becomes one letter, so
 * a letter off counts once.
 */
function foldBengali(w: string): string {
  return w
    .replace(/\u09AF\u09BC/g, "\u09DF") // য় as one letter
    .replace(/[\u09A1\u09A2]\u09BC|[\u09DC\u09DD]/g, "\u09B0") // ড়, ঢ় as র
    .replace(/\u0995\u09CD\u09B7/g, "\u0996") // ক্ষ as খ
    .replace(/[\u098B\u09C3]/g, "\u09B0\u09BF") // ঋ, ৃ as রি
    .replace(/\u09CD[\u09AF\u09AC]/g, "") // য-ফলা, ব-ফলা
    .replace(/\u09CD/g, "") // the হসন্ত of joined letters
    .replace(/\u0987\u09DF/g, "\u09DF") // ইয় as য়
    .replace(BN_ONE_OF_RE, (c) => BN_ONE_OF[c])
    .replace(/([\u0995-\u09B9\u09DF])\1+/g, "$1"); // a doubled letter once
}

/**
 * An English (Latin) word the same way: accents and apostrophes dropped, ph/f, dh/z, q/k, ck/k, ee/i, oo/u,
 * ou/u, aw/au alike, a doubled letter once, an "h" after a final vowel dropped (surah = sura, fatihah =
 * fatiha, dhuhr = zuhr, adhkar = azkar).
 */
function foldLatin(w: string): string {
  return w
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’‘ʼ`-]/g, "")
    .replace(/ph/g, "f")
    .replace(/dh/g, "z")
    .replace(/q/g, "k")
    .replace(/ck/g, "k")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/ou/g, "u")
    .replace(/aw(?![aeiou])/g, "au")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/([aeiou])h$/, "$1");
}

/**
 * Words kept as they are: folded, they would read as another word the app knows ("আছি" folds like "আশি", 80).
 * Their unfolded letters (ছ) never stand in a folded key, so they match only themselves.
 */
const KEPT_APART = new Set(["আছি"]);

/** A word's folded key (lowercase and digits first: heardWords does that). */
export function foldWord(w: string): string {
  if (!w) return w;
  if (KEPT_APART.has(w)) return w;
  return BENGALI.test(w) ? foldBengali(w) : foldLatin(w);
}

/* ───────────────────────────── comparing ───────────────────────────── */

/** Letters in a key (a key's য় is one letter already). */
export const letters = (k: string) => k.length;

/**
 * The edit distance between two keys (a letter put in, left out or changed counts one), or `max + 1` as soon
 * as it is more than `max`.
 */
export function distance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = new Array<number>(b.length + 1);
  let cur = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
      cur[j] = v;
      if (v < low) low = v;
    }
    if (low > max) return max + 1;
    [prev, cur] = [cur, prev];
  }
  return prev[b.length] <= max ? prev[b.length] : max + 1;
}

/**
 * How many letters two words may be apart and still be one word: none under 5 letters, 1 from 5, 2 from 8. A
 * short word a letter off is another word ("গাড়ি" is not "ক্বারী", "pray" is not "play"); the folds above
 * already absorb the ways one short word is spelled.
 */
export function slack(a: string, b: string): number {
  const n = Math.min(letters(a), letters(b));
  return n >= 8 ? 2 : n >= 5 ? 1 : 0;
}

/**
 * Endings a word takes in Bengali (case, plural, the classifier, the particles: নামাজের, রিমাইন্ডারগুলো,
 * সময়টা, আসরেও) and in English (prayers, reminding), folded like the words.
 */
const ENDINGS = new Set(
  [
    ...["গুলোকে", "গুলোর", "গুলোতে", "গুলো", "গুলি", "গুলির", "দেরকে", "দের", "েরা", "য়ের", "য়ে", "য়েরটা", "ের", "এর", "েরটা", "েরটি"],
    ...["কে", "তে", "টি", "টা", "টার", "টির", "টাকে", "টাও", "টাই", "টো", "টুকু", "খানা", "রা", "র", "ে", "এ", "য়", "ও", "ই", "েই", "েও"],
  ].map((e) => foldBengali(e.normalize("NFC"))),
);
const EN_ENDINGS = ["s", "es", "ing", "ed", "d"];
/** The particles "also", "only": a two-letter word takes no particle here ("না" is not "নাও"). */
const PARTICLES = new Set(["উ", "ই", "েই", "েউ", "টাউ", "টাই"]);

/** A heard word less an ending it carries ("নামাজের" → "নামাজ" + "ের"). */
export type Stem = { stem: string; end: string };

/** Endings that follow a vowel only ("রোজার", "দোয়ায়"): "নাসর" is not "নাস" + র. */
const AFTER_VOWEL = new Set(["র", "য়", "য়ে", "য়ের", "য়েরটা"].map((e) => foldBengali(e.normalize("NFC"))));
const VOWEL_END = /[\u0985-\u0994\u09BE-\u09CC]$/;

/** The heard word less each ending it may carry, longest ending first; none when it has none. */
export function stems(key: string): Stem[] {
  const out: Stem[] = [];
  if (BENGALI.test(key)) {
    for (let n = Math.min(6, key.length - 2); n >= 1; n--) {
      const end = key.slice(-n);
      const stem = key.slice(0, -n);
      if (ENDINGS.has(end) && (!AFTER_VOWEL.has(end) || VOWEL_END.test(stem))) out.push({ stem, end });
    }
  } else {
    for (const e of EN_ENDINGS) if (key.length - e.length >= 3 && key.endsWith(e)) out.push({ stem: key.slice(0, -e.length), end: e });
  }
  return out;
}

/** Strengths of a match: the same word; with an ending; a letter or two off. */
export const SAME = 1;
export const INFLECTED = 0.95;
export const NEAR = 0.82;

/**
 * How well a heard word (its key, and its stems from `stems`) matches a known word's key: 1 the same, 0.95 the
 * same with an ending, 0.82 a letter or two off (by `slack`, the word or its stem), 0 not.
 */
export function wordMatch(heard: string, heardStems: readonly Stem[], known: string): number {
  if (heard === known) return SAME;
  const n = letters(known);
  if (n >= 2 && heardStems.some((s) => s.stem === known && (n >= 3 || !PARTICLES.has(s.end)))) return INFLECTED;
  const max = slack(heard, known);
  if (max && distance(heard, known, max) <= max) return NEAR;
  for (const s of heardStems) {
    const m = slack(s.stem, known);
    if (m && distance(s.stem, known, m) <= m) return NEAR;
  }
  return 0;
}
