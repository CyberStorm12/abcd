/**
 * Spoken replies to the sheet's own question (voice control). The sheet asks aloud ("কত দিনের জন্য বন্ধ
 * রাখবেন?", "কোনটা বলতে চেয়েছেন?" with its choices on screen, or হ্যাঁ/না about a change), so the natural
 * answer is to say it. A reply that is only one of the choices ("তিন দিন", "আঠারো", "প্রথমটা", "কাহফ"), or only
 * the asked change's own way ("বন্ধ রাখো" to a pause, "চালু করো" to a reminder being turned on), stands for the
 * tap it names. Anything more, or a reply that fits more than one choice, is not taken here: understand() hears
 * it as usual, and the sheet keeps the question or the choices on screen.
 *
 * Pure: the sheet (components/voice/voice-session.tsx) asks it before understand().
 */
import { heardWords, type Word } from "./normalize";
import { numbersIn } from "./numbers";
import { Lexicon, daysSaid, tokensOf, type Span, type Token } from "./slots";
import type { Choice, Effect, HeardAlt, Intent, UnderstandContext } from "./types";
import { understand } from "./understand";

/** Words a reply may say around what it names: a হ্যাঁ, a please, "ওটা", "সূরা", "নম্বর", "বলেছিলাম". */
const AROUND = new Lexicon<true>(
  [
    [
      true,
      "হ্যাঁ|হ্যা|জি|জী|জ্বি|আচ্ছা|ঠিক আছে|ওই|ঐ|ওইটা|ঐটা|ওটা|সেটা|সেইটা|এইটা|এটা|টা|টি|টাই|ওটাই|সেটাই|এটাই|যেটা|সূরা|নম্বর|নাম্বার|প্লিজ|একটু|দয়া করে|বলছি|বলেছি|বলেছিলাম|বলতে চেয়েছি|বলতে চেয়েছিলাম|চাই|দাও|দিন|দেন|করো|করুন|yes|yeah|ok|okay|please|the|that|this|one|surah|number|i|meant|mean|said|want|it|is",
    ],
  ],
  { strict: true },
);
/** With a number of days ("তিন দিন বন্ধ রাখো", "for three days"). */
const DAYS_AROUND = new Lexicon<true>([[true, "বন্ধ|রাখো|রাখুন|রাখেন|থাকুক|জন্য|এর|পর্যন্ত|for|pause|off|keep|turn"]], { strict: true });
/** A choice by its place among them. */
const PLACE = new Lexicon<number>(
  [
    [0, "প্রথম|প্রথমটা|প্রথমটি|প্রথমটাই|first|first one"],
    [1, "দ্বিতীয়|দ্বিতীয়টা|দ্বিতীয়টি|দ্বিতীয়টাই|second|second one"],
    [2, "তৃতীয়|তৃতীয়টা|তৃতীয়টি|তৃতীয়টাই|third|third one"],
    [-1, "শেষেরটা|শেষেরটি|শেষটা|last|last one"],
  ],
  { strict: true },
);
const AFFIRM = new Lexicon<true>([[true, "হ্যাঁ|হ্যা|হাঁ|জি|জী|জ্বি|ঠিক আছে|আচ্ছা|অবশ্যই|yes|yeah|yep|ok|okay|sure|right|correct"]], { strict: true });
const DENY = new Lexicon<true>([[true, "না|নাহ|নো|কোনোটাই না|কোনটাই না|একটাও না|no|nope|none|neither|don't|dont"]], { strict: true });
/** The ways a change goes: reminders off (a pause, one turned off) or on (one turned on, a khatm started). */
const OFF = new Lexicon<true>(
  [[true, "বন্ধ|বন্ধ রাখো|বন্ধ রাখুন|বন্ধ রাখেন|বন্ধ করো|বন্ধ করুন|বন্ধ করেন|বন্ধ করে দাও|বন্ধ করে দিন|বন্ধ থাকুক|off|turn off|turn it off|turn them off|switch off|keep off|keep it off|keep them off|pause|pause it|pause them"]],
  { strict: true },
);
const ON = new Lexicon<true>(
  [
    [
      true,
      "চালু|চালু রাখো|চালু রাখুন|চালু রাখেন|চালু করো|চালু করুন|চালু করেন|চালু করে দাও|চালু করে দিন|চালু থাকুক|চালাও|চালান|শুরু|শুরু করো|শুরু করুন|শুরু করেন|শুরু করে দাও|শুরু করে দিন|on|turn on|turn it on|turn them on|switch on|keep on|keep it on|keep them on|start|start it|begin",
    ],
  ],
  { strict: true },
);
/** Polite words around a way ("একটু বন্ধ রাখো", "please turn it off"). */
const POLITE = new Lexicon<true>([[true, "প্লিজ|একটু|দয়া করে|please|just"]], { strict: true });

