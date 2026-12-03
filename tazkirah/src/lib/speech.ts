/**
 * What the phone's Bengali voice reads of a text on screen ("শুনুন", and an ayah's meaning while
 * listening): the same words, minus what isn't Bengali prose. The display never changes; this is
 * for speech only.
 *
 * Skipped: Arabic script (fragments inside a hadith's Bengali, the Arabic chapter headings some
 * records open with, a ﷺ written inside them) — the Arabic is only ever a human recitation, never the
 * phone's voice; footnote and cross-reference marks ("(৩৩৮)", "[১]", "(১৫০৪, মুসলিম ১২/৪, হাঃ ৯৮৪)"), ayah
 * references in brackets, the editions' bracket ("(আধুনিক প্রকাশনীঃ ৬৯৫, ইসলামিক ফাউন্ডেশনঃ)"), the source
 * site's spelling glosses (SPELLING_GLOSSES: "(নামায/নামাজ)" — a bracket of other words, the translator's, is
 * read), a hadith's own number where a record starts it ("২০১৪. "), and the honorific marks that differ by
 * whom they follow (see SKIPPED_HONORIFICS). Spelled out: only the marks that are always the Prophet's ﷺ
 * (SPOKEN_HONORIFICS). What is left out leaves a space, so the words on either side stay apart; a slash
 * between two words is read as a pause.
 *
 * Whether the voice should say the salutations the marks stand for ("আলাইহিস সালাম" after a prophet, …) is
 * for the owner and a reviewing scholar to decide (README); until then the voice never adds them, and the
 * app doesn't call its reading "হুবহু".
 *
 * The rules are plain data in the regular-expression syntax JavaScript and Java share, so the phone's
 * own player (RecitationService, reading the next surah's meaning by itself while the screen is off)
 * applies exactly these: no \s \d \w \b \p, no lookbehind, no "." and no unescaped "[" in a class.
 */

/** A pattern and what replaces each match ("$1": its first group), applied in order. */
export type SpeechRule = readonly [pattern: string, replacement: string];

/** The Arabic script's blocks (letters, marks, digits, presentation forms; ﷺ is among them). */
const AR = "\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF";
/** Spaces (spelled out: "\s" differs between JavaScript and Java). */
const SP = " \\t\\n\\r\\u00A0\\u2000-\\u200B\\u202F\\u3000\\u2063";
/** Where Arabic was taken out (U+2063, an invisible separator): a space, and a boundary the number rule below knows. */
const GAP = "\\u2063";
const DIGIT = "০-৯0-9";
/** What separates the numbers of a reference: "২০১৯, ২০২০", "১৩/৪০", "১-৫", "৪৬ঃ ২". */
const SEP = `${SP},;:/\\-–.ঃ…`;
/** Bengali letters and signs (not its digits), and the joiners inside its words. */
const BN_WORD = "\\u0980-\\u09E5\\u09F0-\\u09FF\\u200C\\u200D";
/** A run of Arabic: from an Arabic character to the last one, with the spaces, punctuation and digits between. */
const ARABIC_RUN = `[${AR}](?:[${AR}${SP}0-9\\u200C-\\u200F().,:;!?«»"'‘’“”\\-–]*[${AR}])?[\\u200E\\u200F]*`;

/** Always the Prophet ﷺ (every one of them in the corpus follows his name): spelled out, as most of the corpus writes it. */
export const SPOKEN_HONORIFICS: readonly (readonly [mark: string, spoken: string])[] = [
  ["ﷺ", "সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম"],
  ["(সাঃ)", "সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম"],
  ["(সা.)", "সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম"],
  ["(সা)", "সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম"],
  ["(সঃ)", "সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম"],
  ["(স)", "সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম"],
  ["(ছাঃ)", "সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম"],
];

/**
 * Said differently for a man, a woman or several (রাঃ: আনহু, আনহা, আনহুমা…; রহঃ, আঃ likewise), which
 * the text doesn't tell: skipped in speech rather than guessed. The name before them is read. Every form
 * the corpus writes, its misspellings too (tests/speech.test.ts checks that none is left).
 */
export const SKIPPED_HONORIFICS: readonly string[] = [
  // রাদিয়াল্লাহু …
  "(রাঃ)",
  "(রা.)",
  "(রা)",
  "(রাঃ.)",
  "(রাযিঃ)",
  "(রাযি.)",
  "(রাযি)",
  "(রাযি:)",
  "(রাযীঃ)",
  "(রাযী.)",
  "(রযিঃ)",
  "(রযি.)",
  "(রায়িঃ)",
  "(রামিঃ)",
  "(রাঘিঃ)",
  "(রাবিঃ)",
  "(রাষিঃ)",
  "(বাযিঃ)",
  // রাহিমাহুল্লাহ …
  "(রহঃ)",
  "(রহ.)",
  "(রহ)",
  "(রহ:)",
  "(রহি.)",
  "(রাহঃ)",
  "(রাহ.)",
  "(রঃ)",
  "(র.)",
  "(র)",
  "(বহঃ)",
  // আলাইহিস সালাম …
  "(আঃ)",
  "(আ.)",
  "(আ)",
  "(‘আঃ)",
  "(‘আ.)",
  "(‘আ)",
];

