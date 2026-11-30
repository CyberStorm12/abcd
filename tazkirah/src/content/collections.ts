export type CollectionMeta = {
  slug: string;
  bn: string;
  en: string;
  ar: string;
  /** Short label used in citations, e.g. "বুখারী ৫২৭". */
  short: string;
  /** Whether a Bengali translation exists in our sources. */
  hasBn: boolean;
  /** Whether per-hadith authenticity grades are available. */
  graded: boolean;
  /** Bukhari & Muslim: every narration is sahih by consensus. */
  sahihByDefault?: boolean;
  source: "fawazahmed0" | "sunnah.com";
  group: "sihah" | "other" | "forty";
};

export const COLLECTIONS: CollectionMeta[] = [
  { slug: "bukhari", bn: "সহীহ বুখারী", en: "Sahih al-Bukhari", ar: "صحيح البخاري", short: "বুখারী", hasBn: true, graded: false, sahihByDefault: true, source: "fawazahmed0", group: "sihah" },
  { slug: "muslim", bn: "সহীহ মুসলিম", en: "Sahih Muslim", ar: "صحيح مسلم", short: "মুসলিম", hasBn: true, graded: false, sahihByDefault: true, source: "fawazahmed0", group: "sihah" },
  { slug: "abudawud", bn: "সুনান আবু দাউদ", en: "Sunan Abi Dawud", ar: "سنن أبي داود", short: "আবু দাউদ", hasBn: true, graded: true, source: "fawazahmed0", group: "sihah" },
  { slug: "tirmidhi", bn: "জামে আত-তিরমিযী", en: "Jami at-Tirmidhi", ar: "جامع الترمذي", short: "তিরমিযী", hasBn: true, graded: true, source: "fawazahmed0", group: "sihah" },
  { slug: "nasai", bn: "সুনান আন-নাসাঈ", en: "Sunan an-Nasa'i", ar: "سنن النسائي", short: "নাসাঈ", hasBn: true, graded: true, source: "fawazahmed0", group: "sihah" },
  { slug: "ibnmajah", bn: "সুনান ইবনে মাজাহ", en: "Sunan Ibn Majah", ar: "سنن ابن ماجه", short: "ইবনে মাজাহ", hasBn: true, graded: true, source: "fawazahmed0", group: "sihah" },
  { slug: "malik", bn: "মুয়াত্তা মালিক", en: "Muwatta Malik", ar: "موطأ مالك", short: "মুয়াত্তা", hasBn: true, graded: true, source: "fawazahmed0", group: "other" },
  { slug: "ahmad", bn: "মুসনাদে আহমাদ", en: "Musnad Ahmad", ar: "مسند أحمد", short: "আহমাদ", hasBn: false, graded: false, source: "sunnah.com", group: "other" },
  { slug: "darimi", bn: "সুনান আদ-দারিমী", en: "Sunan ad-Darimi", ar: "سنن الدارمي", short: "দারিমী", hasBn: false, graded: false, source: "sunnah.com", group: "other" },
  { slug: "riyadussalihin", bn: "রিয়াদুস সালেহীন", en: "Riyad as-Salihin", ar: "رياض الصالحين", short: "রিয়াদুস সালেহীন", hasBn: false, graded: false, source: "sunnah.com", group: "other" },
  { slug: "adab", bn: "আল-আদাবুল মুফরাদ", en: "Al-Adab Al-Mufrad", ar: "الأدب المفرد", short: "আদাবুল মুফরাদ", hasBn: false, graded: false, source: "sunnah.com", group: "other" },
  { slug: "bulugh", bn: "বুলুগুল মারাম", en: "Bulugh al-Maram", ar: "بلوغ المرام", short: "বুলুগুল মারাম", hasBn: false, graded: false, source: "sunnah.com", group: "other" },
  { slug: "mishkat", bn: "মিশকাতুল মাসাবীহ", en: "Mishkat al-Masabih", ar: "مشكاة المصابيح", short: "মিশকাত", hasBn: false, graded: false, source: "sunnah.com", group: "other" },
  { slug: "shamail", bn: "শামায়েলে তিরমিযী", en: "Shamail Muhammadiyah", ar: "الشمائل المحمدية", short: "শামায়েল", hasBn: false, graded: false, source: "sunnah.com", group: "other" },
  { slug: "nawawi", bn: "আরবাঈন নববী", en: "40 Hadith of an-Nawawi", ar: "الأربعون النووية", short: "আরবাঈন নববী", hasBn: true, graded: false, source: "fawazahmed0", group: "forty" },
  { slug: "qudsi", bn: "হাদীসে কুদসী (৪০)", en: "40 Hadith Qudsi", ar: "الأربعون القدسية", short: "হাদীসে কুদসী", hasBn: false, graded: false, source: "fawazahmed0", group: "forty" },
  { slug: "dehlawi", bn: "আরবাঈন শাহ ওয়ালিউল্লাহ", en: "40 Hadith of Shah Waliullah", ar: "أربعون الشاه ولي الله", short: "আরবাঈন দেহলভী", hasBn: false, graded: false, source: "fawazahmed0", group: "forty" },
];

export const COLLECTION_BY_SLUG = Object.fromEntries(COLLECTIONS.map((c) => [c.slug, c]));