/** The versions heard that matter: the best three. */
const TOP = 3;

/** Whether every word is one of these spans'. */
function onlyThese(tokens: readonly Token[], spans: readonly Span[]): boolean {
  const covered = new Array<boolean>(tokens.length).fill(false);
  for (const f of spans) for (let i = f.start; i < f.end; i++) covered[i] = true;
  return covered.every(Boolean);
}

/** Whether a reply says only what was `taken` and the words around it (and `more`'s). */
const aroundAll = (tokens: readonly Token[], taken: readonly Span[], more: Lexicon<true> | null = null) =>
  onlyThese(tokens, [...taken, ...AROUND.find(tokens, undefined, (i) => taken.some((f) => i >= f.start && i < f.end)), ...(more?.find(tokens) ?? [])]);

/** Two requests alike (their fields are plain values). */
function same(a: Intent, b: Intent): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  const av = a as Record<string, unknown>;
  const bv = b as Record<string, unknown>;
  return ka.length === kb.length && ka.every((k) => av[k] === bv[k]);
}

/** The number a choice shows: a surah's ("সূরা আল-কাহফ (১৮)"), a para's, a count of days. */
function numberOf(i: Intent): number | null {
  switch (i.id) {
    case "quran.open":
    case "quran.listen":
      return i.surah;
    case "quran.para":
      return i.para;
    case "reminders.pause":
    case "khatm.start":
      return i.days;
    default:
      return null;
  }
}

const surahOf = (i: Intent): number | null => (i.id === "quran.open" || i.id === "quran.listen" ? i.surah : null);

/** The choice one version of a reply names, or null. */
function pickFrom(text: string, choices: readonly Choice[], ctx: UnderstandContext): Intent | null {
  const words: Word[] = heardWords(text).words;
  const tokens = tokensOf(words);
  if (!tokens.length) return null;
  // "না", "কোনোটাই না": none of them
  const deny = DENY.find(tokens);
  if (deny.length && aroundAll(tokens, deny)) return { id: "cancel" };
  // "হ্যাঁ" to the one thing offered
  const yes = AFFIRM.find(tokens);
  if (choices.length === 1 && yes.length && aroundAll(tokens, yes)) return choices[0].intent;
  // "প্রথমটা", "the second one"
  const place = PLACE.find(tokens);
  if (place.length === 1 && aroundAll(tokens, place)) {
    const at = place[0].value < 0 ? choices.length - 1 : place[0].value;
    return choices[at]?.intent ?? null;
  }
  // how many days: "তিন দিন", "এক সপ্তাহ", or the count alone ("তিন"); a count not among them is asked about too
  const first = choices[0].intent;
  if (choices.every((c) => c.intent.id === "reminders.pause") && first.id === "reminders.pause") {
    const d = daysSaid(words);
    const n = numbersIn(words.map((w) => w.key));
    const days = d && aroundAll(tokens, [d], DAYS_AROUND) ? d.value : n.length === 1 && aroundAll(tokens, [n[0]]) && !n[0].ordinal ? n[0].value : null;
    if (days !== null && days >= 1) return choices.find((c) => numberOf(c.intent) === days)?.intent ?? { id: "reminders.pause", days, scope: first.scope };
    return null;
  }
  // the number a choice shows: "আঠারো" for "সূরা আল-কাহফ (১৮)"
  const n = numbersIn(words.map((w) => w.key));
  if (n.length === 1 && aroundAll(tokens, [n[0]])) {
    const hits = choices.filter((c) => numberOf(c.intent) === n[0].value);
    return hits.length === 1 ? hits[0].intent : null;
  }
  // said again by name ("কাহফ"), or as the request itself
  const u = understand([{ text, confidence: null }], { ...ctx, pending: false });
  const named = u.kind === "intent" ? [u.intent] : u.kind === "choose" ? u.options : [];
  const exact = choices.filter((c) => named.some((i) => same(i, c.intent)));
  if (exact.length === 1) return exact[0].intent;
  if (exact.length > 1) return null;
  const bySurah = choices.filter((c) => named.some((i) => surahOf(i) !== null && surahOf(i) === surahOf(c.intent)));
  return bySurah.length === 1 ? bySurah[0].intent : null;
}

