/**
 * The answer to what was meant (types.ts Understood): what to say, show, open, do or ask (types.ts Plan). Pure:
 * nothing here writes to the store, touches the page, listens or fetches; components/voice carries the answer
 * out. Every fact comes from the app's own code, worked out as its pages work it out (facts.ts), and every line
 * from say-bn.ts or say-en.ts by the person's "ভয়েসের ভাষা".
 *
 * Its rules: no answer about the religion is made up (a question of rulings gets the fixed line and the app's
 * own verified passages); a change is never guessed (understand.ts asks which was meant); what is said is never
 * Arabic, never a symbol, never a qada count or whether any are left; a pause of the reminders never asks why.
 */
import type { PrayerName } from "@/content/deeds";
import { AYAH_COUNTS } from "@/content/surah-names";
import { banglaDate, showsBanglaDate } from "@/lib/bangla-date";
import { parseBookQuery } from "@/lib/book-numbers";
import { hijriOf } from "@/lib/hijri";
import { nextReminders, sunMoments } from "@/lib/home";
import { quranHref } from "@/lib/hrefs";
import { KHATM_HREF, KHATM_MAX_DAYS, PARAS, PARA_START, endAfter, khatmDay, khatmOf, markPara, newKhatm } from "@/lib/khatm";
import { listenPrefs } from "@/lib/listen-plan";
import { PAUSE_DAYS, PAUSE_MAX_DAYS, activePause, localToday, pauseUntil } from "@/lib/pause";
import { dayTimes, prayerDayOf, timeSettings } from "@/lib/prayer";
import { qadaOf } from "@/lib/qada";
import { NEAR_KAABA_KM, directionWords, kaabaDistanceKm, qiblaBearing } from "@/lib/qibla";
import { RECITER_IDS, reciterOf } from "@/lib/recitation";
import { deedOf } from "@/lib/schedule";
import { parseJump } from "@/lib/search-shared";
import { PRAYERS, type Pause } from "@/lib/settings";
import { hasArabic } from "@/lib/speech";
import type { AppState } from "@/lib/store";
import { IS_APP } from "@/lib/target";
import { addDays, dayIndex, parseYmd, ymdIn, ymdKey } from "@/lib/time";
import { alarmPrefs } from "@/lib/wake-plan";
import {
  ayahHere,
  bookmarkKeys,
  clockOf,
  isSurah,
  jumuahOf,
  lastReadOf,
  morningNow,
  nextFast,
  nextPrayer,
  nextStart,
  playerState,
  prayerFacts,
  ramadanFacts,
  surahHere,
  tickedOn,
  valid,
  zoneOf,
  type PrayerFacts,
} from "./facts";
import {
  ADHKAR_HREF,
  AREA_HREF,
  BACKUP_HREF,
  BOOKMARKS_HREF,
  COUNTER_HREF,
  DEEDS_HREF,
  KURSI_HREF,
  PAGE_HREF,
  QADA_HREF,
  QIBLA_HREF,
  QUL_HREF,
  QURAN_HREF,
  SEARCH_HREF,
  VOICE_HELP_HREF,
  duaHref,
  searchHref,
} from "./plan-hrefs";
import type { Words } from "./plan-words";
import { BN } from "./say-bn";
import { EN } from "./say-en";
import type { Choice, Intent, Plan, PlanContext, Understood, VoiceLang } from "./types";

/** The lines in the person's voice language. */
const wordsFor = (lang: VoiceLang): Words => (lang === "en" ? EN : BN);

/* ───────────────────────────── what is said ───────────────────────────── */

/** Arabic script (lib/speech.ts hasArabic's ranges): the phone's voice never reads it. */
const ARABIC_RUN = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]+/g;

/** A line as the phone's voice may say it: no Arabic script and no degree sign, whatever a line was given. */
function spoken(text: string): string {
  return text
    .replace(ARABIC_RUN, " ")
    .replace(/°/g, "")
    .replace(/[ \t ]{2,}/g, " ")
    .replace(/[ \t ]+([,।.?!])/g, "$1")
    .trim();
}

/** What an answer may carry besides its line; a missing or empty part is left out. */
type Extra = {
  note?: string | null;
  href?: string | null;
  effect?: Plan["effect"] | null;
  ask?: Plan["ask"] | null;
  choices?: Choice[] | null;
  suggestions?: Choice[] | null;
  close?: boolean;
};

