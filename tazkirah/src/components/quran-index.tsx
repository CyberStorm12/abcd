"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAppState } from "@/lib/store";
import { bn, fromBnDigits } from "@/lib/bn";
import { Star } from "./ornament";
import { IconChevron, IconSearch } from "./icons";

export type SurahItem = { id: number; bn: string; ar: string; en: string; ayahs: number; makki: boolean };
export type JuzItem = { id: number; surah: number; ayah: number; surahBn: string };

export function QuranIndex({ surahs, juz }: { surahs: SurahItem[]; juz: JuzItem[] }) {
  const app = useAppState();
  const [q, setQ] = useState("");
  const [view, setView] = useState<"surah" | "juz">("surah");
  const last = app?.lastRead;

  const list = useMemo(() => {
    const t = fromBnDigits(q.trim()).toLowerCase();
    if (!t) return surahs;
    return surahs.filter((s) => String(s.id) === t || s.bn.includes(q.trim()) || s.en.toLowerCase().includes(t) || s.ar.includes(q.trim()));
  }, [q, surahs]);

  return (
    <div className="space-y-6">
      {last && (
        <Link href={`/quran/${last.surah}#${last.ayah}`} className="leaf flex items-center justify-between gap-4 p-4 transition hover:!border-rule-strong">
          <span>
            <span className="eyebrow block">যেখানে থেমেছিলেন</span>
            <span className="mt-0.5 block font-semibold text-ink">
              সূরা {surahs[last.surah - 1]?.bn} · আয়াত {bn(last.ayah)}
            </span>
          </span>
          <IconChevron className="text-ink-3" />
        </Link>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1">
          <IconSearch size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" />
          <input className="field !pl-10" placeholder="সূরার নাম বা নম্বর" value={q} onChange={(e) => setQ(e.target.value)} aria-label="সূরা খুঁজুন" />
        </div>
        <div className="flex gap-1.5" role="tablist" aria-label="তালিকা">
          <button type="button" role="tab" aria-selected={view === "surah"} aria-pressed={view === "surah"} className="chip" onClick={() => setView("surah")}>
            সূরা
          </button>
          <button type="button" role="tab" aria-selected={view === "juz"} aria-pressed={view === "juz"} className="chip" onClick={() => setView("juz")}>
            পারা
          </button>
        </div>
      </div>

      {view === "surah" ? (
        <ol className="grid gap-x-8 sm:grid-cols-2">
          {list.map((s) => (
            <li key={s.id} className="border-b border-rule/70">
              <Link href={`/quran/${s.id}`} className="group flex items-center gap-4 py-3.5">
                <Star size={38} className="text-gold transition group-hover:text-green">
                  <span className="text-[0.78rem] font-semibold text-ink-2">{bn(s.id)}</span>
                </Star>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink group-hover:text-green">{s.bn}</span>
                  <span className="text-[0.8rem] text-ink-3">
                    {s.makki ? "মাক্কী" : "মাদানী"} · {bn(s.ayahs)} আয়াত
                  </span>
                </span>
                <span className="font-quran text-[1.45rem] text-ink-2" lang="ar" dir="rtl">
                  {s.ar}
                </span>
              </Link>
            </li>
          ))}
          {!list.length && <li className="py-6 text-ink-3">কোনো সূরা মেলেনি।</li>}
        </ol>
      ) : (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {juz.map((j) => (
            <li key={j.id}>
              <Link href={`/quran/${j.surah}#${j.ayah}`} className="leaf flex items-center gap-3 p-3.5 !shadow-none transition hover:!border-rule-strong">
                <Star size={34} className="text-gold">
                  <span className="text-[0.74rem] font-semibold text-ink-2">{bn(j.id)}</span>
                </Star>
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">পারা {bn(j.id)}</span>
                  <span className="block truncate text-[0.78rem] text-ink-3">
                    {j.surahBn} {bn(j.surah)}:{bn(j.ayah)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
