"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { update, useAppState } from "@/lib/store";
import { bn, fromBnDigits } from "@/lib/bn";
import { quranHref } from "@/lib/hrefs";
import { ReadLink } from "./quran-reader";
import { Star } from "./ornament";
import { IconChevron, IconClose, IconSearch } from "./icons";
import { useJumpTarget } from "./jump-target";

export type SurahItem = { id: number; bn: string; ar: string; en: string; ayahs: number; makki: boolean };
export type JuzItem = { id: number; surah: number; ayah: number; surahBn: string };
export type Place = { surah: number; ayah: number };

/** A real ayah (counts: each surah's number of ayahs), so old or damaged saved data can't make a broken link. */
export function isAyah(p: unknown, counts: number[]): p is Place {
  if (!p || typeof p !== "object") return false;
  const { surah, ayah } = p as Place;
  return Number.isInteger(surah) && Number.isInteger(ayah) && surah >= 1 && surah <= counts.length && ayah >= 1 && ayah <= counts[surah - 1];
}

/** Saved bookmarks ("q:2:255"), newest first, without repeats or anything that isn't an ayah. */
export function bookmarkList(keys: unknown, counts: number[]): (Place & { key: string })[] {
  if (!Array.isArray(keys)) return [];
  const out: (Place & { key: string })[] = [];
  const seen = new Set<string>();
  for (let i = keys.length - 1; i >= 0; i--) {
    const key = keys[i];
    const m = typeof key === "string" ? /^q:(\d{1,3}):(\d{1,3})$/.exec(key) : null;
    if (!m || seen.has(key)) continue;
    const place = { surah: Number(m[1]), ayah: Number(m[2]) };
    if (!isAyah(place, counts)) continue;
    seen.add(key);
    out.push({ key, ...place });
  }
  return out;
}

/** Bookmarks shown before "সবগুলো দেখুন". */
const FEW = 3;
/** The bookmarks' heading, the list's address on the page ("/quran/#bookmarks-h"). */
const BOOKMARKS_ID = "bookmarks-h";

