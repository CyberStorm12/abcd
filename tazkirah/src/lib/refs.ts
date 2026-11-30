/**
 * Reference keys used everywhere (deed catalog, URLs, reminders).
 *
 *   Quran:  "q:2:255"   or a range "q:17:23-24"
 *   Hadith: "bukhari:527", "muslim:82a", "tirmidhi:2621"
 *
 * Hadith numbers follow sunnah.com citation numbering. For Sahih Muslim that is
 * the Fuad Abdul-Baqi number with a letter for each additional chain (82a, 82b…).
 */
export type QuranRef = { kind: "quran"; surah: number; from: number; to: number };
export type HadithRef = { kind: "hadith"; collection: string; number: string };
export type Ref = QuranRef | HadithRef;

export function parseRef(key: string): Ref {
  const q = /^q:(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?$/.exec(key);
  if (q) {
    const from = Number(q[2]);
    return { kind: "quran", surah: Number(q[1]), from, to: q[3] ? Number(q[3]) : from };
  }
  const h = /^([a-z]+):(\d+[a-z]?)$/.exec(key);
  if (h) return { kind: "hadith", collection: h[1], number: h[2] };
  throw new Error(`Invalid reference key: ${key}`);
}

/**
 * Source numbering → citation label.
 *  - numeric hadithnumber uses one decimal digit per extra entry: 774.2 → "774b", 1390.3 → "1390c"
 *  - Muslim's Abdul-Baqi strings use two digits: "82.01" → "82a", "35.02" → "35b", "2588" → "2588"
 */
export function citationNumber(raw: number | string): string {
  const letter = (n: number) => String.fromCharCode(96 + n);
  if (typeof raw === "number") {
    if (Number.isInteger(raw)) return String(raw);
    const [int, frac] = String(raw).split(".");
    return `${int}${letter(Number(frac))}`;
  }
  const [int, frac] = raw.trim().split(".");
  const sub = frac ? Number(frac) : 0;
  return sub > 0 ? `${Number(int)}${letter(sub)}` : String(Number(int));
}
