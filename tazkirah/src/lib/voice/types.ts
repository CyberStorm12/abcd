/**
 * Voice control's shared shapes (the Android app only; the website has no mic). One pass through it:
 *
 *   mic pressed → the phone's speech recognition hears up to five versions of what was said (voice-native.ts)
 *   → understand() picks what was meant (understand.ts) → planFor() works out the answer (plan.ts)
 *   → the sheet shows it, says it aloud if answers are spoken, opens a page, and does or asks (components/voice).
 *
 * Nothing here listens by itself: only a press of the mic starts it, and nothing heard is kept. No answer about
 * the religion is ever made up: a question of that kind gets the app's own verified ayahs and hadith (search),
 * and the advice to ask a scholar. Arabic is never read by the phone's voice, and the qada counts are never
 * said aloud. Counting dhikr stays tap only.
 */
import type { PrayerName } from "@/content/deeds";
import type { AppState, QadaKind } from "@/lib/store";
import type { Khatm } from "@/lib/khatm";
import type { Pause, Settings } from "@/lib/settings";
import type { ReciterId } from "@/lib/recitation";

/** The language the person speaks and hears the answers in ("ভয়েসের ভাষা"); the pages stay in Bengali. */
export type VoiceLang = "bn" | "en";

/** Where the mic was pressed: the home, the search page, a surah's page (the reader), or any other page (widget, shortcut). */
export type VoicePage = "home" | "search" | "quran" | "other";

/** One version of what was heard, best first; `confidence` 0…1 when the recognizer gives one. */
export type HeardAlt = { text: string; confidence: number | null };

/* ───────────────────────────── what can be said ───────────────────────────── */

/** The parts of the dua page a voice can open (section ids and item ids of src/content/duas/occasions.ts). */
export const DUA_OCCASIONS = [
  "salah", // সালাতের পরে (section)
  "sleep", // ঘুমানো ও জেগে ওঠা (section)
  "home", // ঘর থেকে বের হওয়া, ঘরে ঢোকা (section "home")
  "masjid", // মসজিদে ঢোকা ও বের হওয়া (item masjid-enter)
  "eating", // খাওয়া (section)
  "iftar", // ইফতার (item iftar)
  "toilet", // শৌচাগারে (section)
  "travel", // সফরে (section)
  "distress", // দুশ্চিন্তা ও বিপদে (section)
  "wudu", // ওযুর পরে (item wudu)
  "adhan", // আযানের পরে (item adhan)
  "anger", // রাগ হলে (item anger)
  "rain", // বৃষ্টি হলে (item rain)
  "istighfar", // সাইয়েদুল ইস্তিগফার (item sayyid-istighfar)
] as const;
export type DuaOccasion = (typeof DUA_OCCASIONS)[number];

/** Pages a voice can open by name ("কিবলা খোলো", "সেটিংস"). */
export const VOICE_PAGES = [
  "home", // আজ
  "quran", // কুরআন (the surah list)
  "hadith", // হাদিস
  "search", // খুঁজুন
  "amal", // আমল (the settings)
  "qibla", // কিবলার দিক
  "ramadan", // রমজান
  "dua", // দোয়া ও যিকির
  "adhkar", // সকাল-সন্ধ্যার আমল
  "quranDuas", // কুরআনের দোয়া
  "khatm", // খতমের পরিকল্পনা
  "qada", // কাযার হিসাব (আমল#qada)
  "bookmarks", // বুকমার্ক (the Quran page's list)
  "voiceHelp", // কী কী বলা যায় (/voice)
  "about", // অ্যাপ সম্পর্কে
  "privacy", // গোপনীয়তা
  "status", // সব ঠিক আছে কি না
] as const;
export type VoicePageId = (typeof VOICE_PAGES)[number];

/** What a "never by voice" request was for: the page to do it on is opened, nothing is done. */
export type NeverByVoice = "erase" | "restore" | "qadaTotals" | "method" | "madhab" | "share";

/**
 * Everything voice control can be asked, with what it carries. The comment is the Bengali the person might
 * say (the English is the same in English); understand.ts recognises many more ways of saying each.
 */
