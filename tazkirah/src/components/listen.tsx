"use client";

/**
 * "ফোনের কণ্ঠে শুনুন": the Bengali on screen, with its citation, read aloud in the phone's (or the browser's)
 * Bengali voice — its words as shown, less what speech.ts leaves out (never Arabic; footnote, reference and
 * honorific marks). The label says it is the phone's voice, so nobody takes it for a recording. While it reads: "থামান" and the speed, ০.৮× or ১× (kept
 * for the next time, and for the reader's meanings). It stops when the page is left.
 * On the web it shows only where the browser has a Bengali voice; in the app, a phone without one is
 * offered Google's voice download, as the reminders' audio card does.
 */
import { useEffect, useId, useMemo, useState } from "react";
import { speechOf } from "@/lib/speech";
import { bengaliVoice, speak, stopSpeaking, useSpeaking, type Rate } from "@/lib/speak";
import { setListen, useAppState } from "@/lib/store";
import { listenPrefs } from "@/lib/listen-plan";
import { IS_APP } from "@/lib/target";
import type { Translation } from "@/lib/settings";
import { IconSound } from "./icons";

type Voice = { bengali: boolean; google: boolean } | null;

/** The voice check is shared by every button on the page; again when the app comes back (a voice may have been installed). */
let voiceCheck: Promise<Voice> | null = null;
function checkVoice(again = false): Promise<Voice> {
  if (!voiceCheck || again) voiceCheck = bengaliVoice().catch(() => null);
  return voiceCheck;
}

const CONTROL = "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border px-4 text-[0.95rem] font-medium transition";

export function ListenButton({ text, citation, title, className = "" }: { text: string; citation?: string | null; title?: string; className?: string }) {
  const owner = useId();
  const speaking = useSpeaking();
  const app = useAppState();
  const rate: Rate = listenPrefs(app?.listen).rate;
  const voice = useBengaliVoice();
  const [help, setHelp] = useState(false);
  const [failed, setFailed] = useState(false);
  const words = useMemo(() => speechOf(text, citation), [text, citation]);
  const mine = speaking?.owner === owner ? speaking : null;

  // leaving the page (or this passage going away) stops its reading
  useEffect(() => () => stopSpeaking(owner), [owner]);

  if (!words || voice === undefined || voice === null) return null;
  if (!IS_APP && !voice.bengali) return null;

  const start = (r: Rate) => {
    setFailed(false);
    if (IS_APP && !voice.bengali) {
      setHelp((h) => !h);
      return;
    }
    speak(owner, words, r, title ?? citation ?? "", (why) => {
      if (why === "error") setFailed(true);
    });
  };
  const changeRate = (r: Rate) => {
    if (r === rate) return;
    setListen({ rate: r });
    if (mine) start(r); // from the start at the new pace
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        {mine ? (
          <>
            <button type="button" onClick={() => stopSpeaking(owner)} className={`${CONTROL} border-green bg-green-wash text-green`}>
              থামান
            </button>
            <span role="group" aria-label="পড়ার গতি" className="inline-flex gap-2">
              {([0.8, 1] as Rate[]).map((r) => (
                <button key={r} type="button" aria-pressed={rate === r} onClick={() => changeRate(r)} className="chip !min-h-12 !px-4 !text-[0.95rem]">
                  {r === 0.8 ? "০.৮×" : "১×"}
                </button>
              ))}
            </span>
            <span className="text-[0.95rem] text-ink-3" role="status">
              {mine.state === "starting" ? "শুরু হচ্ছে…" : "ফোনের কণ্ঠে পড়া হচ্ছে"}
            </span>
          </>
        ) : (
          <button type="button" onClick={() => start(rate)} aria-expanded={IS_APP && !voice.bengali ? help : undefined} className={`${CONTROL} border-rule-strong text-ink-2 hover:bg-paper-sunk hover:text-ink`}>
            <IconSound size={18} />
            ফোনের কণ্ঠে শুনুন
          </button>
        )}
      </div>
      {failed && !mine && <p className="text-[0.95rem] text-madder">পড়া গেল না। আবার চাপুন।</p>}
      {help && IS_APP && !voice.bengali && <VoiceHelp google={voice.google} />}
    </div>
  );
}

/** The app on a phone without a Bengali voice: where to get one (as the reminders' audio card offers it). */
export function VoiceHelp({ google }: { google: boolean }) {
  const [hint, setHint] = useState(false);
  return (
    <div className="rounded-xl bg-madder-wash p-3.5 text-[0.95rem] leading-7 text-madder">
      <p>
        {google
          ? "এই ফোনে এখনো বাংলা কণ্ঠ নেই। Google-এর “Speech Services”-এ বাংলা (Bangladesh) ভয়েস ডাউনলোড করে নিলেই পড়বে।"
          : "বাংলায় পড়তে Google-এর “Speech Services” লাগবে। Play Store থেকে সেটি ইনস্টল বা চালু করে বাংলা (Bangladesh) ভয়েস ডাউনলোড করুন।"}
      </p>
      <button
        type="button"
        className={`${CONTROL} mt-2.5 border-madder/40 text-madder`}
        onClick={() =>
          void import("@/lib/recitation-native")
            .then((m) => m.installBengaliVoice())
            .then((opened) => setHint(!opened))
            .catch(() => setHint(true))
        }
      >
        {google ? "বাংলা কণ্ঠ ডাউনলোড করুন" : "Speech Services খুলুন"}
      </button>
      {hint && <p className="mt-2">ফোনের সেটিংসে “Text-to-speech” খুলে দেখুন।</p>}
    </div>
  );
}

/** Whether a Bengali voice can read here (shared check; again when the app comes back to the front); undefined until known. */
export function useBengaliVoice(): Voice | undefined {
  const [voice, setVoice] = useState<Voice | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void checkVoice().then((v) => live && setVoice(v));
    const again = () => {
      if (document.visibilityState === "visible") void checkVoice(true).then((v) => live && setVoice(v));
    };
    if (IS_APP) document.addEventListener("visibilitychange", again);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", again);
    };
  }, []);
  return voice;
}

/**
 * "ফোনের কণ্ঠে শুনুন" for a passage given in each Quran translation (as PassageShare takes it: an ayah's whole
 * text per translation, a hadith's quoted excerpt in all three): it reads the one the reader has chosen.
 */
export function PassageListen({ texts, citation, className }: { texts: Record<Translation, string>; citation: string; className?: string }) {
  const t = useAppState()?.settings.translation;
  const text = t === "taisirul" ? texts.taisirul : t === "muhiuddin" ? texts.muhiuddin : texts.zakaria;
  return <ListenButton text={text} citation={citation} className={className} />;
}
