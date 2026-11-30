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

export function hasArabic(input: string): boolean {
  return /[؀-ۿ]/.test(input);
}

const AR_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
export function toArabicDigits(n: number | string): string {
  return String(n).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
}
