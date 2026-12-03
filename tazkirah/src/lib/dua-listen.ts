/**
 * How a dua card's ayahs are recited (components/duas.tsx): "তিলাওয়াত শুনুন" plays them once, "৩ বার শুনুন"
 * plays the whole card three times over, each ayah once a round: the count the hadith gives for a passage
 * (Abu Dawud 5082: the three Quls three times), never each ayah three times in turn. The app hands the
 * phone's player one leg at a time (a selection, or a run of whole surahs it goes through by itself) and
 * starts the next when it ends; the website walks the recordings itself. Pure, so both can be tested.
 */
import { AYAH_COUNTS } from "@/content/surah-names";
import { firstStep, nativePlan, nextStep, type ListenPrefs, type NativePlan, type Selection, type Step } from "./listen-plan";
import type { ReciterId } from "./recitation";
import type { Translation } from "./settings";

/** "তিলাওয়াত শুনুন" (1) and "৩ বার শুনুন" (3): how many times the whole card is played. */
export type Rounds = 1 | 3;

/** Each ayah once: the rounds do the counting. */
const ONCE: ListenPrefs = { repeat: 1, after: "stop", meaning: false, rate: 1 };

/** Whole surahs one after another (the three Quls): the phone's player goes from one to the next by itself. */
export function wholeSurahs(sels: readonly Selection[], counts: readonly number[] = AYAH_COUNTS): boolean {
  return sels.length > 1 && sels.every((s, k) => s.from === 1 && s.to === counts[s.surah - 1] && (k === 0 || s.surah === sels[k - 1].surah + 1));
}

/** What the page keeps of what it handed the phone's player. */
export type NativeRun = {
  token: number;
  id: string;
  /** the card's selections, for the next round */
  all: Selection[];
  rounds: Rounds;
  /** 1…rounds */
  round: number;
  /** this round's selections still to come after the leg playing */
  rest: Selection[];
  /** the card's last surah: a leg that goes on past it has gone on into another's */
  last: number;
};

type PlanOf = { token: number; reciter: ReciterId; translation: Translation };

/** One leg: the first of `sels` (all of them, when they are whole surahs one after another), ending at its last ayah. */
function leg(sels: Selection[], o: PlanOf): { plan: NativePlan; rest: Selection[] } {
  const [first, ...rest] = sels;
  const chain = wholeSurahs(sels);
  const prefs: ListenPrefs = { ...ONCE, after: chain ? "next" : "stop" };
  // nativePlan goes on to the surah's end: the card's own last ayah instead
  const plan = { ...nativePlan({ token: o.token, reciter: o.reciter, surah: first.surah, start: first.from, prefs, translation: o.translation }), to: first.to };
  return { plan, rest: chain ? [] : rest };
}

/** The first leg of a card: the plan for the phone's player and what the page keeps. */
export function nativeStart(id: string, sels: Selection[], rounds: Rounds, o: PlanOf): { run: NativeRun; plan: NativePlan } {
  const { plan, rest } = leg(sels, o);
  return { run: { token: o.token, id, all: sels, rounds, round: 1, rest, last: sels[sels.length - 1].surah }, plan };
}

/**
 * The phone's player is done with a leg (it ended, or went on past the card's last surah): the next leg (this
 * round's next selection, or the card again from its first for the next round), or null when the card is done.
 */
export function nativeNext(run: NativeRun, o: PlanOf): { run: NativeRun; plan: NativePlan } | null {
  if (run.rest.length) {
    const { plan, rest } = leg(run.rest, o);
    return { run: { ...run, token: o.token, rest }, plan };
  }
  if (run.round >= run.rounds) return null;
  const { plan, rest } = leg(run.all, o);
  return { run: { ...run, token: o.token, round: run.round + 1, rest }, plan };
}

/** Where the website's walk through a card is: the round, the selection, and the ayah in it. */
export type WebAt = { round: number; at: number; sel: Selection; step: Step };

export function webFirst(sels: Selection[], round = 1): WebAt {
  return { round, at: 0, sel: sels[0], step: firstStep(sels[0]) };
}

/** The recording after `w`: the next ayah, the next selection, or the card again for the next round; null: done. */
export function webNext(w: WebAt, sels: Selection[], rounds: Rounds, counts: readonly number[] = AYAH_COUNTS): WebAt | null {
  const n = nextStep(w.step, w.sel, ONCE, counts);
  if (n) return { ...w, sel: n.sel, step: n.step };
  if (w.at + 1 < sels.length) return { ...w, at: w.at + 1, sel: sels[w.at + 1], step: firstStep(sels[w.at + 1]) };
  return w.round < rounds ? webFirst(sels, w.round + 1) : null;
}

const ORDINAL = ["১ম", "২য়", "৩য়"];

/** The line beside "থামান" while a card plays: the reciter, and which of the three times it is. */
export function recitingLine(reciter: string, rounds: Rounds, round: number): string {
  return rounds === 1 ? `তিলাওয়াত: ${reciter}` : `তিলাওয়াত: ${reciter} · ৩ বারের ${ORDINAL[round - 1] ?? ""} বার`;
}
