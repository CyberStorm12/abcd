"use client";

/**
 * The full-screen choice (Android app): which reminders cover the whole screen — the prayers' (salah
 * with its follow-ups, jamaah and Jumu'ah), all of them, or none. The rest come as notifications.
 */
import { setScreen, type AppState, type ScreenChoice } from "@/lib/store";
import { screenChoice } from "@/lib/notify-plan";

export { screenChoice };

export const SCREEN_CHOICES: { id: ScreenChoice; label: string }[] = [
  { id: "salah", label: "নামাজের" },
  { id: "all", label: "সব" },
  { id: "off", label: "বন্ধ" },
];

/** A chip keeps its 36px look; its tap area reaches 44px, upward and downward only (as settings-parts.tsx). */
const TALL = "relative after:absolute after:inset-x-0 after:-inset-y-1";

export function ScreenChoiceChips({ app }: { app: Pick<AppState, "overlay" | "screen"> | null }) {
  const choice = screenChoice(app ?? {});
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-1">
      <span id="screen-choice-l" className="font-medium text-ink">
        পুরো স্ক্রিন জুড়ে দেখান
      </span>
      <div role="group" aria-labelledby="screen-choice-l" className="flex gap-2">
        {SCREEN_CHOICES.map((c) => (
          <button key={c.id} type="button" aria-pressed={choice === c.id} onClick={() => setScreen(c.id)} className={`chip !min-h-9 ${TALL}`}>
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}