function answer(say: string, extra: Extra = {}): Plan {
  const p: Plan = { say };
  if (extra.note) p.note = extra.note;
  if (extra.href) p.href = extra.href;
  if (extra.effect) p.effect = extra.effect;
  if (extra.ask) p.ask = extra.ask;
  if (extra.choices?.length) p.choices = extra.choices;
  if (extra.suggestions?.length) p.suggestions = extra.suggestions;
  if (extra.close) p.close = true;
  return p;
}

/** Everything said, made safe to say (the question and its "done" line too). */
function clean(p: Plan): Plan {
  const out: Plan = { ...p, say: spoken(p.say) };
  if (p.ask) out.ask = { ...p.ask, question: spoken(p.ask.question), done: spoken(p.ask.done) };
  return out;
}

/* ───────────────────────────── shared answers ───────────────────────────── */

/** No place chosen: the area is needed, and its settings are opened. */
const needPlace = (w: Words) => answer(w.needPlace(), { href: AREA_HREF });

const choice = (intent: Intent, w: Words, long: boolean): Choice => ({ label: w.label(intent, long), intent });

/** What to try: the next prayer, the morning's amal before noon where the person lives (else the evening's), the qibla. */
function suggestionsFor(ctx: PlanContext, w: Words): Choice[] {
  const time = morningNow(ctx.now, zoneOf(ctx.app.settings)) ? "morning" : "evening";
  const list: Intent[] = [{ id: "prayer.next" }, { id: "dua.adhkar", time }, { id: "qibla" }];
  return list.map((i) => choice(i, w, false));
}

/** The search page looking up `q` (what can't be said, in Arabic script, is only shown). */
function searchPlan(q: string, w: Words): Plan {
  const query = q.trim().replace(/\s+/g, " ");
  if (!query) return answer(w.searchEmpty(), { href: SEARCH_HREF });
  if (hasArabic(query)) return answer(w.searchingUnsaid(), { note: w.searchNote(query), href: searchHref(query) });
  return answer(w.searching(query), { href: searchHref(query) });
}

/** The prayers ticked, whatever an older state holds (home.ts reads `tracks[day] ?? []`). */
function tracksOf(app: AppState): Record<string, AppState["tracks"][string]> {
  const out: Record<string, AppState["tracks"][string]> = {};
  const t = app.tracks && typeof app.tracks === "object" ? app.tracks : {};
  for (const day of Object.keys(t)) out[day] = tickedOn(app, day);
  return out;
}

/* ───────────────────────────── the prayers ───────────────────────────── */

function prayerPlan(intent: Extract<Intent, { id: `prayer.${string}` }>, ctx: PlanContext, w: Words): Plan {
  const { app, now } = ctx;
  if (intent.id === "prayer.untick") return untickPlan(intent.prayer, ctx, w);
  const f = prayerFacts(app, now);
  if (!f) return needPlace(w);
  const clock = (d: Date) => clockOf(d, f.tz, f.ts, f.today);
  const leftOf = (p: PrayerName) => (p === "isha" ? null : f.t.ends[p].getTime() - now.getTime());
  switch (intent.id) {
    case "prayer.next": {
      const next = nextPrayer(f, now);
      if (!next) return answer(w.noTimes());
      const r = f.running;
      return answer(w.prayerAt(next.prayer, clock(next.at), f.paused ? null : next.at.getTime() - now.getTime()), {
        // as the home's card leads with it: the prayer due now, while it isn't ticked (never while paused)
        note: !f.paused && r && !f.ticked.includes(r) ? w.runningNote(r, leftOf(r)) : null,
      });
    }
    case "prayer.when": {
      const p = intent.prayer;
      const midnight = (night: Date) => (valid(night) && now < night ? w.midnightNote(clock(night)) : null);
      if (f.running === p) {
        const start = clock(f.t[p]);
        // asked when it ends while reminders are paused: its end, with no wait counted (never Isha's end)
        if (f.paused && intent.end && p !== "isha" && valid(f.t.ends[p])) return answer(w.prayerEnd(p, clock(f.t.ends[p])));
        if (f.paused) return answer(w.prayerBegan(p, start), { note: intent.end && p === "isha" ? midnight(f.t.middleOfNight) : null });
        return answer(w.prayerRunning(p, start, leftOf(p)), { note: p === "isha" ? midnight(f.t.middleOfNight) : null });
      }
      const at = nextStart(f, p, now);
      if (!at) return answer(w.noTimes());
      if (intent.end) {
        // "আসর কখন শেষ" before Asr: when it begins and when it ends, so the start is never taken for the end. The
        // prayer's next time is the prayer day's, else the next day's; Isha's end is never named, only the
        // middle of the night that follows it (as the home's card)
        const day = at === f.t[p] ? f.t : f.next;
        if (p === "isha") return answer(w.prayerStarts(p, clock(at)), { note: midnight(day.middleOfNight) });
        if (valid(day.ends[p])) return answer(w.prayerWindow(p, clock(at), clock(day.ends[p])));
      }
      return answer(w.prayerAt(p, clock(at), f.paused ? null : at.getTime() - now.getTime()));
    }
    case "prayer.today": {
      const t = dayTimes(f.ts, f.today);
      const list = PRAYERS.filter((p) => valid(t[p])).map((p) => ({ p, c: clock(t[p]) }));
      if (!list.length) return answer(w.noTimes());
      return answer(w.todayTimes(list), { note: w.areaNote(f.place.label) });
    }
    case "prayer.tick":
      return tickPlan(intent.prayer, f, ctx, w);
    case "prayer.forbidden": {
      const m = sunMoments(f.ts, f.today);
      if (!valid(m.sunrise) || !valid(m.noon) || !valid(m.sunset)) return answer(w.noTimes());
      return answer(w.forbidden(clock(m.sunrise), clock(m.noon), clock(m.sunset)), { note: w.forbiddenNote() });
    }
    case "prayer.jumuah": {
      const j = jumuahOf(f, app.settings, now);
      if (!valid(j.dhuhr)) return answer(w.noTimes());
      return answer(w.jumuah(j.day, ymdKey(j.ymd), clock(j.dhuhr), j.begun, j.jamaat && valid(j.jamaat) ? clock(j.jamaat) : null));
    }
  }
}