/**
 * The choice a spoken reply names ("তিন দিন", "আঠারো", "প্রথমটা", "কাহফ"; "হ্যাঁ" when one thing was offered,
 * "না" for none of them: a cancel), or null. The best version heard that names one decides, unless another of
 * the best three names a different one.
 */
export function choiceSaid(heard: readonly HeardAlt[], choices: readonly Choice[], ctx: UnderstandContext): Intent | null {
  if (!choices.length || !Array.isArray(heard)) return null;
  const said = heard.slice(0, TOP).map((h) => (typeof h?.text === "string" ? pickFrom(h.text, choices, ctx) : null));
  const first = said.find((x): x is Intent => x !== null);
  if (!first) return null;
  return said.every((x) => x === null || same(x, first)) ? first : null;
}

/** Which way a change asked about goes: reminders off or on (a khatm started counts as on); null for any other. */
export type Way = "on" | "off";

/** The way of the change waiting for its হ্যাঁ/না; `deedsNow`: the reminders on now (a reminder's switch). */
export function wayOf(effect: Effect, deedsNow: readonly string[]): Way | null {
  switch (effect.kind) {
    case "pause":
      return effect.pause ? "off" : "on";
    case "khatmStart":
      return "on";
    case "settings": {
      const deeds = effect.patch.deeds;
      if (!Array.isArray(deeds)) return null;
      return deeds.length > deedsNow.length ? "on" : deeds.length < deedsNow.length ? "off" : null;
    }
    default:
      return null;
  }
}

/** The way one version of a reply says, with or without a হ্যাঁ; null when it says more, both ways, or a না. */
function waySaid(text: string): { way: Way; affirmed: boolean } | null {
  const tokens = tokensOf(heardWords(text).words);
  const off = OFF.find(tokens);
  const on = ON.find(tokens);
  if (Boolean(off.length) === Boolean(on.length)) return null;
  // a না is understand()'s to weigh ("বন্ধ করো না" is a no)
  if (DENY.find(tokens).length) return null;
  const affirm = AFFIRM.find(tokens);
  if (!onlyThese(tokens, [...off, ...on, ...affirm, ...POLITE.find(tokens)])) return null;
  return { way: off.length ? "off" : "on", affirmed: affirm.length > 0 };
}

/**
 * হ্যাঁ or না said as the change's own way: "বন্ধ রাখো" to a pause is a yes, "চালু রাখো" to it a no. "unclear":
 * a হ্যাঁ said with the other way ("হ্যাঁ, বন্ধ রাখুন" to a reminder being turned on), or the next versions heard
 * the other way: nothing is done and the question stays. null: not said as a way; understand() weighs it.
 */
export function answerSaid(heard: readonly HeardAlt[], way: Way | null): "yes" | "no" | "unclear" | null {
  if (!way || !Array.isArray(heard) || !heard.length) return null;
  const said = heard.slice(0, TOP).map((h) => (typeof h?.text === "string" ? waySaid(h.text) : null));
  const best = said[0];
  if (!best) return null;
  if (said.some((x) => x !== null && x.way !== best.way)) return "unclear";
  if (best.way === way) return "yes";
  return best.affirmed ? "unclear" : "no";
}