export function QuranIndex({ surahs, juz }: { surahs: SurahItem[]; juz: JuzItem[] }) {
  const app = useAppState();
  const [q, setQ] = useState("");
  const [view, setView] = useState<"surah" | "juz">("surah");
  const [allMarks, setAllMarks] = useState(false);
  const counts = useMemo(() => surahs.map((s) => s.ayahs), [surahs]);
  const lastRead = app?.lastRead;
  const last = isAyah(lastRead, counts) ? lastRead : null;
  const marks = useMemo(() => bookmarkList(app?.bookmarks, counts), [app?.bookmarks, counts]);
  // "/quran/#bookmarks-h" (voice's "আমার বুকমার্ক"): the list, all of it, in view once it is there
  useJumpTarget(BOOKMARKS_ID, marks.length > 0);
  useEffect(() => {
    if (window.location.hash === `#${BOOKMARKS_ID}`) setAllMarks(true);
  }, []);

  const list = useMemo(() => {
    const t = fromBnDigits(q.trim()).toLowerCase();
    if (!t) return surahs;
    return surahs.filter((s) => String(s.id) === t || s.bn.includes(q.trim()) || s.en.toLowerCase().includes(t) || s.ar.includes(q.trim()));
  }, [q, surahs]);

  const unmark = (key: string) => update((s) => ({ ...s, bookmarks: (Array.isArray(s.bookmarks) ? s.bookmarks : []).filter((b) => b !== key) }));

  return (
    // a container: with a large font the পারা grid becomes one column
    <div className="@container space-y-6">
      {last && (
        <ReadLink surah={last.surah} href={quranHref(last.surah, last.ayah)} className="leaf flex items-center justify-between gap-4 p-4 transition hover:!border-rule-strong">
          <span>
            <span className="eyebrow block">যেখানে থেমেছিলেন</span>
            <span className="mt-0.5 block font-semibold text-ink">
              সূরা {surahs[last.surah - 1].bn} · আয়াত {bn(last.ayah)}
            </span>
          </span>
          <IconChevron className="text-ink-3" />
        </ReadLink>
      )}

      {marks.length > 0 && (
        <section aria-labelledby={BOOKMARKS_ID}>
          <h2 id={BOOKMARKS_ID} className="eyebrow mb-2">
            বুকমার্ক
          </h2>
          <ul className="leaf divide-y divide-rule !shadow-none">
            {(allMarks ? marks : marks.slice(0, FEW)).map((m) => (
              <li key={m.key} className="flex items-center">
                <Link href={quranHref(m.surah, m.ayah)} className="flex min-h-12 min-w-0 flex-1 items-center py-2 pl-4 font-semibold text-ink transition hover:text-green">
                  সূরা {surahs[m.surah - 1].bn} · আয়াত {bn(m.ayah)}
                </Link>
                <button
                  type="button"
                  onClick={() => unmark(m.key)}
                  aria-label={`বুকমার্ক সরান: সূরা ${surahs[m.surah - 1].bn}, আয়াত ${bn(m.ayah)}`}
                  className="mr-1 inline-flex min-h-12 shrink-0 items-center gap-1 rounded-full px-3 text-[0.95rem] text-ink-2 transition hover:bg-paper-sunk hover:text-ink"
                >
                  <IconClose size={16} /> সরান
                </button>
              </li>
            ))}
          </ul>
          {marks.length > FEW && (
            <button type="button" onClick={() => setAllMarks((v) => !v)} aria-expanded={allMarks} className="btn btn-text mt-1 !px-1">
              {allMarks ? "কম দেখান" : `সবগুলো দেখুন (${bn(marks.length)})`}
            </button>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1">
          <IconSearch size={18} className="pointer-events-none absolute top-1/2 left-[14px] -translate-y-1/2 text-ink-3" />
          <input className="field !pl-[40px]" placeholder="সূরার নাম বা নম্বর" value={q} onChange={(e) => setQ(e.target.value)} aria-label="সূরা খুঁজুন" />
        </div>
        <div className="flex gap-2" role="tablist" aria-label="তালিকা">
          <button type="button" role="tab" aria-selected={view === "surah"} aria-pressed={view === "surah"} className="chip" onClick={() => setView("surah")}>
            সূরা
          </button>
          <button type="button" role="tab" aria-selected={view === "juz"} aria-pressed={view === "juz"} className="chip" onClick={() => setView("juz")}>
            পারা
          </button>
        </div>
      </div>

      {view === "surah" ? (
        <ol className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
          {list.map((s) => (
            <li key={s.id} className="border-b border-rule/70">
              {/* with a large font the Arabic name goes under the Bengali, rather than squeezing it */}
              <ReadLink surah={s.id} href={quranHref(s.id)} className="group flex flex-wrap items-center gap-x-[min(1rem,4vw)] gap-y-1 py-3.5">
                <Star size="2.75rem" className="text-gold transition group-hover:text-green">
                  <span className="text-[0.95rem] font-semibold text-ink-2">{bn(s.id)}</span>
                </Star>
                <span className="min-w-0 flex-1 basis-[8rem]">
                  <span className="block font-semibold text-ink group-hover:text-green">{s.bn}</span>
                  <span className="text-[0.95rem] text-ink-3">
                    {s.makki ? "মাক্কী" : "মাদানী"} · {bn(s.ayahs)} আয়াত
                  </span>
                </span>
                <span className="ml-auto font-quran text-[1.45rem] text-ink-2" lang="ar" dir="rtl">
                  {s.ar}
                </span>
              </ReadLink>
            </li>
          ))}
          {!list.length && <li className="py-6 text-ink-3">কোনো সূরা মেলেনি।</li>}
        </ol>
      ) : (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 @max-2xs:grid-cols-1">
          {juz.map((j) => (
            <li key={j.id}>
              {/* a পারা that starts a surah opens at its top, with the name and bismillah */}
              <ReadLink
                surah={j.surah}
                href={quranHref(j.surah, j.ayah > 1 ? j.ayah : undefined)}
                className="leaf flex h-full items-center gap-3 p-3.5 !shadow-none transition hover:!border-rule-strong"
              >
                <Star size="2.5rem" className="text-gold">
                  <span className="text-[0.95rem] font-semibold text-ink-2">{bn(j.id)}</span>
                </Star>
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">পারা {bn(j.id)}</span>
                  <span className="block truncate text-[0.95rem] text-ink-3">{j.surahBn}</span>
                  <span className="block text-[0.95rem] text-ink-3">
                    {bn(j.surah)}:{bn(j.ayah)}
                  </span>
                </span>
              </ReadLink>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
