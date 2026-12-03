/**
 * The web reader's recitation of one ayah (quran-reader.tsx): the same recording from one server after another
 * until one plays (recitation.ts lists them), each given `stallMs` to start. The Android app plays through the
 * phone's own player instead (RecitationService).
 *
 * A run can be cancelled at any moment, a pause before the sound has started among them: then nothing of it
 * happens any more — no next server tried when the wait runs out, no play() on its own, none of its news.
 */

/** What of an audio element a run uses (an HTMLAudioElement; a stand-in in the tests). */
export type RunPlayer = Pick<HTMLAudioElement, "src" | "play" | "onplaying" | "onerror" | "onended">;

export type RunTimers = { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };

const realTimers: RunTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** A run going on: `started` once one server's recording has begun to sound. */
export type Run = { cancel(): void; readonly started: boolean };

export type RunEvents = {
  /** The recording from `urls[index]` has begun to sound (again, after a pause too). */
  playing(index: number): void;
  ended(): void;
  /** No server gave it. */
  failed(): void;
};

export function playFirst(el: RunPlayer, urls: string[], on: RunEvents, stallMs: number, timers: RunTimers = realTimers): Run {
  let dead = false;
  let started = false;
  let timer: unknown;
  const tryAt = (i: number) => {
    if (dead) return;
    if (i >= urls.length) {
      dead = true;
      on.failed();
      return;
    }
    // this server's turn ends once: by its error, its wait running out, or play() refused
    let settled = false;
    const next = () => {
      if (dead || settled) return;
      settled = true;
      timers.clear(timer);
      tryAt(i + 1);
    };
    timer = timers.set(next, stallMs);
    el.onplaying = () => {
      if (dead) return;
      settled = true;
      timers.clear(timer);
      started = true;
      on.playing(i);
    };
    el.onerror = next;
    el.onended = () => {
      if (!dead) on.ended();
    };
    el.src = urls[i];
    el.play().catch((e: unknown) => {
      // a newer src interrupting this one's play() isn't the server's fault
      if ((e as { name?: string } | null)?.name !== "AbortError") next();
    });
  };
  tryAt(0);
  return {
    cancel() {
      if (dead) return;
      dead = true;
      timers.clear(timer);
      el.onplaying = null;
      el.onerror = null;
      el.onended = null;
    },
    get started() {
      return started;
    },
  };
}