export type Intent =
  /* নামাজ */
  | { id: "prayer.next" } // পরের নামাজ কখন
  | { id: "prayer.today" } // আজকের নামাজের সময়গুলো বলো
  | { id: "prayer.when"; prayer: PrayerName; end?: true } // আসর কখন; `end`: when its time runs out (আসর কখন শেষ)
  | { id: "prayer.tick"; prayer: PrayerName } // আসর পড়েছি
  | { id: "prayer.untick"; prayer: PrayerName } // আসরের টিক তুলে দাও
  | { id: "prayer.forbidden" } // নিষিদ্ধ সময় কখন (Muslim 831's three moments)
  | { id: "prayer.jumuah" } // জুমা কখন
  /* কুরআন */
  | { id: "quran.open"; surah: number; ayah: number | null } // সূরা কাহফ খোলো; বাকারা ২৫৫ খোলো
  | { id: "quran.listen"; surah: number; ayah: number | null } // সূরা ইয়াসীন শোনাও
  | { id: "quran.para"; para: number } // ৩০ নম্বর পারা খোলো; আমপারা
  | { id: "quran.pause" } // থামো
  | { id: "quran.resume" } // আবার চালাও
  | { id: "quran.stop" } // বন্ধ করো (the recitation)
  | { id: "quran.nextSurah" } // পরের সূরা
  | { id: "quran.prevSurah" } // আগের সূরা
  | { id: "quran.continue" } // যেখানে পড়া থেমেছিল
  | { id: "quran.meaning" } // এই আয়াতের অর্থ পড়ে শোনাও
  | { id: "quran.reciter"; reciter?: ReciterId } // ক্বারী বদলাও; `reciter`: the one named (হুসারির কণ্ঠে)
  | { id: "quran.slower" } // আস্তে পড়ো
  | { id: "quran.normalSpeed" } // স্বাভাবিক গতিতে পড়ো
  /* দোয়া ও যিকির */
  | { id: "dua.adhkar"; time: "morning" | "evening" } // সকালের আমল; সন্ধ্যার আমল
  | { id: "dua.occasion"; occasion: DuaOccasion } // সফরের দোয়া
  | { id: "dua.afterSalah" } // নামাজের পরের যিকির
  | { id: "dua.kursi" } // আয়াতুল কুরসি
  | { id: "dua.qul" } // তিন কুল
  | { id: "dua.counter" } // গোনার পর্দা খোলো (it only opens: counting stays tap only)
  /* খোঁজা ও হাদিস */
  | { id: "search"; query: string } // ধৈর্য খোঁজো
  | { id: "hadith.number"; query: string } // বুখারী ১; মুসলিম ইফা ১২২৫ (as said, for parseJump / parseBookQuery)
  | { id: "bookmarks" } // আমার বুকমার্ক
  | { id: "bookmark.this" } // এটা বুকমার্ক করো (the reader's ayah)
  /* কিবলা, তারিখ, রোজা */
  | { id: "qibla" } // কিবলা কোন দিকে
  | { id: "date.today" } // আজ কত তারিখ
  | { id: "date.hijri" } // আজ হিজরি কত তারিখ
  | { id: "date.bangla" } // আজ বাংলা কত তারিখ
  | { id: "fast.sehri" } // সাহরি কখন শেষ
  | { id: "fast.iftar" } // ইফতার কখন
  | { id: "fast.next" } // পরের নফল রোজা কবে
  | { id: "ramadan.left" } // রমজান আর কত দিন বাকি
  /* খতম ও কাযা */
  | { id: "khatm.today" } // আজ কত পারা পড়তে হবে
  | { id: "khatm.done" } // আজকের অংশ পড়া হয়েছে
  | { id: "khatm.start"; days: number | null } // ৩০ দিনে খতম শুরু করো
  | { id: "qada.madeUp"; kind: QadaKind } // ফজরের একটা কাযা আদায় করেছি
  /* রিমাইন্ডার ও সেটিংস */
  | { id: "reminders.pause"; days: number | null; scope: Pause["scope"] } // ৩ দিন রিমাইন্ডার বন্ধ রাখো
  | { id: "reminders.resume" } // রিমাইন্ডার আবার চালু করো
  | { id: "reminders.next" } // পরের রিমাইন্ডার কখন
  | { id: "reminder.set"; deed: string; on: boolean } // তাহাজ্জুদের রিমাইন্ডার বন্ধ করো (deed: content/deeds.ts id)
  | { id: "text.size"; which: "bn" | "ar"; step: 1 | -1 } // লেখা বড় করো; আরবি লেখা ছোট করো
  | { id: "theme"; theme: "dark" | "light" } // অন্ধকার রং; আলো রং
  /* পাতা খোলা */
  | { id: "open"; page: VoicePageId } // কিবলা খোলো; সেটিংস
  /* সাহায্য ও উত্তর */
  | { id: "help" } // কী কী বলা যায়
  | { id: "cancel" } // বাতিল
  | { id: "yes" } // হ্যাঁ (to a question asked)
  | { id: "no" } // না
  | { id: "never"; what: NeverByVoice }; // সব মুছে দাও; ব্যাকআপ ফেরাও; ফজরের কাযা ১০০ লেখো; মাযহাব বদলাও; শেয়ার করো