/** "আসর পড়েছি": the prayer day's tick (as the home's card ticks it), once its time has begun. */
function tickPlan(p: PrayerName, f: PrayerFacts, ctx: PlanContext, w: Words): Plan {
  const now = ctx.now;
  const clock = (d: Date) => clockOf(d, f.tz, f.ts, f.today);
  // before today's Fajr the prayer day is yesterday's, but "ফজর" then means the one ahead: nothing is ticked
  if (f.late && p === "fajr") return valid(f.next.fajr) ? answer(w.notBegun(p, clock(f.next.fajr))) : answer(w.noTimes());
  if (f.ticked.includes(p)) return answer(w.tickAlready(p, f.late));
  const start = f.t[p];
  if (!valid(start)) return answer(w.noTimes());
  if (start > now) return answer(w.notBegun(p, clock(start)));
  return answer(w.ticked(p, f.late), { effect: { kind: "tick", day: f.dayKey, prayer: p, on: true } });
}

/** "আসরের টিক তুলে দাও": the prayer day's tick taken off, if there is one. */
function untickPlan(p: PrayerName, ctx: PlanContext, w: Words): Plan {
  const s = ctx.app.settings;
  const dayKey = ymdKey(prayerDayOf(s, ctx.now));
  const late = dayKey !== localToday(s, ctx.now);
  if (!tickedOn(ctx.app, dayKey).includes(p)) return answer(w.untickNone(p, late));
  return answer(w.unticked(p, late), { effect: { kind: "tick", day: dayKey, prayer: p, on: false } });
}

/* ───────────────────────────── the Quran ───────────────────────────── */

const ayahIn = (s: number, a: number | null): a is number => a !== null && Number.isInteger(a) && a >= 1 && a <= AYAH_COUNTS[s - 1];

