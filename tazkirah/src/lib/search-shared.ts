import { fromBnDigits } from "./bn";
import { COLLECTIONS } from "@/content/collections";
import { quranHref, hadithHref } from "./hrefs";

/**
 * Bengali spelling variants and everyday synonyms. Translations say "সালাত",
 * people type "নামাজ" — this only widens the search, it adds no content.
 */
const BN_VARIANTS: string[][] = [
  ["নামাজ", "নামায", "সালাত", "সলাত", "ছালাত"],
  ["রোজা", "রোযা", "সিয়াম", "সাওম", "সওম"],
  ["যাকাত", "জাকাত", "যাকাতের"],
  ["কুরআন", "কোরআন", "কুরান", "কোরান"],
  ["জান্নাত", "বেহেশত", "বেহেশ্ত"],
  ["জাহান্নাম", "দোযখ", "দোজখ"],
  ["হজ", "হজ্জ", "হাজ্জ"],
  ["গীবত", "গিবত", "পরনিন্দা", "পরচর্চা"],
  ["সুদ", "রিবা"],
  ["মদ", "মাদক", "শরাব", "নেশা"],
  ["দান", "সদকা", "সাদাকা", "সাদাকাহ", "সদাকা"],
  ["তাওবা", "তওবা", "তাওবাহ"],
  ["জুমা", "জুমআ", "জুমুআ", "জুমু'আ", "জুম'আ"],
  ["ওযু", "অজু", "উযু", "অযু"],
  ["পর্দা", "হিজাব"],
  ["অহংকার", "অহঙ্কার"],
  ["হিংসা", "হাসাদ"],
  ["রাগ", "ক্রোধ"],
  ["প্রতিবেশী", "প্রতিবেশি"],
  ["ইয়াতীম", "ইয়াতিম", "এতিম"],
  ["শিরক", "শির্ক"],
  ["কিয়ামত", "কিয়ামাত", "কেয়ামত"],
  ["আযান", "আজান"],
  ["মসজিদ", "মাসজিদ"],
  ["সবর", "ধৈর্য"],
  ["দোয়া", "দুআ", "দু'আ", "দু‘আ"],
  ["পিতামাতা", "মাতাপিতা", "পিতা-মাতা", "মাতা-পিতা", "বাবা-মা", "মা-বাবা"],
  ["রাসূল", "রাসুল", "রসূল"],
  ["তাহাজ্জুদ", "তাহাজ্জুদের"],
  ["ইস্তিগফার", "ইস্তেগফার"],
  ["দরুদ", "দরূদ"],
];
const EN_VARIANTS: string[][] = [
  ["prayer", "salat", "salah", "pray"],
  ["fasting", "fast", "sawm", "siyam"],
  ["zakat", "zakah", "alms"],
  ["charity", "sadaqa", "sadaqah"],
  ["paradise", "jannah"],
  ["hell", "fire", "jahannam"],
  ["backbiting", "ghibah", "backbite"],
  ["usury", "riba", "interest"],
  ["parents", "mother", "father"],
];

export const variantIndex = new Map<string, string[]>();
for (const group of [...BN_VARIANTS, ...EN_VARIANTS]) {
  for (const w of group) variantIndex.set(w.normalize("NFC"), group);
}

export type Script = "bn" | "en" | "ar";
export function detectScript(q: string): Script {
  if (/[ঀ-৿]/.test(q)) return "bn";
  if (/[؀-ۿ]/.test(q)) return "ar";
  return "en";
}

/**
 * Direct jumps: "2:255", "২:২৫৫", "bukhari 527", "বুখারী ৫২৭", "muslim 82a".
 */
export function parseJump(q: string): { href: string; label: string } | null {
  const t = fromBnDigits(q.trim()).toLowerCase();
  const ayah = /^(\d{1,3})\s*[:：/.]\s*(\d{1,3})$/.exec(t);
  if (ayah) {
    const s = Number(ayah[1]);
    const a = Number(ayah[2]);
    if (s >= 1 && s <= 114) return { href: quranHref(s, a), label: `সূরা ${s}, আয়াত ${a}` };
  }
  const surahOnly = /^(?:surah|sura|সূরা|সুরা)\s*(\d{1,3})$/.exec(t);
  if (surahOnly && Number(surahOnly[1]) >= 1 && Number(surahOnly[1]) <= 114)
    return { href: quranHref(Number(surahOnly[1])), label: `সূরা ${surahOnly[1]}` };
  const hm = /^(.+?)\s*[: ]\s*(\d+[a-z]?)$/.exec(t);
  if (hm) {
    const name = hm[1].replace(/[^\p{L}\p{M}]/gu, "");
    const c = COLLECTIONS.find(
      (c) =>
        c.slug === name ||
        c.short.replace(/\s/g, "") === name ||
        c.bn.replace(/[\s-]/g, "").includes(name) ||
        c.en.toLowerCase().replace(/[^a-z]/g, "").includes(name),
    );
    if (c && name.length >= 3) return { href: hadithHref(c.slug, hm[2]), label: `${c.bn} ${hm[2]}` };
  }
  return null;
}

/** Bengali/English/Arabic query → list of terms, each with its accepted spellings. */
export function queryTerms(q: string, script: Script, normalizeArabic: (s: string) => string): string[][] {
  let text = q.normalize("NFC");
  if (script === "ar") text = normalizeArabic(text);
  return text
    .toLowerCase()
    .split(/[\s,.;:!?'"“”‘’()\[\]{}\-–—।]+/u)
    .filter(Boolean)
    .slice(0, 8)
    .map((w) => (variantIndex.get(w) ?? [w]).map((f) => f.toLowerCase().normalize("NFC")));
}
