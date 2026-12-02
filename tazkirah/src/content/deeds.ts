/**
 * Deed catalog — the heart of the reminder engine.
 *
 * Each deed's passages live in content/passages/<deed>.json: references only, never
 * religious text written here. scripts/data/reminders.ts checks them against the
 * corpus and writes the library the app reads:
 *  1. Every passage is a Quran ayah (range) or a hadith in the corpus.
 *  2. Hadith must be graded sahih or hasan (Bukhari/Muslim are sahih).
 *  3. `excerpt` must be an exact substring of the Bengali text as reminders show it
 *     (Abu Bakr Zakaria translation for Quran; corpus Bengali for hadith), with the
 *     reviewed corrections of scripts/data/errata.ts. It is what a lock-screen
 *     notification shows; the full text is one tap away.
 *
 * tone — judged on the text the user sees (the excerpt, or the ayah):
 *   "warning"  = it states a consequence of neglecting the deed (or of the sin):
 *                punishment, the Fire, a curse, deeds rejected, counted with the
 *                hypocrites, kept from Paradise, loss, "woe"…
 *   "virtue"   = it states a reward or benefit of doing it (or of avoiding the sin);
 *   "guidance" = a command, instruction or example that states neither.
 * A user who picks warnings gets only warnings; "all kinds" mixes the three.
 */
export type PrayerName = "fajr" | "dhuhr" | "asr" | "maghrib" | "isha";

/** The voluntary fasts the fasting deed can remind of; the user picks them (Settings.fasts). */
export const FAST_KINDS = ["monthu", "white", "arafah", "ashura", "shawwal"] as const;
export type FastKind = (typeof FAST_KINDS)[number];

/**
 * What one of a deed's reminders is for, when the deed has several kinds: which voluntary fast, which
 * Ramadan night. A passage tagged with occasions comes only at their reminders (schedule.ts).
 */
export type Occasion = FastKind | "tarawih" | "qadr";

export type Schedule =
  /** At prayer times (+offset minutes; negative = before). */
  | { type: "prayer"; prayers: PrayerName[]; offsetMin: number; days?: number[]; ramadanOnly?: boolean; userPicksPrayers?: boolean }
  /** At a clock time, daily or on given weekdays (0 = Sunday). */
  | { type: "time"; time: string; days?: number[] }
  /** Once a month on a calendar day. */
  | { type: "monthly"; day: number; time: string }
  /** Once a year on a Hijri date, at a clock time (zakat's date is the user's own: Settings.zakatDate). */
  | { type: "hijri"; month: number; day: number; time: string }
  /** Start of the last third of the night. */
  | { type: "lastThird" };

export type PassageTone = "warning" | "virtue" | "guidance";

export type Passage = {
  ref: string;
  tone: PassageTone;
  excerpt?: string;
  /** Prefer this passage at these prayers (e.g. Asr-specific narrations). */
  prayers?: PrayerName[];
  /** Only at the reminders for these occasions (an Arafah narration on the eve of Arafah); one of them always brings one of these. */
  occasions?: Occasion[];
};

export type DeedCategory = "fard" | "habit" | "character" | "avoid";

export type Deed = {
  id: string;
  title: string;
  /** One-line description of what the app will do. */
  blurb: string;
  category: DeedCategory;
  schedule: Schedule;
  note?: string;
  /**
   * The occasions whose reminders bring passages of their own (tagged with them). Its other reminders
   * (Monday and Thursday, sehri) bring the deed's untagged passages.
   */
  occasions?: Occasion[];
};

export const CATEGORY_LABELS: Record<DeedCategory, { title: string; sub: string }> = {
  fard: { title: "ফরজ ইবাদত", sub: "যে ইবাদতগুলো বাদ পড়ছে" },
  habit: { title: "নিয়মিত আমল", sub: "যে আমলগুলো শুরু করতে চান" },
  character: { title: "সম্পর্ক ও আচরণ", sub: "যেখানে উন্নতি দরকার" },
  avoid: { title: "যা থেকে বাঁচতে চান", sub: "যে অভ্যাস ছাড়তে চান" },
};

