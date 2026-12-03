// PLACEHOLDER with the final signatures: the engine replaces this file (the answer to what was meant).
import type { Intent, Plan, PlanContext, Understood, VoiceLang } from "./types";

export function planFor(u: Understood, ctx: PlanContext): Plan {
  void u;
  void ctx;
  return { say: "" };
}

/** A request named for a button ("সূরা আল-কাহফ (১৮)"). */
export function intentLabel(intent: Intent, lang: VoiceLang): string {
  void lang;
  return intent.id;
}
