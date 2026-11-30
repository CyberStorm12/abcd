"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { COLLECTIONS, COLLECTION_BY_SLUG } from "@/content/collections";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { GRADE_CLASS_BN, type GradeClass } from "@/lib/grades";
import { normalizeArabic } from "@/lib/arabic";
import { bnHadithNumber } from "@/lib/citation";
import { hadithHref, quranHref } from "@/lib/hrefs";
import { detectScript, parseJump, queryTerms } from "@/lib/search-shared";
import { getJson } from "@/lib/app-data";
import { bn } from "@/lib/bn";
import { IconArrowUpRight, IconSearch } from "../icons";

const TOPICS = ["নামাজ", "রোজা", "যাকাত", "হজ", "পিতামাতা", "ধৈর্য", "তাওবা", "দান", "গীবত", "মিথ্যা", "সুদ", "প্রতিবেশী", "জান্নাত", "জাহান্নাম", "কবর", "কিয়ামত", "দোয়া", "অহংকার", "ইয়াতীম", "শোকর"];

type QuranRow = [number, number, number, string, string, string, string]; // id, surah, ayah, zakaria, taisirul, en, ar_plain
type HadithRow = [string, number, string, GradeClass, number]; // ref, chapter, text, grade, hasBn
type Seg = { text: string; hit: boolean };
type QHit = { id: number; surah: number; ayah: number; segs: Seg[]; score: number };
type HHit = { c: string; ref: string; g: GradeClass; bnText: boolean; segs: Seg[]; score: number };

const WEIGHT: Record<string, number> = { bukhari: 2, muslim: 1.5 };
const isLetter = (ch: string | undefined) => !!ch && /[\p{L}\p{M}]/u.test(ch);

/** All occurrences of every term (each term = its accepted spellings); null if a term is missing. */
function match(text: string, terms: string[][]): [number, number][] | null {
  const lower = text.toLowerCase();
  const hits: [number, number][] = [];
  for (const forms of terms) {
    let found = false;
    for (const f of forms) {
      let i = lower.indexOf(f);
      while (i >= 0 && hits.length < 60) {
        // very short words must stand alone ("মা" shouldn't match inside "মানুষ")
        if (f.length > 2 || (!isLetter(lower[i - 1]) && !isLetter(lower[i + f.length]))) {
          // never cut a letter cluster: keep trailing vowel signs/virama with the highlight ("সালাত|ে" → "সালাতে")
          let end = i + f.length;
          while (end < lower.length && /\p{M}/u.test(lower[end])) end++;
          hits.push([i, end]);
          found = true;
        }
        i = lower.indexOf(f, i + f.length);
      }
    }
    if (!found) return null;
  }
  return hits.sort((a, b) => a[0] - b[0]);
}

function snippet(text: string, hits: [number, number][], radius = 80): Seg[] {
  const start = Math.max(0, hits[0][0] - radius);
  let end = Math.min(text.length, hits[0][1] + radius * 2);
  const sp = text.indexOf(" ", end);
  if (sp > 0 && sp - end < 20) end = sp;
  const segs: Seg[] = [];
  let pos = start;
  if (start > 0) segs.push({ text: "…", hit: false });
  for (const [a, b] of hits) {
    if (a < pos || b > end) continue;
    if (a > pos) segs.push({ text: text.slice(pos, a), hit: false });
    segs.push({ text: text.slice(a, b), hit: true });
    pos = b;
  }
  segs.push({ text: text.slice(pos, end) + (end < text.length ? "…" : ""), hit: false });
  return segs;
}

function score(hits: [number, number][], terms: number) {
  const span = hits[hits.length - 1][0] - hits[0][0];
  return Math.min(hits.length, 8) + (terms > 1 && span < 80 ? 6 : 0);
}

const Snippet = ({ segs, className }: { segs: Seg[]; className: string }) => (
  <span className={className}>
    {segs.map((s, i) =>
      s.hit ? (
        <mark key={i} className="hit">
          {s.text}
        </mark>
      ) : (
        <span key={i}>{s.text}</span>
      ),
    )}
  </span>
);

