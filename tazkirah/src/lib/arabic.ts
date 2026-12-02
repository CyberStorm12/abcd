/**
 * Arabic normalisation used for search and for detecting Quran quotations
 * inside hadith texts. Strips harakat / Quranic annotation marks and folds
 * letter variants so that Uthmani/Imlaei Quran text and hadith text compare equal.
 */
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g; // harakat, Quranic annotation marks, tatweel

export function normalizeArabic(input: string): string {
  return input
    .replace(/\u0648\u0670/g, "\u0627") // Uthmani وٰ (الصلوٰة, الزكوٰة, الحيوٰة) is written ا in standard spelling
    .replace(MARKS, "")
    .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673]/g, "\u0627") // آ أ إ ٱ → ا
    .replace(/[\u0649\u06CC]/g, "\u064A") // ى ی → ي
    .replace(/\u06A9/g, "\u0643") // ک → ك
    .replace(/\u0629/g, "\u0647") // ة → ه
    .replace(/\u0624/g, "\u0648") // ؤ → و
    .replace(/\u0626/g, "\u064A") // ئ → ي
    .replace(/\u0621/g, "") // ء
    .replace(/[^\u0621-\u064A\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A short piece of a hadith's Arabic around its quotation of an ayah, for a narration with no
 * translation: the quoted words, not the chain the text opens with. Words are compared after
 * normalizeArabic, four at a time, the way scripts/data/build.ts finds quotations.
 */
export function quoteExcerpt(hadithAr: string, ayahPlain: string, max = 300): string {
  const words = hadithAr.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  const wordOf: number[] = [];
  words.forEach((w, i) => {
    for (const t of normalizeArabic(w).split(" ")) {
      if (t) {
        tokens.push(t);
        wordOf.push(i);
      }
    }
  });
  const ayah = ayahPlain.split(" ").filter(Boolean);
  const grams = new Set<string>();
  for (let i = 0; i + 4 <= ayah.length; i++) grams.add(ayah.slice(i, i + 4).join(" "));
  let hit = -1;
  for (let i = 0; i + 4 <= tokens.length && hit < 0; i++) if (grams.has(tokens.slice(i, i + 4).join(" "))) hit = i;
  // no four-word match: the end of the text, where the wording is, rather than the chain
  let from = hit >= 0 ? Math.max(0, wordOf[hit] - 3) : words.length;
  if (hit < 0) for (let len = 0; from > 0 && len + words[from - 1].length + 1 <= max; ) len += words[--from].length + 1;
  let out = "";
  let to = from;
  for (; to < words.length; to++) {
    const next = out ? `${out} ${words[to]}` : words[to];
    if (next.length > max && out) break;
    out = next;
  }
  return `${from > 0 ? "… " : ""}${out}${to < words.length ? " …" : ""}`;
}

export function hasArabic(input: string): boolean {
  return /[؀-ۿ]/.test(input);
}

const AR_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
export function toArabicDigits(n: number | string): string {
  return String(n).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
}