/**
 * The source site's spelling glosses after a term ("সালাত (নামায/নামাজ)"), every one in the corpus: only these
 * are left out. A bracket of other words is the translator's ("চল্লিশ (দিন/মাস/বছর)", "হাদিয়াহ (হাদিয়া/উপহার)")
 * and is read.
 */
export const SPELLING_GLOSSES: readonly string[] = [
  "নামায/নামাজ",
  "সালাত/নামাজ/নামায",
  "ওজু/অজু/অযু",
  "রোজা/রোযা",
  "রোযা/রোজা/সিয়াম/ছিয়াম",
  "সিয়াম/রোজা/রোযা",
  "ইকামত/একামত",
  "হজ্জ/হজ",
  "হজ্জের/হজের",
  "হজ্জে/হজে",
  "কিবলা/কেবলা",
  "তাওয়াফ/তওয়াফ",
  "আশুরা/আসুরা/আসূরা",
];

/** A literal for a pattern (in the text's own normal form, as speakable reads it). */
const lit = (s: string) => s.normalize("NFC").replace(/[\\^$.*+?()[\]{}|\-]/g, (c) => `\\${c}`);
/** A bracketed mark, allowing spaces just inside the brackets: "(রাঃ)", "( রাঃ )". */
const mark = (m: string) => (m.startsWith("(") && m.endsWith(")") ? `\\([${SP}]*${lit(m.slice(1, -1))}[${SP}]*\\)` : lit(m));
/** Bengali letters and signs, not its digits nor the joiners. */
const BN_LETTER = "\\u0980-\\u09E5\\u09F0-\\u09FF";

