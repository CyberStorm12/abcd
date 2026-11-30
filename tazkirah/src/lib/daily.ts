import type { Library, LibraryPassage } from "@/content/library-types";

/** A different verified passage each day, cycling through the whole library. */
export function passageForDay(lib: Library, dayIndex: number): { deedId: string; passage: LibraryPassage } | null {
  const all: { deedId: string; passage: LibraryPassage }[] = [];
  const seen = new Set<string>();
  for (const [deedId, list] of Object.entries(lib.deeds)) {
    for (const passage of list) {
      if (seen.has(passage.ref)) continue;
      seen.add(passage.ref);
      if (passage.bn.length < 700) all.push({ deedId, passage });
    }
  }
  if (!all.length) return null;
  // stable shuffle so consecutive days don't come from the same deed
  const order = all.map((_, i) => i).sort((a, b) => ((a * 7919) % all.length) - ((b * 7919) % all.length));
  return all[order[dayIndex % all.length]];
}

/** Calendar-day index in Bangladesh time (the app's home market). */
export const dhakaDayIndex = (now = Date.now()) => Math.floor((now + 6 * 3600_000) / 86_400_000);
