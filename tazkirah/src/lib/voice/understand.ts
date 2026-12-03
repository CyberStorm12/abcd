// PLACEHOLDER with the final signature: the engine replaces this file (what was meant, from what was heard).
import type { HeardAlt, UnderstandContext, Understood } from "./types";

export function understand(heard: HeardAlt[], ctx: UnderstandContext): Understood {
  void ctx;
  return { kind: "none", heard: heard[0]?.text ?? "" };
}
