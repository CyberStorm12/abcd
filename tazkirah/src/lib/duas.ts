/**
 * Small pure helpers of the dua pages (src/components/duas.tsx) and their generator (scripts/data/duas.ts):
 * the app's labels for the times a hadith names, when the home shows its quiet link to the morning and
 * evening amal, and how the counter buzzes.
 */
import type { DuaTime } from "@/content/duas-types";
import { bn } from "./bn";

const TIME_BN: Record<DuaTime, string> = {
  morning: "সকালে",
  evening: "সন্ধ্যায়",
  bedtime: "ঘুমানোর আগে",
  night: "রাতে",
};
const ORDER: DuaTime[] = ["morning", "evening", "bedtime", "night"];

/** "সকালে ও সন্ধ্যায়", "সকালে, সন্ধ্যায় ও ঘুমানোর আগে": the times a hadith names, in the day's order. */
export function timesLabel(times: DuaTime[]): string {
  const words = ORDER.filter((t) => times.includes(t)).map((t) => TIME_BN[t]);
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} ও ${words[words.length - 1]}`;
}

/** "৩ বার". */
export const countLabel = (n: number) => `${bn(n)} বার`;

/** "সকালে ও সন্ধ্যায় · ৩ বার". */
export function claimLabel(times: DuaTime[], count: number | null | undefined): string {
  const t = timesLabel(times);
  return count ? (t ? `${t} · ${countLabel(count)}` : countLabel(count)) : t;
}

/**
 * Whether the home shows its quiet link to the morning and evening amal now: by the clock of the user's
 * place (morning 4:00–10:59, evening 15:00–20:59), a reminder of the page, never a ruling on the time.
 */
export function adhkarTimeOfDay(now: Date, timeZone?: string): "morning" | "evening" | null {
  let hour: number;
  try {
    hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(now));
  } catch {
    hour = now.getHours();
  }
  if (!Number.isFinite(hour)) hour = now.getHours();
  if (hour >= 4 && hour < 11) return "morning";
  if (hour >= 15 && hour < 21) return "evening";
  return null;
}

/**
 * The counter's buzz after the nth tap (ms, 0 for none): long at the card's own count, short at each 33. A card
 * whose hadith counts its dhikrs one after another (`steps`: 34, 33, 33) buzzes at the end of each instead,
 * longer than the 33's (easy to miss on a budget phone), the last long: a buzz at 33 would end its 34 too soon.
 */
export const BUZZ_SHORT = 60;
export const BUZZ_STEP = 200;
export const BUZZ_LONG = 400;
export function counterBuzz(n: number, target: number | null | undefined, steps?: readonly number[] | null): number {
  if (n <= 0) return 0;
  if (steps?.length) {
    let end = 0;
    for (let i = 0; i < steps.length; i++) {
      end += steps[i];
      if (n === end) return i === steps.length - 1 ? BUZZ_LONG : BUZZ_STEP;
    }
    return 0;
  }
  if (target && n === target) return BUZZ_LONG;
  return n % 33 === 0 ? BUZZ_SHORT : 0;
}

/** Where the counter's count is complete: the card's own count, or the end of its last step; null: none. */
export function counterGoal(target: number | null | undefined, steps?: readonly number[] | null): number | null {
  if (steps?.length) return steps.reduce((a, b) => a + b, 0);
  return target || null;
}

const ORDINAL = ["প্রথম", "দ্বিতীয়", "তৃতীয়", "চতুর্থ", "পঞ্চম"];
const nth = (k: number) => `${ORDINAL[k] ?? bn(k + 1)}টি`;

/**
 * Under the counter's number, for a dhikr counted in steps (34, 33, 33): where the count is in its own step
 * ("৩৪-এর ১৭", "প্রথমটি শেষ · এবার ৩৩-এর ৫"), "প্রথমটি শেষ" as a step ends, "সব শেষ" at the last. `ended`:
 * a step has just ended (TalkBack is told then). null before the first tap, and for a count without steps.
 */
export function stepLine(n: number, steps: readonly number[] | null | undefined): { text: string; ended: boolean } | null {
  if (!steps?.length || n <= 0) return null;
  let end = 0;
  for (let k = 0; k < steps.length; k++) {
    const start = end;
    end += steps[k];
    if (n > end) continue;
    if (n === end) return { text: k === steps.length - 1 ? "সব শেষ" : `${nth(k)} শেষ`, ended: true };
    const within = `${bn(steps[k])}-এর ${bn(n - start)}`;
    return { text: k === 0 ? within : `${nth(k - 1)} শেষ · এবার ${within}`, ended: false };
  }
  return { text: "সব শেষ", ended: false };
}
