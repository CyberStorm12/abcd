"use client";

import { useState } from "react";
import type { PrayerName } from "@/content/deeds";
import { toggleTrack, useAppState } from "@/lib/store";
import { ymdIn, ymdKey } from "@/lib/time";
import { PRAYER_BN } from "@/lib/settings";
import { IconCheck, IconCopy, IconShare } from "./icons";

export function MarkPrayed({ prayer }: { prayer: PrayerName }) {
  const app = useAppState();
  if (!app) return null;
  const tz = app.settings.place?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const day = ymdKey(ymdIn(new Date(), tz));
  const done = (app.tracks[day] ?? []).includes(prayer);
  return (
    <button
      type="button"
      onClick={() => void toggleTrack(day, prayer)}
      aria-pressed={done}
      className={`btn w-full ${done ? "btn-quiet !border-green !text-green" : "btn-primary"}`}
    >
      {done ? (
        <>
          <IconCheck size={18} strokeWidth={2.2} /> {PRAYER_BN[prayer]} আদায় হয়েছে
        </>
      ) : (
        `${PRAYER_BN[prayer]} আদায় করেছি`
      )}
    </button>
  );
}

type AyahText = { n: number; ar: string; zakaria: string; taisirul: string; muhiuddin: string; en: string };

/** Quran ayahs in the reader's chosen translation. */
export function AyahTexts({ ayahs, surah }: { ayahs: AyahText[]; surah: number }) {
  const app = useAppState();
  const t = app?.settings.translation ?? "zakaria";
  const en = app?.settings.showEnglish ?? false;
  return (
    <div className="space-y-6" style={{ ["--ar-scale" as string]: app?.settings.arScale ?? 1 }}>
      {ayahs.map((a) => (
        <div key={a.n} className="space-y-2">
          <p className="ar-quran" lang="ar">
            {a.ar} <span className="font-sans text-[0.9rem] text-gold">﴿{a.n.toLocaleString("ar-EG")}﴾</span>
          </p>
          <p className="bn-quote">
            <span className="mr-1 align-top text-[0.75rem] text-ink-3">{surah}:{a.n}</span>
            {t === "taisirul" ? a.taisirul : t === "muhiuddin" ? a.muhiuddin : a.zakaria}
          </p>
          {en && <p className="en-text">{a.en}</p>}
        </div>
      ))}
    </div>
  );
}

export function EnglishToggleText({ text }: { text: string | null }) {
  const app = useAppState();
  if (!text || !app?.settings.showEnglish) return null;
  return <p className="en-text mt-4 border-t border-rule pt-4">{text}</p>;
}

export function CopyButton({ text, label = "কপি" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.82rem] text-ink-3 transition hover:bg-paper-sunk hover:text-ink"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? <IconCheck size={15} /> : <IconCopy size={15} />}
      {done ? "কপি হয়েছে" : label}
    </button>
  );
}

/** Native share sheet where available (mobile), otherwise copies the text. */
export function ShareButton({ text, path }: { text: string; path: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.82rem] text-ink-3 transition hover:bg-paper-sunk hover:text-ink"
      onClick={async () => {
        const url = new URL(path, location.origin).href;
        try {
          if (navigator.share) await navigator.share({ text: `${text}\n\n${url}` });
          else {
            await navigator.clipboard.writeText(`${text}\n\n${url}`);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }
        } catch {
          /* dismissed */
        }
      }}
    >
      <IconShare size={15} />
      {copied ? "কপি হয়েছে" : "শেয়ার"}
    </button>
  );
}
