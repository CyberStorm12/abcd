/**
 * Every line voice control says or shows, as one shape for both of its languages: say-bn.ts (Bengali) and
 * say-en.ts (English) each fill it in, and plan.ts picks one by the person's "ভয়েসের ভাষা". Keeping them to one
 * shape means a line can't be added in one language and forgotten in the other.
 *
 * What a line may hold: anything said must be speakable by the phone's voice (times as "বিকেল ৩টা ৩৫" or
 * "3:35 pm", Bengali digits in Bengali), never Arabic script, never a symbol like "°", and never a qada count or
 * whether any are left. The `…Note` lines are only shown, so they may.
 */
import type { FastKind, PrayerName } from "@/content/deeds";
import type { BanglaDate } from "@/lib/bangla-date";
import type { BookQuery } from "@/lib/book-numbers";
import type { Hijri } from "@/lib/hijri";
import type { ReciterId } from "@/lib/recitation";
import type { Occurrence } from "@/lib/schedule";
import type { Pause } from "@/lib/settings";
import type { AppState, QadaKind } from "@/lib/store";
import type { DuaOccasion, Intent, VoicePageId } from "./types";

/** The part of the day a time is said with: রাত, ভোর, সকাল, দুপুর, বিকেল, সন্ধ্যা (facts.ts periodOf). */
export type Period = "night" | "dawn" | "morning" | "noon" | "afternoon" | "evening";

/** A moment where the user lives: hour (0–23), minute, its part of the day, and calendar days after today. */
export type Clock = { h: number; m: number; period: Period; day: number };

/** A reminder still to come: its name and when. */
export type Named = { name: string; c: Clock };

