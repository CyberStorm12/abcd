"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import chapterNames from "@/content/chapter-names-bn.json";
import { bn, fromBnDigits } from "@/lib/bn";
import { bnHadithNumber } from "@/lib/citation";
import { chapterHref, hadithHref } from "@/lib/hrefs";
import { getJson } from "@/lib/app-data";
import { HadithItem, type HadithData } from "../hadith-item";
import { IconBack, IconChevron } from "../icons";

type ChapterFile = { items: (Omit<HadithData, "chapter"> & { n: number })[] };
const NAMES = chapterNames as Record<string, Record<string, string>>;
const chapterNums = (c: string) => Object.keys(NAMES[c] ?? {}).map(Number).sort((a, b) => a - b);
const PAGE = 20;

/** /hadith/chapter/?c=bukhari&n=9 — one chapter, rendered from bundled JSON. */
export function MobileChapter() {
  const q = useSearchParams();
  const c = q.get("c") ?? "";
  const n = Number(q.get("n"));
  const meta = COLLECTION_BY_SLUG[c];
  const [data, setData] = useState<ChapterFile | null>(null);
  const [error, setError] = useState(false);
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    setData(null);
    setShown(PAGE);
    if (!meta || !Number.isFinite(n)) return setError(true);
    getJson<ChapterFile>(`/data/hadith/${c}/${n}.json`).then(setData).catch(() => setError(true));
  }, [c, n, meta]);

  const nums = useMemo(() => chapterNums(c), [c]);
  const next = nums[nums.indexOf(n) + 1];
  if (error || !meta) return <p className="mx-auto max-w-3xl px-4 py-16 text-ink-3">অধ্যায়টি পাওয়া যায়নি।</p>;

  return (
    <div className="rise mx-auto max-w-3xl px-4 pt-6 sm:px-6">
      <Link href={`/hadith/${c}/`} className="inline-flex items-center gap-1 text-[0.88rem] text-ink-3 hover:text-ink">
        <IconBack size={16} /> {meta.bn}
      </Link>
      <header className="mt-5 mb-4 border-b border-rule pb-6">
        <p className="eyebrow">
          অধ্যায় {bn(n)}
          {data ? ` · ${bn(data.items.length)} হাদিস` : ""}
        </p>
        <h1 className="display mt-1 text-[1.6rem] leading-snug text-ink">{NAMES[c]?.[String(n)] ?? `অধ্যায় ${bn(n)}`}</h1>
      </header>
      {!data ? (
        <p className="py-10 text-ink-3" aria-busy>
          …
        </p>
      ) : (
        <>
          {data.items.slice(0, shown).map((h) => (
            <HadithItem key={h.ref} collection={c} h={{ ...h, chapter: n }} />
          ))}
          <nav className="mt-8 flex items-center justify-between gap-3">
            {shown < data.items.length ? (
              <button type="button" className="btn btn-quiet" onClick={() => setShown((s) => s + PAGE)}>
                আরও {bn(Math.min(PAGE, data.items.length - shown))}টি হাদিস
              </button>
            ) : (
              <span />
            )}
            {next !== undefined && (
              <Link className="btn btn-quiet" href={chapterHref(c, next)}>
                পরের অধ্যায় <IconChevron size={16} />
              </Link>
            )}
          </nav>
        </>
      )}
    </div>
  );
}

/** /hadith/view/?c=muslim&r=82a — a single narration. */
export function MobileHadith() {
  const q = useSearchParams();
  const c = q.get("c") ?? "";
  const r = (q.get("r") ?? "").toLowerCase();
  const meta = COLLECTION_BY_SLUG[c];
  const [state, setState] = useState<{ h: HadithData; prev?: string; next?: string; chapter: number } | "missing" | null>(null);

  useEffect(() => {
    setState(null);
    if (!meta) return setState("missing");
    (async () => {
      const refs = await getJson<Record<string, number>>(`/data/hadith/${c}/refs.json`);
      const ref = refs[r] !== undefined ? r : refs[`${r}a`] !== undefined ? `${r}a` : null; // Muslim "82" → "82a"
      if (!ref) return setState("missing");
      const chapter = refs[ref];
      const file = await getJson<ChapterFile>(`/data/hadith/${c}/${chapter}.json`);
      const i = file.items.findIndex((x) => x.ref === ref);
      if (i < 0) return setState("missing");
      setState({ h: { ...file.items[i], chapter }, prev: file.items[i - 1]?.ref, next: file.items[i + 1]?.ref, chapter });
    })().catch(() => setState("missing"));
  }, [c, r, meta]);

  if (state === "missing" || !meta) return <p className="mx-auto max-w-3xl px-4 py-16 text-ink-3">হাদিসটি পাওয়া যায়নি।</p>;
  if (!state) return <div className="min-h-[60vh]" aria-busy />;
  return (
    <div className="rise mx-auto max-w-3xl px-4 pt-6 sm:px-6">
      <Link href={chapterHref(c, state.chapter)} className="inline-flex items-center gap-1 text-[0.88rem] text-ink-3 hover:text-ink">
        <IconBack size={16} /> {NAMES[c]?.[String(state.chapter)] ?? meta.bn}
      </Link>
      <div className="mt-6">
        <HadithItem collection={c} h={state.h} standalone />
      </div>
      <nav className="mt-10 flex items-center justify-between gap-3 border-t border-rule pt-5" aria-label="হাদিস নেভিগেশন">
        {state.prev ? (
          <Link className="btn btn-quiet" href={hadithHref(c, state.prev)}>
            <IconBack size={16} /> {bnHadithNumber(state.prev)}
          </Link>
        ) : (
          <span />
        )}
        {state.next && (
          <Link className="btn btn-quiet" href={hadithHref(c, state.next)}>
            {bnHadithNumber(state.next)} <IconChevron size={16} />
          </Link>
        )}
      </nav>
    </div>
  );
}

/** "Go to hadith number" on a collection page. */
export function JumpToNumber({ collection }: { collection: string }) {
  const router = useRouter();
  const [v, setV] = useState("");
  return (
    <form
      className="mt-5 flex max-w-sm gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const ref = fromBnDigits(v.trim()).toLowerCase();
        if (ref) router.push(hadithHref(collection, ref));
      }}
    >
      <input value={v} onChange={(e) => setV(e.target.value)} className="field" placeholder="হাদিস নম্বর, যেমন ৫২৭" inputMode="numeric" aria-label="হাদিস নম্বর" />
      <button className="btn btn-quiet shrink-0" type="submit">
        যান
      </button>
    </form>
  );
}