export const DEEDS: Deed[] = [
  // ─────────────────────────── ফরজ ইবাদত ───────────────────────────
  {
    id: "salah",
    title: "পাঁচ ওয়াক্ত নামাজ",
    blurb: "প্রতি ওয়াক্তের শুরুতে নোটিফিকেশন",
    category: "fard",
    schedule: { type: "prayer", prayers: ["fajr", "dhuhr", "asr", "maghrib", "isha"], offsetMin: 0, userPicksPrayers: true },
  },
  {
    id: "jamaah",
    title: "মসজিদে জামাতে নামাজ",
    // with the mosque's jamaat time (Settings.jamaat) it comes before that instead (schedule.ts); the waqt
    // begins well before the adhan in Bangladesh, so the line says when it really comes
    blurb: "ওয়াক্ত শুরুর ৫ মিনিট পর মসজিদে যাওয়ার রিমাইন্ডার",
    category: "fard",
    note: "পুরুষদের জন্য",
    schedule: { type: "prayer", prayers: ["fajr", "dhuhr", "asr", "maghrib", "isha"], offsetMin: 5, userPicksPrayers: true },
  },
  {
    id: "jumuah",
    title: "জুমার নামাজ",
    blurb: "শুক্রবার যোহরের দুই ঘণ্টা আগে",
    category: "fard",
    schedule: { type: "prayer", prayers: ["dhuhr"], offsetMin: -120, days: [5] },
  },
  {
    id: "ramadan",
    title: "রমজানের রোজা",
    blurb: "রমজানে সাহরির আগে, আর শেষ দশকের বেজোড় রাতে",
    category: "fard",
    // sehri: Settings.sehriLead minutes before sehri ends (45 unless changed); the odd nights and tarawih are the user's options
    schedule: { type: "prayer", prayers: ["fajr"], offsetMin: -45, ramadanOnly: true },
    occasions: ["tarawih", "qadr"],
  },
  {
    id: "zakat",
    title: "যাকাত আদায়",
    blurb: "বছরে একবার, আপনার বেছে নেওয়া হিজরি তারিখে",
    category: "fard",
    // 1 Ramadan unless the user picks another date
    schedule: { type: "hijri", month: 9, day: 1, time: "10:00" },
  },

  // ─────────────────────────── নিয়মিত আমল ───────────────────────────
  {
    id: "quran",
    title: "প্রতিদিন কুরআন তিলাওয়াত",
    blurb: "আপনার বেছে নেওয়া সময়ে, প্রতিদিন",
    category: "habit",
    schedule: { type: "time", time: "20:30" },
  },
  {
    id: "adhkar",
    title: "সকাল-সন্ধ্যার যিকির",
    blurb: "ফজর ও আসরের পরে",
    category: "habit",
    schedule: { type: "prayer", prayers: ["fajr", "asr"], offsetMin: 20 },
  },
  {
    id: "tahajjud",
    title: "তাহাজ্জুদ",
    blurb: "রাতের শেষ তৃতীয়াংশ শুরু হলে",
    category: "habit",
    schedule: { type: "lastThird" },
  },
  {
    id: "istighfar",
    title: "ইস্তিগফার ও তাওবা",
    blurb: "প্রতিদিন আপনার বেছে নেওয়া সময়ে",
    category: "habit",
    schedule: { type: "time", time: "21:30" },
  },
  {
    id: "salawat",
    title: "দরুদ পাঠ",
    blurb: "প্রতিদিন দুপুরে",
    category: "habit",
    schedule: { type: "time", time: "13:00" },
  },
  {
    id: "fasting-sunnah",
    title: "নফল রোজা",
    blurb: "বেছে নেওয়া রোজাগুলোর আগের রাতে",
    category: "habit",
    // `days` are the eves of the Monday and Thursday fasts; the others fall on Hijri dates (schedule.ts fastOn)
    schedule: { type: "time", time: "21:00", days: [0, 3] },
    occasions: ["white", "arafah", "ashura", "shawwal"],
  },
  {
    id: "sadaqah",
    title: "নিয়মিত দান-সদকা",
    blurb: "প্রতি শুক্রবার সকালে",
    category: "habit",
    schedule: { type: "time", time: "09:30", days: [5] },
  },

  // ─────────────────────────── সম্পর্ক ও আচরণ ───────────────────────────
  {
    id: "parents",
    title: "মা-বাবার সাথে সদ্ব্যবহার",
    blurb: "প্রতিদিন সন্ধ্যায়",
    category: "character",
    schedule: { type: "time", time: "19:00" },
  },
  {
    id: "kinship",
    title: "আত্মীয়তার সম্পর্ক রক্ষা",
    blurb: "প্রতি শুক্রবার বিকেলে",
    category: "character",
    schedule: { type: "time", time: "16:30", days: [5] },
  },
  {
    id: "neighbours",
    title: "প্রতিবেশীর হক",
    blurb: "প্রতি শনিবার",
    category: "character",
    schedule: { type: "time", time: "18:00", days: [6] },
  },
  {
    id: "anger",
    title: "রাগ নিয়ন্ত্রণ",
    blurb: "প্রতিদিন দুপুরে",
    category: "character",
    schedule: { type: "time", time: "12:30" },
  },
  {
    id: "truth",
    title: "সত্য বলা ও ওয়াদা রক্ষা",
    blurb: "প্রতিদিন সকালে",
    category: "character",
    schedule: { type: "time", time: "08:30" },
  },

  // ─────────────────────────── যা থেকে বাঁচতে চান ───────────────────────────
  {
    id: "backbiting",
    title: "গীবত ও চোগলখুরি",
    blurb: "প্রতিদিন বিকেলে",
    category: "avoid",
    schedule: { type: "time", time: "17:00" },
  },
  {
    id: "gaze",
    title: "দৃষ্টি ও লজ্জাস্থানের হেফাজত",
    blurb: "প্রতিদিন রাতে",
    category: "avoid",
    schedule: { type: "time", time: "22:30" },
  },
  {
    id: "riba",
    title: "সুদ ও হারাম উপার্জন",
    blurb: "প্রতি রবিবার সকালে",
    category: "avoid",
    schedule: { type: "time", time: "10:00", days: [0] },
  },
  {
    id: "intoxicants",
    title: "মাদক ও নেশা",
    blurb: "প্রতিদিন সন্ধ্যায়",
    category: "avoid",
    schedule: { type: "time", time: "18:30" },
  },
  {
    id: "arrogance",
    title: "অহংকার",
    blurb: "প্রতিদিন সকালে",
    category: "avoid",
    schedule: { type: "time", time: "09:00" },
  },
  {
    id: "hijab",
    title: "পর্দা ও লজ্জাশীলতা",
    blurb: "প্রতিদিন সকালে",
    category: "avoid",
    schedule: { type: "time", time: "08:00" },
  },
];

// no prototype: an id taken from a link (/r?d=constructor) finds nothing rather than Object's own members
export const DEED_BY_ID: Record<string, Deed> = Object.assign(Object.create(null) as Record<string, Deed>, Object.fromEntries(DEEDS.map((d) => [d.id, d])));