export type Words = {
  /* ── what every answer may need ── */
  /** No place chosen: the area is needed (the area settings are opened). */
  needPlace(): string;
  /** A time the sun doesn't give at the user's place today (far north). */
  noTimes(): string;

  /* ── prayers ── */
  /** "আসর, বিকেল ৩টা ৩৫। আর ৪০ মিনিট বাকি।" (`wait` null: no wait counted, while reminders are paused). */
  prayerAt(p: PrayerName, c: Clock, wait: number | null): string;
  /** Note: the prayer due now, unticked, with what is left of its time (null for Isha, whose end is never named). */
  runningNote(p: PrayerName, left: number | null): string;
  /** The prayer asked about is running: when it began, what is left (null for Isha). */
  prayerRunning(p: PrayerName, start: Clock, left: number | null): string;
  /** The prayer asked about began (while reminders are paused, nothing more is said of it). */
  prayerBegan(p: PrayerName, start: Clock): string;
  /** Note: the middle of the night, while Isha runs and it is ahead. */
  midnightNote(c: Clock): string;
  /**
   * When a prayer's time runs out, asked before it begins ("আসর কখন শেষ"): when it begins and when it ends, so the
   * start is never heard as the end. Never for Isha, whose end the app never names.
   */
  prayerWindow(p: PrayerName, start: Clock, end: Clock): string;
  /** When the prayer running now ends, while reminders are paused (no wait is counted then). */
  prayerEnd(p: PrayerName, end: Clock): string;
  /** When Isha begins, for a question about its end (its end is never named; the middle of the night is the note). */
  prayerStarts(p: PrayerName, start: Clock): string;
  /** The day's five times, bare: "ফজর ৫টা ০৬, যোহর ১১টা ৫০, …". */
  todayTimes(list: { p: PrayerName; c: Clock }[]): string;
  areaNote(label: string): string;
  /** `late`: the prayer day is yesterday's (before today's Fajr). */
  ticked(p: PrayerName, late: boolean): string;
  tickAlready(p: PrayerName, late: boolean): string;
  notBegun(p: PrayerName, start: Clock): string;
  unticked(p: PrayerName, late: boolean): string;
  untickNone(p: PrayerName, late: boolean): string;
  /** Muslim 831's three moments today, as bare times. */
  forbidden(sunrise: Clock, noon: Clock, sunset: Clock): string;
  forbiddenNote(): string;
  /** `day`: days until that Friday (0 today); `key` its date; its Dhuhr; the mosque's Jumu'ah jamaat if set. */
  jumuah(day: number, key: string, dhuhr: Clock, begun: boolean, jamaat: Clock | null): string;

  /* ── the Quran ── */
  noSurah(): string;
  surahOpened(s: number): string;
  ayahOpened(s: number, a: number): string;
  /** An ayah the surah doesn't have: how many it has; the surah is opened. */
  ayahMissing(s: number, count: number): string;
  /** "সূরা ইয়াসীন শুরু হচ্ছে।" (from ayah 1), or from a later ayah. */
  listening(s: number, from: number): string;
  reciterNote(id: ReciterId): string;
  paraOpened(para: number, s: number, a: number): string;
  noPara(): string;
  continueFrom(s: number, a: number): string;
  noLastRead(): string;
  noSurahHere(): string;
  lastSurah(): string;
  firstSurah(): string;
  nothingPlaying(): string;
  alreadyPaused(): string;
  alreadyPlaying(): string;
  /** The player's controls: pausing and stopping are said; going on again is only shown (the recitation is heard). */
  pausedNote(): string;
  resumedNote(): string;
  stoppedNote(): string;
  /** Only shown: the meaning itself is then read aloud. */
  meaningNote(s: number, a: number): string;
  noAyahHere(): string;
  reciterChanged(id: ReciterId): string;
  /** The reciter asked for is the one already reciting. */
  reciterAlready(id: ReciterId): string;
  /** Note: what kind of recitation it is, when it isn't the usual one. */
  reciterKind(id: ReciterId): string | null;
  /** The meaning's reading speed ("অর্থসহ", listen-plan.ts): 0.8 or 1. */
  rateSet(rate: 0.8 | 1): string;
  rateAlready(rate: 0.8 | 1): string;
  /** Note: the speed matters once the meaning is read after each ayah. */
  rateNote(): string;

  /* ── duas and dhikr ── */
  adhkarOpened(): string;
  duaShown(o: DuaOccasion): string;
  afterSalah(): string;
  kursi(): string;
  qul(): string;
  counterOpened(): string;
  counterNote(): string;

  /* ── search, hadith, bookmarks ── */
  searching(q: string): string;
  /** A query the phone's voice can't say (Arabic script): it is shown in the note instead. */
  searchingUnsaid(): string;
  searchEmpty(): string;
  searchNote(q: string): string;
  /** A Bengali book's number ("সহীহ বুখারী, আধুনিক প্রকাশনী ৬৯৫।"), looked up by the search page. */
  bookNumber(b: BookQuery): string;
  hadithNumber(collection: string, ref: string): string;
  jumpOpened(): string;
  bookmarksShown(): string;
  bookmarkCount(n: number): string;
  noBookmarks(): string;
  bookmarked(s: number, a: number): string;
  bookmarkAlready(s: number, a: number): string;

  /* ── qibla and dates ── */
  /** `direction`: qibla.ts directionWords ("পশ্চিমে, একটু উত্তর ঘেঁষে"). */
  qibla(direction: string): string;
  qiblaNote(bearing: number): string;
  nearKaaba(): string;
  todayIs(key: string): string;
  otherDates(h: Hijri, bangla: BanglaDate | null): string;
  hijriIs(h: Hijri): string;
  banglaIs(b: BanglaDate): string;
  banglaNotHere(): string;

  /* ── fasts and Ramadan ── */
  /** `c.day`: 0 today's, 1 tomorrow's. */
  sehriEnds(c: Clock): string;
  iftarAt(c: Clock): string;
  /** Note: they are the times for anyone fasting that day, not a word on whether it is a fast day. */
  fastTimesNote(sehri: Clock, iftar: Clock): string;
  nextFast(day: number, key: string): string;
  nextFastNote(kind: FastKind, sehri: Clock): string;
  noFastAhead(): string;
  ramadanDay(day: number): string;
  ramadanIn(days: number, key: string): string;
  moonNote(): string;

  /* ── khatm ── */
  noKhatm(): string;
  khatmToday(paras: number[]): string;
  khatmTodayDone(): string;
  khatmComplete(): string;
  khatmNote(done: number, para: number, s: number, a: number): string;
  /** Today's paras still to read, now marked read; `completes`: the khatm is complete with them. */
  khatmMarked(paras: number[], completes: boolean): string;
  /** The question: a plan of `days` days ending on `end` (with its year when not `today`'s). */
  khatmAsk(days: number, end: string, today: string): string;
  khatmAskNote(days: number, replacing: boolean): string;
  khatmYes(): string;
  khatmStarted(paras: number[]): string;
  khatmBadDays(): string;
  khatmTooLong(max: number): string;

  /* ── qada (never a count aloud, nor whether any are left) ── */
  qadaOff(): string;
  qadaUnchanged(kind: QadaKind): string;
  qadaNoneLeftNote(kind: QadaKind): string;
  qadaMadeUp(kind: QadaKind): string;
  qadaLeftNote(kind: QadaKind, left: number): string;

  /* ── reminders (a pause never asks why) ── */
  pauseHowLong(): string;
  pauseAsk(scope: Pause["scope"], until: string): string;
  /** Note: the days it covers, and the day they come back by themselves. */
  pauseSpan(days: number, until: string, back: string): string;
  pauseLimit(max: number): string;
  pauseReplaces(p: Pause): string;
  pauseSehriAlarm(): string;
  pauseYes(): string;
  pauseDone(scope: Pause["scope"], until: string): string;
  pauseAlready(p: Pause): string;
  resumeNone(): string;
  resumed(): string;
  reminderName(o: Occurrence): string;
  nextReminder(name: string, c: Clock): string;
  laterReminders(items: Named[]): string;
  noDeeds(): string;
  noRemindersSoon(): string;
  remindersPaused(p: Pause): string;
  unknownDeed(): string;
  deedAlready(id: string, on: boolean): string;
  deedAsk(id: string, on: boolean): string;
  deedBlurb(id: string): string | null;
  deedYes(on: boolean): string;
  deedDone(id: string, on: boolean): string;

  /* ── settings ── */
  textChanged(which: "bn" | "ar", step: 1 | -1): string;
  textAtEnd(which: "bn" | "ar", step: 1 | -1): string;
  textNote(scale: number): string;
  themeSet(theme: Exclude<AppState["theme"], "system">): string;
  themeAlready(theme: Exclude<AppState["theme"], "system">): string;

  /* ── pages, and what voice never does ── */
  opened(page: VoicePageId): string;
  never(): string;
  neverShare(): string;

  /* ── the conversation ── */
  /** Asking which of `count` requests was meant (one: whether it was). */
  choose(count: number): string;
  /** The fixed line for a question of rulings: the app answers none itself. */
  religious(): string;
  none(): string;
  help(): string;
  cancel(): string;
  notAsked(): string;
  declined(): string;
  /** The "না" button of a question. */
  noButton(): string;
  /** A button's label for a request ("পরের নামাজ কখন", "সূরা আল-কাহফ (১৮)", "৩ দিন"); `long` where it sits beside other kinds. */
  label(intent: Intent, long: boolean): string;
};
