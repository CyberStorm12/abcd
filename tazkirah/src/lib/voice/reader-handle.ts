/**
 * The Quran reader on screen, as voice control sees it (components/voice). While a surah's page is open, its
 * ReaderProvider (components/quran-reader.tsx) registers a handle here: which surah it shows, the ayah being
 * listened to (else the one at the top of the screen), whether its player plays, and the player's own buttons.
 * The sheet reads it when the mic is pressed, before the voice holds the recitation still (types.ts
 * PlanContext.reader), and plays, pauses and bookmarks through it, as the page's buttons do.
 *
 * "সূরা ইয়াসীন শোনাও" from another page opens the surah's page first: willPlay notes the ayah to play from, and
 * the reader takes it (takePlayIntent) once its ayahs are on the page, as a link that opens a surah to read it
 * notes that (quran-reader.tsx willRead, takeReadIntent). A note left unused goes after half a minute.
 */

/** The reader's player: playing (or starting an ayah), paused (or held a moment for another sound), or not started. */
export type ReaderState = "playing" | "paused" | "idle";

export type ReaderHandle = {
  /** The surah the page shows. */
  surah: number;
  /** The ayah being listened to on this page, else the one at the top of the screen; null while its ayahs aren't there. */
  ayah(): number | null;
  state(): ReaderState;
  /** Listens from this ayah to the end of the surah (once the ayahs are on the page, if they aren't yet). */
  play(ayah: number): void;
  /** বিরতি / চালু, as the player's own button. */
  toggle(): void;
  stop(): void;
  /** A bookmark ("q:2:255") added, or taken off if it is there. */
  mark(key: string): void;
};

let current: ReaderHandle | null = null;

/** Registers the reader on screen; the returned function takes it away (only if no newer one has taken its place). */
export function registerReader(handle: ReaderHandle): () => void {
  current = handle;
  return () => {
    if (current === handle) current = null;
  };
}

/** The reader on screen, if a surah's page is open. */
export function readerHandle(): ReaderHandle | null {
  return current;
}

/** How long a page opened to play waits for its ayahs: the same as a link opened to read (willRead). */
export const PLAY_INTENT_MS = 30_000;

let playIntent: { surah: number; ayah: number; at: number } | null = null;

/** The surah's page is being opened to play from `ayah`. */
export function willPlay(surah: number, ayah: number, now = Date.now()) {
  playIntent = { surah, ayah, at: now };
}

/** The page opened to play is no longer wanted ("ফিরিয়ে নিন" before it opened). */
export function dropPlayIntent() {
  playIntent = null;
}

/**
 * The ayah to play from, if this surah's page was opened to play it lately (the note is then used up). A note for
 * another surah is left for that surah's page, which is opening; one too old goes.
 */
export function takePlayIntent(surah: number, now = Date.now()): number | null {
  const p = playIntent;
  if (p === null) return null;
  if (now - p.at < 0 || now - p.at >= PLAY_INTENT_MS) {
    playIntent = null;
    return null;
  }
  if (p.surah !== surah) return null;
  playIntent = null;
  return p.ayah;
}