export type IntentId = Intent["id"];

/**
 * How each request is carried out:
 * - answer: said and shown (maybe with a page opened); nothing changes.
 * - open: a page opened.
 * - now: done at once, with "ফিরিয়ে নিন" after it (ticks, a qada made up, text size, theme, playing…).
 * - ask: asked first ("ঠিক আছে?"), done only on "হ্যাঁ" (a button, or said after pressing the mic again);
 *   nothing changes if the question is left or the page changed.
 * - never: not done by voice; its page is opened for the person to do it there.
 * - control: help, cancel, yes, no.
 * A request that would change something (now, ask) is never guessed: when what was heard isn't clearly it,
 * understand.ts asks which was meant instead.
 */
export type IntentClass = "answer" | "open" | "now" | "ask" | "never" | "control";

export const INTENT_CLASS: Record<IntentId, IntentClass> = {
  "prayer.next": "answer",
  "prayer.today": "answer",
  "prayer.when": "answer",
  "prayer.tick": "now",
  "prayer.untick": "now",
  "prayer.forbidden": "answer",
  "prayer.jumuah": "answer",
  "quran.open": "open",
  "quran.listen": "now",
  "quran.para": "open",
  "quran.pause": "now",
  "quran.resume": "now",
  "quran.stop": "now",
  "quran.nextSurah": "open",
  "quran.prevSurah": "open",
  "quran.continue": "open",
  "quran.meaning": "answer",
  "quran.reciter": "now",
  "quran.slower": "now",
  "quran.normalSpeed": "now",
  "dua.adhkar": "open",
  "dua.occasion": "open",
  "dua.afterSalah": "open",
  "dua.kursi": "open",
  "dua.qul": "open",
  "dua.counter": "open",
  search: "open",
  "hadith.number": "open",
  bookmarks: "open",
  "bookmark.this": "now",
  qibla: "answer",
  "date.today": "answer",
  "date.hijri": "answer",
  "date.bangla": "answer",
  "fast.sehri": "answer",
  "fast.iftar": "answer",
  "fast.next": "answer",
  "ramadan.left": "answer",
  "khatm.today": "answer",
  "khatm.done": "now",
  "khatm.start": "ask",
  "qada.madeUp": "now",
  "reminders.pause": "ask",
  "reminders.resume": "now",
  "reminders.next": "answer",
  "reminder.set": "ask",
  "text.size": "now",
  theme: "now",
  open: "open",
  help: "control",
  cancel: "control",
  yes: "control",
  no: "control",
  never: "never",
};

/* ───────────────────────────── understanding ───────────────────────────── */

/** What understand() is told besides what was heard. */
export type UnderstandContext = {
  lang: VoiceLang;
  page: VoicePage;
  /** The surah open in the reader (page "quran"), for "এই সূরা", "পরের সূরা", "আয়াত ২৫৫". */
  surah: number | null;
  /** A question waits for its answer: "হ্যাঁ" and "না" (and their many forms) are listened for first. */
  pending: boolean;
};