export function MobileSearch() {
  const params = useSearchParams();
  const router = useRouter();
  const q = (params.get("q") ?? "").trim();
  const [input, setInput] = useState(q);
  const [sahihOnly, setSahihOnly] = useState(false);
  const [quran, setQuran] = useState<QHit[] | null>(null);
  const [hadith, setHadith] = useState<HHit[]>([]);
  const [progress, setProgress] = useState(0);
  const [showQ, setShowQ] = useState(10);
  const [showH, setShowH] = useState(20);
  const jump = useMemo(() => (q ? parseJump(q) : null), [q]);

  useEffect(() => setInput(q), [q]);

  useEffect(() => {
    setQuran(null);
    setHadith([]);
    setProgress(0);
    setShowQ(10);
    setShowH(20);
    if (!q) return;
    let cancelled = false;
    const script = detectScript(q);
    const terms = queryTerms(q, script, normalizeArabic);
    if (!terms.length) return;
    (async () => {
      const rows = await getJson<QuranRow[]>("/data/search/quran.json");
      const qh: QHit[] = [];
      for (const r of rows) {
        const fields = script === "bn" ? [r[3], r[4]] : script === "ar" ? [r[6]] : [r[5]];
        for (const text of fields) {
          const hits = match(text, terms);
          if (hits) {
            qh.push({ id: r[0], surah: r[1], ayah: r[2], segs: snippet(text, hits), score: score(hits, terms.length) });
            break;
          }
        }
      }
      if (cancelled) return;
      setQuran(qh.sort((a, b) => b.score - a.score));
      if (script === "ar") return setProgress(COLLECTIONS.length); // hadith search is in Bengali/English
      const found: HHit[] = [];
      for (let i = 0; i < COLLECTIONS.length; i++) {
        const c = COLLECTIONS[i].slug;
        const list = await getJson<HadithRow[]>(`/data/search/hadith/${c}.json`, false); // streamed, not kept
        if (cancelled) return;
        for (const [ref, , text, g, hasBn] of list) {
          if (sahihOnly && g !== "sahih" && g !== "hasan") continue;
          const hits = match(text, terms);
          if (hits) found.push({ c, ref, g, bnText: hasBn === 1, segs: snippet(text, hits), score: score(hits, terms.length) + (WEIGHT[c] ?? 0) + (g === "sahih" || g === "hasan" ? 1 : 0) });
        }
        found.sort((a, b) => b.score - a.score);
        setHadith(found.slice(0, 300));
        setProgress(i + 1);
        await new Promise((r) => setTimeout(r, 0));
      }
    })().catch(() => setProgress(COLLECTIONS.length));
    return () => {
      cancelled = true;
    };
  }, [q, sahihOnly]);

  const submit = (text: string) => router.push(`/search/?q=${encodeURIComponent(text.trim())}`);
  const done = progress >= COLLECTIONS.length;

  return (
    <div className="rise mx-auto max-w-3xl px-4 pt-8 sm:px-6">
      <h1 className="display text-[2rem] text-ink">খুঁজুন</h1>
      <p className="mt-1 text-[0.92rem] text-ink-3">কুরআন ও হাদিসে — বাংলা, ইংরেজি বা আরবিতে। ইন্টারনেট ছাড়াই, ফোনের ভেতরে।</p>
      <form
        className="relative mt-6"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) submit(input);
        }}
      >
        <IconSearch size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-3" />
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="field !min-h-14 !rounded-2xl !pl-12 !text-[1.05rem]"
          placeholder="যেমন: নামাজ ছেড়ে দেওয়া, ২:২৫৫, বুখারী ৫২৭"
          aria-label="খোঁজার শব্দ"
          enterKeyHint="search"
        />
      </form>

      {!q && (
        <section className="mt-8">
          <h2 className="eyebrow mb-3">বিষয় ধরে খুঁজুন</h2>
          <div className="flex flex-wrap gap-2">
            {TOPICS.map((t) => (
              <button key={t} type="button" className="chip" onClick={() => submit(t)}>
                {t}
              </button>
            ))}
          </div>
        </section>
      )}

      {q && (
        <>
          {jump && (
            <Link href={jump.href} className="leaf mt-6 flex items-center justify-between p-4 !shadow-none">
              <span>
                <span className="eyebrow block">সরাসরি যান</span>
                <span className="font-semibold text-ink">{jump.label}</span>
              </span>
              <IconArrowUpRight className="text-green-2" />
            </Link>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-rule pb-4">
            <span className="text-[0.88rem] text-ink-3">
              কুরআন · {bn(quran?.length ?? 0)} &nbsp; হাদিস · {bn(hadith.length)}
              {!done && ` (খোঁজা হচ্ছে ${bn(progress)}/${bn(COLLECTIONS.length)})`}
            </span>
            <button type="button" className="chip ml-auto" aria-pressed={sahihOnly} onClick={() => setSahihOnly((v) => !v)}>
              শুধু সহীহ ও হাসান
            </button>
          </div>

          <section className="mt-6">
            <h2 className="display mb-2 text-[1.2rem]">কুরআন</h2>
            {quran === null ? (
              <p className="py-3 text-ink-3">…</p>
            ) : quran.length === 0 ? (
              <p className="py-3 text-ink-3">কুরআনে মেলেনি।</p>
            ) : (
              <ul className="divide-y divide-rule">
                {quran.slice(0, showQ).map((a) => (
                  <li key={a.id}>
                    <Link href={quranHref(a.surah, a.ayah)} className="block py-4">
                      <span className="text-[0.82rem] font-semibold text-green-2">
                        সূরা {SURAH_NAMES_BN[a.surah - 1]} {bn(a.surah)}:{bn(a.ayah)}
                      </span>
                      <Snippet segs={a.segs} className="bn-text mt-1 block" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {quran && quran.length > showQ && (
              <button type="button" className="btn btn-text !px-0" onClick={() => setShowQ((n) => n + 20)}>
                আরও আয়াত
              </button>
            )}
          </section>

          <section className="mt-8">
            <h2 className="display mb-2 text-[1.2rem]">হাদিস</h2>
            {done && hadith.length === 0 && <p className="py-3 text-ink-3">হাদিসে মেলেনি।</p>}
            <ul className="divide-y divide-rule">
              {hadith.slice(0, showH).map((h) => (
                <li key={`${h.c}:${h.ref}`}>
                  <Link href={hadithHref(h.c, h.ref)} className="block py-4">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[0.82rem] font-semibold text-green-2">
                        {COLLECTION_BY_SLUG[h.c]?.bn} {bnHadithNumber(h.ref)}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[0.7rem] font-semibold ${h.g === "sahih" || h.g === "hasan" ? "bg-green-wash text-green" : h.g === "daif" ? "bg-madder-wash text-madder" : "bg-paper-sunk text-ink-3"}`}>
                        {GRADE_CLASS_BN[h.g]}
                      </span>
                    </span>
                    <Snippet segs={h.segs} className={`mt-1 block ${h.bnText ? "bn-text" : "en-text"}`} />
                  </Link>
                </li>
              ))}
            </ul>
            {hadith.length > showH && (
              <button type="button" className="btn btn-text !px-0" onClick={() => setShowH((n) => n + 30)}>
                আরও হাদিস
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