function quranPlan(intent: Extract<Intent, { id: `quran.${string}` }>, ctx: PlanContext, w: Words): Plan {
  const { app } = ctx;
  switch (intent.id) {
    case "quran.open": {
      const { surah: s, ayah: a } = intent;
      if (!isSurah(s)) return answer(w.noSurah());
      if (a === null) return answer(w.surahOpened(s), { href: quranHref(s) });
      if (!ayahIn(s, a)) return answer(w.ayahMissing(s, AYAH_COUNTS[s - 1]), { href: quranHref(s) });
      return answer(w.ayahOpened(s, a), { href: quranHref(s, a) });
    }
    case "quran.listen": {
      const { surah: s, ayah: a } = intent;
      if (!isSurah(s)) return answer(w.noSurah());
      // an ayah the surah doesn't have: its page is opened, nothing is played from a guess
      if (a !== null && !ayahIn(s, a)) return answer(w.ayahMissing(s, AYAH_COUNTS[s - 1]), { href: quranHref(s) });
      const from = a ?? 1;
      return answer(w.listening(s, from), {
        note: w.reciterNote(reciterOf(app.reciter)),
        href: quranHref(s, from > 1 ? from : undefined),
        effect: { kind: "play", surah: s, ayah: from },
      });
    }
    case "quran.para": {
      const para = intent.para;
      if (!Number.isInteger(para) || para < 1 || para > PARAS) return answer(w.noPara());
      const [s, a] = PARA_START[para - 1];
      return answer(w.paraOpened(para, s, a), { href: quranHref(s, a > 1 ? a : undefined) });
    }
    case "quran.continue": {
      const at = lastReadOf(app);
      if (!at) return answer(w.noLastRead(), { href: QURAN_HREF });
      return answer(w.continueFrom(at.surah, at.ayah), { href: quranHref(at.surah, at.ayah) });
    }
    case "quran.nextSurah":
    case "quran.prevSurah": {
      const here = surahHere(ctx, app);
      if (here === null) return answer(w.noSurahHere(), { href: QURAN_HREF });
      const to = here + (intent.id === "quran.nextSurah" ? 1 : -1);
      if (to > 114) return answer(w.lastSurah());
      if (to < 1) return answer(w.firstSurah());
      return answer(w.surahOpened(to), { href: quranHref(to) });
    }
    case "quran.pause": {
      const state = playerState(ctx);
      // "থামো" says nothing (the spec: "কিছু বলবে না, শুধু থামবে"): the line is only shown
      if (state === "playing") return answer("", { note: w.pausedNote(), effect: { kind: "listen", action: "pause" } });
      return answer(state === "paused" ? w.alreadyPaused() : w.nothingPlaying());
    }
    case "quran.resume": {
      const state = playerState(ctx);
      // nothing is said over the recitation as it goes on: the line is only shown
      if (state === "paused") return answer("", { note: w.resumedNote(), effect: { kind: "listen", action: "resume" } });
      if (state === "playing") return answer(w.alreadyPlaying());
      const r = ctx.reader;
      if (r && r.state === "idle" && isSurah(r.surah)) {
        const from = ayahIn(r.surah, r.ayah) ? r.ayah : 1;
        return answer(w.listening(r.surah, from), { note: w.reciterNote(reciterOf(app.reciter)), effect: { kind: "play", surah: r.surah, ayah: from } });
      }
      return answer(w.nothingPlaying());
    }
    case "quran.stop": {
      const state = playerState(ctx);
      if (state === "playing" || state === "paused") return answer(w.stoppedNote(), { effect: { kind: "listen", action: "stop" } });
      return answer(w.nothingPlaying());
    }
    case "quran.meaning": {
      const at = ayahHere(ctx);
      if (!at) return answer(w.noAyahHere());
      // the meaning itself is then read aloud: this line is only shown
      return answer("", { note: w.meaningNote(at.surah, at.ayah), effect: { kind: "speakMeaning", surah: at.surah, ayah: at.ayah } });
    }
    case "quran.reciter": {
      // the reciter named ("হুসারির কণ্ঠে"), else the next of them
      const now = reciterOf(app.reciter);
      const named = intent.reciter && RECITER_IDS.includes(intent.reciter) ? intent.reciter : null;
      if (named === now) return answer(w.reciterAlready(now), { note: w.reciterKind(now) });
      const next = named ?? RECITER_IDS[(RECITER_IDS.indexOf(now) + 1) % RECITER_IDS.length];
      return answer(w.reciterChanged(next), { note: w.reciterKind(next), effect: { kind: "reciter", id: next } });
    }
    case "quran.slower":
    case "quran.normalSpeed": {
      const prefs = listenPrefs(app.listen);
      const rate = intent.id === "quran.slower" ? 0.8 : 1;
      if (prefs.rate === rate) return answer(w.rateAlready(rate));
      return answer(w.rateSet(rate), { note: prefs.meaning ? null : w.rateNote(), effect: { kind: "listenRate", rate } });
    }
  }
}

/* ───────────────────────────── duas, search, bookmarks ───────────────────────────── */