export const SPEECH_RULES: readonly SpeechRule[] = [
  // a ﷺ written inside Arabic is part of the Arabic, which goes (U+0640, an Arabic letter, keeps the run whole)
  [`([${AR}][${SP}]*)\\uFDFA`, "$1\u0640"],
  // the Prophet's ﷺ marks spelled out (before the Arabic goes: ﷺ is an Arabic character); "(সাঃ)-এর" stays one word
  ...SPOKEN_HONORIFICS.flatMap(([m, spoken]): SpeechRule[] => [
    [`[${SP}]*${mark(m)}(?=[\\-–])`, ` ${spoken}`],
    [`[${SP}]*${mark(m)}`, ` ${spoken} `],
  ]),
  // three letters' names in brackets, not honorifics: "(কাফ), (ফা), (রা)" (abudawud 4317)
  [`${mark("(কাফ)")},[${SP}]*${mark("(ফা)")},[${SP}]*${mark("(রা)")}`, "কাফ, ফা, রা"],
  // the marks that would need a guess ("(রাঃ)-এর" keeps the name and its ending together)
  [`[${SP}]*(?:${SKIPPED_HONORIFICS.map(mark).join("|")})(?=[\\-–])`, ""],
  [`[${SP}]*(?:${SKIPPED_HONORIFICS.map(mark).join("|")})`, " "],
  // the editions' numbers: "(আধুনিক প্রকাশনীঃ ৬৯৫, ইসলামিক ফাউন্ডেশনঃ)", "(আ.প্র. ৩২৮, ই.ফা)"
  [`[${SP}]*\\((?=[^()]*(?:প্রকাশনী|ফাউন্ডেশন|আ\\.[${SP}]*প্র\\.|ই\\.[${SP}]*ফা))[^()]*\\)`, " "],
  // the source site's spelling glosses: "সালাত (নামায/নামাজ)"
  [`[${SP}]?\\((?:${SPELLING_GLOSSES.map(lit).join("|")})\\)`, " "],
  // Arabic: a whole run of it, with its brackets when it is all a bracket holds ("(تَفَلَ)"), or the one closing a
  // bracket opened inside the run
  [`\\(${ARABIC_RUN}\\)|${ARABIC_RUN}\\)?`, "\u2063"],
  // direction marks left beside it
  ["[\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]", ""],
  // footnote marks: "[১]", "[১।]", "[1]"
  [`[${SP}]*\\[[${SP}\\u200C\\u200D]*[${DIGIT}]+[${SP}]*।?[${SP}]*\\]`, " "],
  // numbers in brackets — footnotes and cross-references: "(৩৩৮)", "(২০১৯, ২০২০)", "( : ১৪)" (its Arabic gone)
  [`[${SP}]*\\([${SEP}]*[${DIGIT}][${DIGIT}${SEP}]*\\)`, " "],
  // cross-references with a book's name: "(মুসলিম ১৩/৪০, হাঃ ১১৬৯, আহমাদ ২৪৩৪৬)", "(১০২ দ্রষ্টব্য)"
  [`[${SP}]*\\((?=[^()]*[${DIGIT}])(?=[^()]*(?:হাঃ|হা\\.|মুসলিম[${SP}]*[${DIGIT}]|আহমাদ[${SP}]*[${DIGIT}]|দ্রষ্টব্য))[^()]*\\)`, " "],
  // ayah references: "(সূরাহ আল-বাকারাহ ২/১৮৩)", "(সূরা আন-নিসা ২৫)", "(আল-বাকারাঃ ১৮৩)", "(আল-কদর [ক্বদর]ঃ ১-৫)"
  [`[${SP}]*\\([${SP}]*সূরা[^()]{0,40}[${DIGIT}][^()]{0,12}\\)`, " "],
  [`[${SP}]*\\([^()${DIGIT}]{2,30}[ঃ:][${SP}]*[${DIGIT}]+(?:[${SP}]*[\\-–][${SP}]*[${DIGIT}]+)?[${SP}]*\\)`, " "],
  // the end of an ayah reference whose name was Arabic: "(البقرة : ২৮২)" → "…: ২৮২)"
  [`[${SP}]*[:ঃ][${SP}]*[${DIGIT}]+(?:[${SP}]*[\\-–][${SP}]*[${DIGIT}]+)?[${SP}]*\\)`, " "],
  // brackets left empty
  [`[${SP}]*\\([${SP},;:/\\-–.ঃ…"'‘’“”]*\\)`, " "],
  // a bracket left without its words (the rest was Arabic): "( ( মহান…", "( . আল্লাহ্…"
  [`\\([${SP}.,;:।]*(?=\\(|$)`, ""],
  [`^[${SP}(.,;:।]+`, ""],
  [`[${SP}]*\\[[${SP}]*\\]`, " "],
  // a slash between two words ("এক/দু", "দিন/মাস/বছর"): a pause
  [`([${BN_LETTER}])/(?=[${BN_LETTER}])`, "$1, "],
  // a hadith's or chapter's own number where the record gives it, after a sentence: "…করাননি। ২০১৪. আবূ হুরাইরাহ…",
  // "৬৫/২/২. অধ্যায়" (a list's "১. … , ২. …" inside a sentence stays)
  [`((?:^|[।?!)’”\\]${GAP}])[${SP}]*)[${DIGIT}]{1,5}(?:/[${DIGIT}]{1,5})*\\.(?=[${SP}])`, "$1"],
  // dots for an omission ("কুতায়বা (রহঃ) ...", "… তিনি বলেন"): a pause
  [`[${SP}]*(?:…|\\.[${SP}]*\\.(?:[${SP}]*\\.)+)[${SP}]*`, ", "],
  // tidy: one space, none before punctuation, none or no pause left at either end
  [`[${SP}]+`, " "],
  [` ([,।?!;:])`, "$1"],
  [`([,;:])(?:[ ]?[,;:])+`, "$1"],
  [`^[ ,;:।]+`, ""],
  [`[ ,;:]+$`, ""],
];

const compiled = SPEECH_RULES.map(([p, r]) => [new RegExp(p, "g"), r] as const);

/** The words of a Bengali text on screen as the phone's voice should read them (see the file's note). */
export function speakable(text: string): string {
  let out = text.normalize("NFC");
  for (const [re, r] of compiled) out = out.replace(re, r);
  return out;
}

/** A citation as said: an ayah's "২:২৫৫" as "আয়াত ২৫৫" ("সূরা আল-বাকারা, আয়াত ২৫৫"), a hadith's as written. */
export function spokenCitation(citation: string): string {
  const c = citation.trim().replace(/^—\s*/, "");
  const m = /^(.*?)\s*([০-৯]+):([০-৯]+)(?:\s*[-–]\s*([০-৯]+))?$/.exec(c);
  if (!m) return c;
  const ayahs = m[4] ? `আয়াত ${m[3]} থেকে ${m[4]}` : `আয়াত ${m[3]}`;
  return m[1] ? `${m[1]}, ${ayahs}` : ayahs;
}

/** What "শুনুন" reads: the text on screen, then its citation; "" when no Bengali words are left. */
export function speechOf(text: string, citation?: string | null): string {
  const body = speakable(text);
  if (!/[\u0980-\u09FF]/.test(body)) return "";
  const end = /[।?!]$/.test(body) ? "" : "।";
  return citation ? `${body}${end}\n${spokenCitation(citation)}।` : `${body}${end}`;
}

/** Whether a text has any Arabic script (none of it may reach the phone's voice). */
export function hasArabic(text: string): boolean {
  return new RegExp(`[${AR}]`).test(text);
}
