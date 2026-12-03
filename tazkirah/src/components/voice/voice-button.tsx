"use client";

/**
 * The mic buttons. Each opens the voice sheet listening at once (open.ts); nothing listens until one is pressed,
 * and the sheet stops by itself once the person stops speaking. They show only in the Android app, on a phone
 * with a speech recognition service (useVoiceAvailable), so never on the website.
 *
 * - HomeVoiceButton: the home's large green "বলুন", floating at the bottom right over the tab bar (where the
 *   reader's player and the undo bar float on their own pages; the home has neither), with room left under the
 *   page's last card so that, scrolled to the end, it covers nothing. With the phone's text made large it is a
 *   round mic without the word, so it covers less of the prayer card under it.
 * - SearchVoiceButton: a mic at the end of the search box; the sheet's answer opens the search itself
 *   ("/search/?q=…").
 * - TryVoice: the help page's "বলে দেখুন", or on a phone that can't hear speech, why there is no mic.
 *
 * The reader's mic is the reader's own (quran-reader.tsx).
 */
import { useEffect, useState } from "react";
import { IconMic } from "../icons";
import { openVoice, useVoiceAvailable, voiceAvailable } from "./open";

/** Above this page font size (px; 16 as the phone has it), the home's mic is round, its word left out. */
const LARGE_TEXT_PX = 20;
const largeText = () => {
  try {
    return parseFloat(getComputedStyle(document.documentElement).fontSize) > LARGE_TEXT_PX;
  } catch {
    return false;
  }
};

/** The home's button and the room kept for it: as tall as the tab bar, growing with the font only so far. */
export function HomeVoiceButton() {
  const shown = useVoiceAvailable();
  const [round] = useState(largeText);
  if (!shown) return null;
  return (
    <>
      {/* under the page's last card: the button's height and the gap above the tab bar, so it covers nothing at the end */}
      <div aria-hidden className="h-[calc(min(4rem,76px)+min(1rem,16px))]" />
      <button
        type="button"
        aria-label="ভয়েসে বলুন"
        onClick={() => openVoice({ page: "home" })}
        className={`fixed right-[calc(min(1rem,4vw)+env(safe-area-inset-right))] bottom-[calc(var(--nav-h)+min(1rem,16px)+env(safe-area-inset-bottom))] z-30 inline-flex h-[min(4rem,76px)] touch-manipulation items-center gap-2 rounded-full bg-green font-semibold text-on-green shadow-lg ring-1 ring-black/10 transition hover:bg-green-2 active:translate-y-px lg:bottom-6 ${round ? "w-[min(4rem,76px)] justify-center" : "pr-[min(1.5rem,24px)] pl-[min(1.15rem,20px)] text-[min(1.15rem,24px)]"}`}
      >
        <IconMic size={round ? 32 : 28} strokeWidth={2} />
        {!round && "বলুন"}
      </button>
    </>
  );
}

/**
 * At the end of the search box (its form is `relative`): the box keeps room for it on its right
 * (mobile/search.tsx, from the same useVoiceAvailable).
 */
export function SearchVoiceButton() {
  const shown = useVoiceAvailable();
  if (!shown) return null;
  return (
    <button
      type="button"
      aria-label="ভয়েসে খুঁজুন"
      onClick={() => openVoice({ page: "search" })}
      className="absolute top-1/2 right-[min(0.375rem,6px)] grid size-[clamp(48px,3rem,56px)] -translate-y-1/2 touch-manipulation place-items-center rounded-full text-green-2 transition hover:bg-paper-sunk active:bg-paper-sunk"
    >
      <IconMic size={24} strokeWidth={1.9} />
    </button>
  );
}

/** The search box's room on its right for SearchVoiceButton (the button, its offset and a gap). */
export const SEARCH_MIC_ROOM = "!pr-[68px]";

/** The help page's mic (opened as from "any other page"), or why this phone has none; nothing until known. */
export function TryVoice() {
  const [can, setCan] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void voiceAvailable().then((v) => alive && setCan(v));
    return () => {
      alive = false;
    };
  }, []);
  if (can === null) return null;
  if (!can) return <p className="sunk gutter py-3 text-[0.95rem] leading-7 text-ink-2">এই ফোনে কথা চেনার ব্যবস্থা নেই, তাই মাইক বোতাম দেখা যাবে না।</p>;
  return (
    <button type="button" onClick={() => openVoice({ page: "other" })} className="btn btn-primary !min-h-14 px-7 text-[1.05rem]">
      <IconMic size={24} strokeWidth={1.9} />
      বলে দেখুন
    </button>
  );
}
