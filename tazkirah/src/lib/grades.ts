import { bn } from "./bn";

export type Grade = { name: string; grade: string };
/** sahih/hasan = acceptable; mauquf = statement of a Companion/Successor, not the Prophet ﷺ. */
export type GradeClass = "sahih" | "hasan" | "daif" | "mauquf" | "unknown";

/** Gradings that rule a narration out, whoever else accepts it. */
const SEVERE = /very\s*da['’]?if|mawdu|fabricat|munkar|ba+til/i;

export function classifyGrade(grade: string): GradeClass {
  const g = grade.toLowerCase();
  // a mursal is attributed to the Prophet ﷺ, but the Companion is missing from its chain
  if (/(mawdu|munkar|da['’]?if|shadh|malool|very da|ba+til|mursal)/.test(g)) return "daif";
  if (/(maqtu|mauquf|muquf)/.test(g)) return "mauquf";
  if (g.includes("hasan")) return "hasan";
  if (g.includes("sahih")) return "sahih";
  return "unknown";
}

/** Gradings that say something: the sources write "-" where a grader gave none. */
export function realGrades(grades: Grade[]): Grade[] {
  return grades.filter((g) => g.grade.trim() !== "" && g.grade.trim() !== "-");
}

/** The gradings that rule a narration out (very weak, fabricated, munkar, batil), whoever else accepts it. */
export function severeGrades(grades: Grade[]): Grade[] {
  return realGrades(grades).filter((g) => SEVERE.test(g.grade));
}

/**
 * One summary class per narration:
 *  - daif if any grader calls it very weak, fabricated, munkar or batil;
 *  - daif if weak gradings outnumber the sound ones (sahih, hasan and mauquf together);
 *  - otherwise Al-Albani's verdict, the one most often cited with these editions,
 *    else the first grader's. A narration can be sahih or hasan with one weak grading;
 *    GradeDetails shows every grading.
 */
export function summarizeGrades(grades: Grade[], sahihByDefault = false): GradeClass {
  if (sahihByDefault) return "sahih";
  const real = realGrades(grades);
  if (!real.length) return "unknown";
  if (real.some((g) => SEVERE.test(g.grade))) return "daif";
  const classes = real.map((g) => classifyGrade(g.grade));
  const weak = classes.filter((c) => c === "daif").length;
  const sound = classes.filter((c) => c === "sahih" || c === "hasan" || c === "mauquf").length;
  if (weak > sound) return "daif";
  const albani = real.find((g) => g.name === "Al-Albani");
  const primary = [albani, ...real].find((g) => g && classifyGrade(g.grade) !== "unknown");
  return primary ? classifyGrade(primary.grade) : "unknown";
}

/** One short line when some graders call a narration weak and others sahih or hasan, else null. */
export function gradeDisagreement(grades: Grade[]): string | null {
  const classes = realGrades(grades).map((g) => classifyGrade(g.grade));
  const weak = classes.filter((c) => c === "daif").length;
  const accepted = classes.filter((c) => c === "sahih" || c === "hasan").length;
  if (!weak || !accepted) return null;
  // "most" is more than half of all the gradings shown
  if (weak * 2 > classes.length) return "উপরের মুহাদ্দিসদের বেশির ভাগ একে যঈফ বলেছেন।";
  if (accepted * 2 > classes.length) return "উপরের মুহাদ্দিসদের বেশির ভাগ একে সহীহ বা হাসান বলেছেন।";
  return "উপরের মুহাদ্দিসদের মধ্যে এর মান নিয়ে মতভেদ আছে।";
}

const GRADER_BN: Record<string, string> = {
  "Al-Albani": "আলবানী",
  "Zubair Ali Zai": "যুবাইর আলী যাঈ",
  "Shuaib Al Arnaut": "শুআইব আরনাউত",
  "Abu Ghuddah": "আবু গুদ্দাহ",
  "Ahmad Muhammad Shakir": "আহমাদ শাকির",
  "Bashar Awad Maarouf": "বাশশার আওয়াদ মারূফ",
  "Muhammad Muhyi Al-Din Abdul Hamid": "মুহিউদ্দীন আবদুল হামীদ",
  "Muhammad Fouad Abd al-Baqi": "ফুয়াদ আবদুল বাকী",
  "Salim al-Hilali": "সালিম আল-হিলালী",
};

const TERM_BN: [RegExp, string][] = [
  // Zubair Ali Zai's references: "Sahih Muslim (274 After 421)", "(1891 Mukhtasar)", "Agreed Upon"
  [/(\d+)\s+after\s+(\d+)/gi, "$1, $2-এর পরে"],
  [/\bafter\b/gi, "পরে"],
  [/\bthrough last\b/gi, "শেষ সূত্রে"],
  [/\bmukhtasar\b/gi, "সংক্ষেপে"],
  [/\bwitness\b/gi, "শাহিদ"],
  [/agreed upon/gi, "মুত্তাফাকুন আলাইহি"],
  [/\bbukhari\b/gi, "বুখারী"],
  [/\bmuslim\b/gi, "মুসলিম"],
  [/\band\b/gi, "ও"],
  [/\bba+til\b/gi, "বাতিল"],
  [/،/g, ","],
  [/very da['’]?if/gi, "খুবই যঈফ"],
  [/da['’]?if/gi, "যঈফ"],
  [/hasan/gi, "হাসান"],
  [/sahih/gi, "সহীহ"],
  [/mawdu/gi, "মাওযূ"],
  [/munkar/gi, "মুনকার"],
  [/shadh/gi, "শায"],
  [/maqtu/gi, "মাকতূ"],
  [/(mauquf|muquf)/gi, "মাওকূফ"],
  [/mursal/gi, "মুরসাল"],
  [/mutawatir/gi, "মুতাওয়াতির"],
  [/lighairihi/gi, "লিগাইরিহী"],
  [/(isnaad|sanad)/gi, "সনদ"],
  [/hadith/gi, "হাদীস"],
  [/matn/gi, "মতন"],
  [/malool/gi, "মা'লূল"],
];

export function graderBn(name: string) {
  return GRADER_BN[name] ?? name;
}

export function gradeBn(grade: string) {
  let out = grade.trim();
  for (const [re, bnText] of TERM_BN) out = out.replace(re, bnText);
  return bn(out.replace(/\s{2,}/g, " "));
}

export const GRADE_CLASS_BN: Record<GradeClass, string> = {
  sahih: "সহীহ",
  hasan: "হাসান",
  daif: "যঈফ",
  mauquf: "মাওকূফ/মাকতূ",
  unknown: "মান উল্লেখ নেই",
};
