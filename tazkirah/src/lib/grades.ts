export type Grade = { name: string; grade: string };
/** sahih/hasan = acceptable; mauquf = statement of a Companion/Successor, not the Prophet ﷺ. */
export type GradeClass = "sahih" | "hasan" | "daif" | "mauquf" | "unknown";

export function classifyGrade(grade: string): GradeClass {
  const g = grade.toLowerCase();
  if (/(mawdu|munkar|da['’]?if|shadh|malool|very da)/.test(g)) return "daif";
  if (/(maqtu|mauquf|muquf|mursal)/.test(g)) return "mauquf";
  if (g.includes("hasan")) return "hasan";
  if (g.includes("sahih")) return "sahih";
  return "unknown";
}

/**
 * One summary class per narration. Al-Albani's verdict is preferred because it is
 * the one most commonly cited alongside these editions; if any grader calls the
 * narration weak or fabricated we never mark it acceptable.
 */
export function summarizeGrades(grades: Grade[], sahihByDefault = false): GradeClass {
  if (sahihByDefault) return "sahih";
  if (!grades.length) return "unknown";
  const primary = grades.find((g) => g.name === "Al-Albani") ?? grades[0];
  return classifyGrade(primary.grade);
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
};

const TERM_BN: [RegExp, string][] = [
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
  return out;
}

export const GRADE_CLASS_BN: Record<GradeClass, string> = {
  sahih: "সহীহ",
  hasan: "হাসান",
  daif: "যঈফ",
  mauquf: "মাওকূফ/মাকতূ",
  unknown: "মান উল্লেখ নেই",
};