/**
 * What was meant, from all the versions heard (`heard`: the version the choice came from, shown as "শুনেছি: …").
 * - intent: one request, clearly.
 * - choose: two or more close ("সূরা আল-কাহফ (১৮)" / "সূরা ক্বাফ (৫০)"), or a change not clearly meant: the
 *   person picks or says it again. Never more than three options.
 * - religious: a question about the religion's rulings ("…জায়েজ কি না", "…কিভাবে পড়তে হয়"): the app gives
 *   no answer of its own, only its verified passages on `topic` (the question's subject words) and the advice to
 *   ask a scholar.
 * - search: no request fits, but the words can be looked up (searched for `query`).
 * - none: nothing usable was heard.
 */
export type Understood =
  | { kind: "intent"; intent: Intent; heard: string }
  | { kind: "choose"; options: Intent[]; heard: string }
  | { kind: "religious"; topic: string; heard: string }
  | { kind: "search"; query: string; heard: string }
  | { kind: "none"; heard: string };

/* ───────────────────────────── answering ───────────────────────────── */

/**
 * What planFor() is told. `app` is the store's state as it is now; `reader` and `listening` are read by the
 * sheet when the mic is pressed (before it pauses any recitation to hear).
 */
export type PlanContext = {
  lang: VoiceLang;
  now: Date;
  app: AppState;
  page: VoicePage;
  /** The Quran reader on screen: its surah, the ayah being listened to or else the one at the top of the screen, and its player. */
  reader: { surah: number; ayah: number | null; state: "playing" | "paused" | "idle" } | null;
  /** The phone's recitation player (it goes on off the reader's page too), as it was when the mic was pressed. */
  listening: { surah: number; ayah: number; state: "playing" | "paused" } | null;
  /** The question waiting for হ্যাঁ/না, if one is. */
  pending: PendingAsk | null;
};

/** A button in the sheet that does what saying it would: a choice between close requests, or a suggestion. */
export type Choice = { label: string; intent: Intent };

/** A change asked about first: `question` is said, the buttons are `yes` and `no`, `done` is said once it is done. */
export type PendingAsk = { question: string; note?: string; yes: string; no: string; effect: Effect; done: string };

/**
 * The answer to show and say. `say` is said aloud when answers are spoken (never Arabic, never a qada count or
 * whether any are left, never anything the screen doesn't show); `note` is only shown.
 */
export type Plan = {
  say: string;
  note?: string;
  /** A page to open (an app href from lib/hrefs.ts and the pages' own constants), as the answer shows. */
  href?: string;
  /** Done at once (class "now"); the sheet then offers "ফিরিয়ে নিন". */
  effect?: Effect;
  /** Asked first (class "ask"); `say` is the question. */
  ask?: PendingAsk;
  /** Close requests to pick from (or how many days): tapped or said. */
  choices?: Choice[];
  /** Things to try (after "বুঝতে পারিনি", and in help). */
  suggestions?: Choice[];
  /** The sheet closes once the answer is shown ("বাতিল"). */
  close?: boolean;
};

/**
 * A change voice makes, as data: components/voice applies it through the store's own functions (the same ones
 * the buttons use) and keeps what takes it back.
 */
export type Effect =
  | { kind: "tick"; day: string; prayer: PrayerName; on: boolean } // toggleTrack, only if not already so
  | { kind: "qadaMadeUp"; what: QadaKind; today: string } // qadaMadeUp(what, today); back: qadaMadeUp(what, today, -1)
  | { kind: "settings"; patch: Partial<Settings> } // updateSettings (text sizes, a deed's reminder, …)
  | { kind: "theme"; theme: AppState["theme"] }
  | { kind: "listenRate"; rate: 0.8 | 1 } // setListen({ rate })
  | { kind: "reciter"; id: ReciterId } // setReciter
  | { kind: "pause"; pause: Pause | null; today: string; day: string } // setPause
  | { kind: "khatmStart"; plan: Khatm } // startKhatm (back: the plan there was before, or none)
  | { kind: "khatmMark"; para: number; read: boolean; today: string } // markKhatm
  | { kind: "bookmark"; key: string; on: boolean } // the bookmarks list ("q:2:255")
  | { kind: "play"; surah: number; ayah: number } // the reader's player from that ayah (its page opened first if need be)
  | { kind: "listen"; action: "pause" | "resume" | "stop" } // the phone's recitation player
  | { kind: "speakMeaning"; surah: number; ayah: number }; // the meaning shown for that ayah, read in the phone's Bengali voice