/** The surah and ayah, or the collection and number, a jump's link opens (lib/hrefs.ts quranHref, hadithHref). */
function jumpSay(href: string, w: Words): string {
  const quran = /^\/quran\/(\d{1,3})\/?(?:#(\d{1,3}))?$/.exec(href);
  if (quran) {
    const s = Number(quran[1]);
    const a = quran[2] ? Number(quran[2]) : null;
    if (isSurah(s)) return ayahIn(s, a) ? w.ayahOpened(s, a) : w.surahOpened(s);
  }
  const hadith = /^\/hadith\/(?:view\/?\?c=([a-z0-9]+)&r=([^&#]+)|([a-z0-9]+)\/([^/?#]+)\/?)$/.exec(href);
  if (hadith) {
    try {
      return w.hadithNumber(hadith[1] ?? hadith[3], decodeURIComponent(hadith[2] ?? hadith[4]));
    } catch {
      /* a broken escape: said plainly below */
    }
  }
  return w.jumpOpened();
}

function bookmarksPlan(app: AppState, w: Words): Plan {
  const keys = bookmarkKeys(app.bookmarks);
  if (!keys.length) return answer(w.noBookmarks(), { href: QURAN_HREF });
  return answer(w.bookmarksShown(), { note: w.bookmarkCount(keys.length), href: BOOKMARKS_HREF });
}

/* ───────────────────────────── qibla, dates, fasts ───────────────────────────── */

function qiblaPlan(app: AppState, w: Words): Plan {
  const place = app.settings.place;
  if (!place) return needPlace(w);
  if (kaabaDistanceKm(place.lat, place.lng) < NEAR_KAABA_KM) return answer(w.nearKaaba(), { href: QIBLA_HREF });
  const b = qiblaBearing(place.lat, place.lng);
  return answer(w.qibla(directionWords(b)), { note: w.qiblaNote(b), href: QIBLA_HREF });
}

function datePlan(id: "date.today" | "date.hijri" | "date.bangla", ctx: PlanContext, w: Words): Plan {
  const s = ctx.app.settings;
  const tz = zoneOf(s);
  const today = ymdIn(ctx.now, tz);
  // as the home's date line has them (components/today.tsx)
  const hijri = hijriOf(ctx.now, tz, s.hijriAdjust);
  const bangla = showsBanglaDate(s.place?.tz) ? banglaDate(today) : null;
  switch (id) {
    case "date.today":
      return answer(w.todayIs(ymdKey(today)), { note: w.otherDates(hijri, bangla) });
    case "date.hijri":
      return answer(w.hijriIs(hijri));
    case "date.bangla":
      if (!s.place) return needPlace(w);
      return bangla ? answer(w.banglaIs(bangla)) : answer(w.banglaNotHere());
  }
}

/** Sehri's end and iftar: today's while still ahead, else tomorrow's, for anyone fasting (no word on whether it is a fast day). */
function fastTimesPlan(which: "sehri" | "iftar", ctx: PlanContext, w: Words): Plan {
  const f = prayerFacts(ctx.app, ctx.now);
  if (!f) return needPlace(w);
  const today = dayTimes(f.ts, f.today);
  const t = ctx.now < today[which] ? today : dayTimes(f.ts, addDays(f.today, 1));
  if (!valid(t.sehri) || !valid(t.iftar)) return answer(w.noTimes());
  const clock = (d: Date) => clockOf(d, f.tz, f.ts, f.today);
  const say = which === "sehri" ? w.sehriEnds(clock(t.sehri)) : w.iftarAt(clock(t.iftar));
  return answer(say, { note: w.fastTimesNote(clock(t.sehri), clock(t.iftar)) });
}

function nextFastPlan(ctx: PlanContext, w: Words): Plan {
  const s = ctx.app.settings;
  const place = s.place;
  if (!place) return needPlace(w);
  const fast = nextFast(s, ctx.now);
  if (!fast) return answer(w.noFastAhead(), { href: DEEDS_HREF });
  const today = ymdIn(ctx.now, place.tz);
  const day = dayIndex(fast.ymd) - dayIndex(today);
  return answer(w.nextFast(day, ymdKey(fast.ymd)), {
    note: valid(fast.sehri) ? w.nextFastNote(fast.occasion, clockOf(fast.sehri, place.tz, timeSettings(s, place), today)) : null,
  });
}

function ramadanPlan(ctx: PlanContext, w: Words): Plan {
  const r = ramadanFacts(ctx.app.settings, ctx.now);
  if ("day" in r) return answer(w.ramadanDay(r.day));
  return answer(w.ramadanIn(r.days, ymdKey(r.start)), { note: w.moonNote() });
}

/* ───────────────────────────── khatm and qada ───────────────────────────── */

function khatmPlan(intent: Extract<Intent, { id: `khatm.${string}` }>, ctx: PlanContext, w: Words): Plan {
  const app = ctx.app;
  const today = localToday(app.settings, ctx.now);
  const k = khatmOf(app.khatm);
  if (intent.id === "khatm.start") {
    const n = intent.days ?? 30;
    if (!Number.isInteger(n) || n < 1) return answer(w.khatmBadDays());
    if (n > KHATM_MAX_DAYS) return answer(w.khatmTooLong(KHATM_MAX_DAYS));
    const plan = newKhatm(today, endAfter(today, n), 1);
    const replacing = Boolean(k && !khatmDay(k, today).complete);
    const question = w.khatmAsk(n, plan.end, today);
    return answer(question, {
      ask: {
        question,
        note: w.khatmAskNote(n, replacing),
        yes: w.khatmYes(),
        no: w.noButton(),
        effect: { kind: "khatmStart", plan },
        done: w.khatmStarted(khatmDay(plan, today).today),
      },
    });
  }
  if (!k) return answer(w.noKhatm(), { href: KHATM_HREF });
  const d = khatmDay(k, today);
  if (d.complete) return answer(w.khatmComplete());
  if (!d.left.length) return answer(w.khatmTodayDone());
  if (intent.id === "khatm.today") {
    const [s, a] = PARA_START[d.left[0] - 1];
    return answer(w.khatmToday(d.left), { note: w.khatmNote(d.done, d.left[0], s, a) });
  }
  // "আজকের অংশ পড়া হয়েছে": all of today's paras still to read are marked, as one change taken back at once
  const completes = d.done + d.left.length === PARAS;
  if (d.left.length === 1) {
    return answer(w.khatmMarked(d.left, completes), { effect: { kind: "khatmMark", para: d.left[0], read: true, today } });
  }
  const marked = d.left.reduce((plan, para) => markPara(plan, para, true, today), k);
  return answer(w.khatmMarked(d.left, completes), { effect: { kind: "khatmStart", plan: marked } });
}

function qadaPlan(kind: Extract<Intent, { id: "qada.madeUp" }>["kind"], ctx: PlanContext, w: Words): Plan {
  const q = qadaOf(ctx.app.qada, ctx.now.getTime());
  if (!q.on) return answer(w.qadaOff(), { href: QADA_HREF });
  const left = q.left[kind] ?? 0;
  // nothing is said of what is left, either way: the reason is only shown
  if (left <= 0) return answer(w.qadaUnchanged(kind), { note: w.qadaNoneLeftNote(kind) });
  return answer(w.qadaMadeUp(kind), {
    note: w.qadaLeftNote(kind, left - 1),
    effect: { kind: "qadaMadeUp", what: kind, today: localToday(ctx.app.settings, ctx.now) },
  });
}

/* ───────────────────────────── reminders ───────────────────────────── */

function pausePlan(intent: Extract<Intent, { id: "reminders.pause" }>, ctx: PlanContext, w: Words): Plan {
  const s = ctx.app.settings;
  const today = localToday(s, ctx.now);
  // the prayer day it is, as the Amal page's pause row gives it (store.ts pausedDaysAfter)
  const day = ymdKey(prayerDayOf(s, ctx.now));
  const scope = intent.scope;
  if (intent.days === null || !Number.isFinite(intent.days) || intent.days < 1) {
    const choices = PAUSE_DAYS.map((days) => choice({ id: "reminders.pause", days, scope }, w, false));
    return answer(w.pauseHowLong(), { choices });
  }
  const days = Math.min(Math.round(intent.days), PAUSE_MAX_DAYS);
  const until = pauseUntil(today, days);
  const active = activePause(s.pause, today);
  if (active && active.until === until && active.scope === scope) return answer(w.pauseAlready(active));
  const pause: Pause = { until, scope };
  const back = ymdKey(addDays(parseYmd(until), 1));
  const notes = [
    intent.days > PAUSE_MAX_DAYS ? w.pauseLimit(PAUSE_MAX_DAYS) : null,
    w.pauseSpan(days, until, back),
    active ? w.pauseReplaces(active) : null,
    IS_APP && scope === "salah" && alarmPrefs(ctx.app.alarm).sehri.on ? w.pauseSehriAlarm() : null,
  ].filter((n): n is string => Boolean(n));
  const question = w.pauseAsk(scope, until);
  return answer(question, {
    ask: {
      question,
      note: notes.join(" "),
      yes: w.pauseYes(),
      no: w.noButton(),
      effect: { kind: "pause", pause, today, day },
      done: w.pauseDone(scope, until),
    },
  });
}

function remindersPlan(intent: Extract<Intent, { id: `reminder${string}` }>, ctx: PlanContext, w: Words): Plan {
  const { app, now } = ctx;
  const s = app.settings;
  switch (intent.id) {
    case "reminders.pause":
      return pausePlan(intent, ctx, w);
    case "reminders.resume": {
      const today = localToday(s, now);
      if (!activePause(s.pause, today)) return answer(w.resumeNone());
      return answer(w.resumed(), { effect: { kind: "pause", pause: null, today, day: ymdKey(prayerDayOf(s, now)) } });
    }
    case "reminders.next": {
      const f = prayerFacts(app, now);
      if (!f) return needPlace(w);
      if (!s.deeds.length) return answer(w.noDeeds(), { href: DEEDS_HREF });
      const list = nextReminders(s, tracksOf(app), f.today, now, null);
      if (!list.length) {
        const paused = activePause(s.pause, f.todayKey);
        return answer(paused ? w.remindersPaused(paused) : w.noRemindersSoon());
      }
      const named = list.map((r) => ({ name: w.reminderName(r.o), c: clockOf(r.o.at, f.tz, f.ts, f.today) }));
      const [first, ...rest] = named;
      return answer(w.nextReminder(first.name, first.c), { note: rest.length ? w.laterReminders(rest) : null });
    }
    case "reminder.set": {
      const deed = deedOf(intent.deed);
      if (!deed) return answer(w.unknownDeed(), { href: DEEDS_HREF });
      const on = intent.on;
      const deeds = Array.isArray(s.deeds) ? s.deeds : [];
      if (deeds.includes(deed.id) === on) return answer(w.deedAlready(deed.id, on));
      // exactly what the Amal page's switch for it changes (components/settings-parts.tsx DeedPicker)
      const patch = { deeds: on ? [...deeds, deed.id] : deeds.filter((d) => d !== deed.id) };
      const question = w.deedAsk(deed.id, on);
      const blurb = on ? w.deedBlurb(deed.id) : null;
      return answer(question, {
        ask: {
          question,
          ...(blurb ? { note: blurb } : {}),
          yes: w.deedYes(on),
          no: w.noButton(),
          effect: { kind: "settings", patch },
          done: w.deedDone(deed.id, on),
        },
      });
    }
  }
}

/* ───────────────────────────── settings ───────────────────────────── */

/** The Amal page's sliders: Bengali text 90–160%, Arabic 80–160%, in steps of 10. */
const SCALE = { bn: { min: 0.9, max: 1.6 }, ar: { min: 0.8, max: 1.6 } } as const;
const tenth = (n: number) => Math.round(n * 10) / 10;

function textPlan(which: "bn" | "ar", step: 1 | -1, app: AppState, w: Words): Plan {
  const { min, max } = SCALE[which];
  const was = which === "bn" ? app.settings.bnScale : app.settings.arScale;
  const cur = tenth(Math.min(max, Math.max(min, typeof was === "number" && Number.isFinite(was) ? was : 1)));
  const next = tenth(Math.min(max, Math.max(min, cur + step / 10)));
  if (next === cur) return answer(w.textAtEnd(which, step), { note: w.textNote(cur) });
  return answer(w.textChanged(which, step), {
    note: w.textNote(next),
    effect: { kind: "settings", patch: which === "bn" ? { bnScale: next } : { arScale: next } },
  });
}

/* ───────────────────────────── one request ───────────────────────────── */

function intentPlan(intent: Intent, ctx: PlanContext, w: Words): Plan {
  const { app } = ctx;
  switch (intent.id) {
    case "prayer.next":
    case "prayer.today":
    case "prayer.when":
    case "prayer.tick":
    case "prayer.untick":
    case "prayer.forbidden":
    case "prayer.jumuah":
      return prayerPlan(intent, ctx, w);
    case "quran.open":
    case "quran.listen":
    case "quran.para":
    case "quran.pause":
    case "quran.resume":
    case "quran.stop":
    case "quran.nextSurah":
    case "quran.prevSurah":
    case "quran.continue":
    case "quran.meaning":
    case "quran.reciter":
    case "quran.slower":
    case "quran.normalSpeed":
      return quranPlan(intent, ctx, w);
    case "dua.adhkar":
      return answer(w.adhkarOpened(), { href: ADHKAR_HREF });
    case "dua.occasion":
      return answer(w.duaShown(intent.occasion), { href: duaHref(intent.occasion) });
    case "dua.afterSalah":
      return answer(w.afterSalah(), { href: duaHref("salah") });
    case "dua.kursi":
      return answer(w.kursi(), { href: KURSI_HREF });
    case "dua.qul":
      return answer(w.qul(), { href: QUL_HREF });
    case "dua.counter":
      // it only opens: counting stays a tap on the screen
      return answer(w.counterOpened(), { note: w.counterNote(), href: COUNTER_HREF });
    case "search":
      return searchPlan(intent.query, w);
    case "hadith.number": {
      const q = intent.query.trim().replace(/\s+/g, " ");
      const book = parseBookQuery(q);
      // a Bengali book's number is looked up by the search page (its table of those numbers)
      if (book) return answer(w.bookNumber(book), { href: searchHref(q) });
      const jump = q ? parseJump(q) : null;
      return jump ? answer(jumpSay(jump.href, w), { href: jump.href }) : searchPlan(q, w);
    }
    case "bookmarks":
      return bookmarksPlan(app, w);
    case "bookmark.this": {
      const at = ayahHere(ctx);
      if (!at) return answer(w.noAyahHere());
      const key = `q:${at.surah}:${at.ayah}`;
      if (bookmarkKeys(app.bookmarks).includes(key)) return answer(w.bookmarkAlready(at.surah, at.ayah));
      return answer(w.bookmarked(at.surah, at.ayah), { effect: { kind: "bookmark", key, on: true } });
    }
    case "qibla":
      return qiblaPlan(app, w);
    case "date.today":
    case "date.hijri":
    case "date.bangla":
      return datePlan(intent.id, ctx, w);
    case "fast.sehri":
      return fastTimesPlan("sehri", ctx, w);
    case "fast.iftar":
      return fastTimesPlan("iftar", ctx, w);
    case "fast.next":
      return nextFastPlan(ctx, w);
    case "ramadan.left":
      return ramadanPlan(ctx, w);
    case "khatm.today":
    case "khatm.done":
    case "khatm.start":
      return khatmPlan(intent, ctx, w);
    case "qada.madeUp":
      return qadaPlan(intent.kind, ctx, w);
    case "reminders.pause":
    case "reminders.resume":
    case "reminders.next":
    case "reminder.set":
      return remindersPlan(intent, ctx, w);
    case "text.size":
      return textPlan(intent.which, intent.step, app, w);
    case "theme":
      if (app.theme === intent.theme) return answer(w.themeAlready(intent.theme));
      return answer(w.themeSet(intent.theme), { effect: { kind: "theme", theme: intent.theme } });
    case "open":
      if (intent.page === "bookmarks") return bookmarksPlan(app, w);
      if (intent.page === "voiceHelp") return answer(w.help(), { href: VOICE_HELP_HREF, suggestions: suggestionsFor(ctx, w) });
      return answer(w.opened(intent.page), { href: PAGE_HREF[intent.page] });
    case "help":
      return answer(w.help(), { href: VOICE_HELP_HREF, suggestions: suggestionsFor(ctx, w) });
    case "cancel":
      return answer(w.cancel(), { close: true });
    case "yes":
      return ctx.pending ? answer(ctx.pending.done, { effect: ctx.pending.effect }) : answer(w.notAsked());
    case "no":
      return answer(ctx.pending ? w.declined() : w.notAsked());
    case "never":
      switch (intent.what) {
        case "share":
          return answer(w.neverShare());
        case "erase":
        case "restore":
          return answer(w.never(), { href: BACKUP_HREF });
        case "qadaTotals":
          return answer(w.never(), { href: QADA_HREF });
        case "method":
        case "madhab":
          return answer(w.never(), { href: AREA_HREF });
      }
  }
}

/* ───────────────────────────── what was meant ───────────────────────────── */

/** A request's identity, to show each one once among the choices. */
const keyOf = (i: Intent) => JSON.stringify(i);

function planOf(u: Understood, ctx: PlanContext, w: Words): Plan {
  switch (u.kind) {
    case "intent":
      return intentPlan(u.intent, ctx, w);
    case "choose": {
      const seen = new Set<string>();
      const options = (Array.isArray(u.options) ? u.options : []).filter((o) => {
        const k = keyOf(o);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      const list = options.slice(0, 3);
      if (!list.length) return answer(w.none(), { suggestions: suggestionsFor(ctx, w) });
      // a short label ("৩ দিন") only among requests of one kind
      const long = new Set(list.map((o) => o.id)).size > 1;
      return answer(w.choose(list.length), { choices: list.map((o) => choice(o, w, long)) });
    }
    case "religious": {
      // the app answers no question of rulings itself: its verified passages on the subject, and a scholar
      const topic = (u.topic || u.heard || "").trim().replace(/\s+/g, " ");
      return answer(w.religious(), { note: topic ? w.searchNote(topic) : null, href: topic ? searchHref(topic) : SEARCH_HREF });
    }
    case "search":
      return searchPlan(u.query || u.heard || "", w);
    case "none":
      return answer(w.none(), { suggestions: suggestionsFor(ctx, w) });
  }
}

/** The answer to what was meant, in the person's voice language. */
export function planFor(u: Understood, ctx: PlanContext): Plan {
  return clean(planOf(u, ctx, wordsFor(ctx.lang)));
}

/** A request named for a button ("সূরা আল-কাহফ (১৮)", "৩ দিন", "পরের নামাজ কখন"). */
export function intentLabel(intent: Intent, lang: VoiceLang): string {
  return wordsFor(lang).label(intent, false);
}
