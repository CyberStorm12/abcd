"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import chapterNames from "@/content/chapter-names-bn.json";
import { bn, fromBnDigits } from "@/lib/bn";
import { bnHadithNumber, parseHadithNumber } from "@/lib/citation";
import { chapterHref, hadithHref } from "@/lib/hrefs";
import { getJson } from "@/lib/app-data";
import { HadithItem, type HadithData } from "../hadith-item";
import { useKeepAwake } from "@/lib/keep-awake";
import { IconBack, IconChevron } from "../icons";

/** A bundled chapter (scripts/data/mobile.ts): its narrations, and the neighbouring chapters' last/first ref. */
type ChapterFile = { items: (Omit<HadithData, "chapter"> & { n: number | null })[]; before?: string; after?: string };
const NAMES = chapterNames as Record<string, Record<string, string>>;
const chapterNums = (c: string) => Object.keys(NAMES[c] ?? {}).map(Number).sort((a, b) => a - b);
const PAGE = 20;

/**
 * Coming Back to a chapter restores how much of it was open and where it was scrolled. The view
 * is kept per URL in sessionStorage, and used only after a history traversal (Back, Forward).
 */
let poppedUrl: string | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    poppedUrl = location.pathname + location.search;
  });
}
type View = { shown: number; y: number };
function readView(key: string): View | null {
  if (poppedUrl !== key) return null;
  poppedUrl = null; // once: a later link to the same chapter opens it from the top
  try {
    const v = JSON.parse(sessionStorage.getItem(`view:${key}`) ?? "null");
    return v && Number.isFinite(v.shown) && Number.isFinite(v.y) ? v : null;
  } catch {
    return null;
  }
}
function writeView(key: string, v: View) {
  try {
    sessionStorage.setItem(`view:${key}`, JSON.stringify(v));
  } catch {
    // storage blocked: Back just opens the chapter from the top
  }
}

/** /hadith/chapter/?c=bukhari&n=9 — one chapter, rendered from bundled JSON. */
export function MobileChapter() {
  const q = useSearchParams();
  const c = q.get("c") ?? "";
  const n = Number(q.get("n"));
  const meta = COLLECTION_BY_SLUG[c];
  const [data, setData] = useState<ChapterFile | null>(null);
  const [error, setError] = useState(false);
  const [shown, setShown] = useState(PAGE);
  // the screen stays on while the chapter is read
  useKeepAwake();
  /** where to put the page once the chapter has rendered: a saved scroll position, or a #h- target */
  const restore = useRef<{ y: number } | { target: string } | null>(null);

  useEffect(() => {
    setData(null);
    setError(false);
    setShown(PAGE);
    if (!meta || !Number.isFinite(n)) return setError(true);
    const saved = readView(location.pathname + location.search);
    let target: string | null = null;
    try {
      if (location.hash.startsWith("#h-")) target = decodeURIComponent(location.hash.slice(3));
    } catch {
      // a malformed #h- link: open the chapter from the top
    }
    let live = true;
    getJson<ChapterFile>(`/data/hadith/${c}/${n}.json`)
      .then((d) => {
        if (!live) return;
        const at = target ? d.items.findIndex((x) => x.ref === target) : -1;
        restore.current = saved ? { y: saved.y } : at >= 0 ? { target: target! } : null;
        setShown(Math.max(saved?.shown ?? PAGE, at >= 0 ? Math.ceil((at + 1) / PAGE) * PAGE : PAGE));
        setData(d);
      })
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [c, n, meta]);

  useLayoutEffect(() => {
    const r = restore.current;
    if (!data || !r) return;
    restore.current = null;
    if ("y" in r) window.scrollTo(0, r.y);
    else document.getElementById(`h-${r.target}`)?.scrollIntoView();
  }, [data]);

  // remember how much is open and the scroll position, for Back
  useEffect(() => {
    if (!data) return;
    const key = location.pathname + location.search;
    let frame = 0;
    const save = () => {
      frame = 0;
      if (location.pathname + location.search === key) writeView(key, { shown, y: window.scrollY });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(save);
    };
    save();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [data, shown]);

  const nums = useMemo(() => chapterNums(c), [c]);
  const next = nums[nums.indexOf(n) + 1];
  if (error || !meta) return <p className="mx-auto max-w-3xl gutter py-16 text-ink-3">অধ্যায়টি পাওয়া যায়নি।</p>;

  return (
    <div className="rise mx-auto max-w-3xl gutter pt-6 sm:px-6">
      <Link href={`/hadith/${c}/`} className="inline-flex min-h-12 items-center gap-1 text-[0.95rem] text-ink-2 hover:text-ink">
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
          <nav className="mt-8 flex flex-wrap items-center justify-between gap-3">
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
  const r = q.get("r") ?? "";
  const meta = COLLECTION_BY_SLUG[c];
  const [state, setState] = useState<{ h: HadithData; prev?: string; next?: string; chapter: number } | "missing" | null>(null);
  // the screen stays on while the hadith is read
  useKeepAwake();

  useEffect(() => {
    setState(null);
    if (!meta) return setState("missing");
    let live = true;
    (async () => {
      const asked = parseHadithNumber(r) ?? r.trim().toLowerCase();
      // ref → chapter, or "=ref" for a number the source merged into another record (bukhari 299 → 301)
      const refs = await getJson<Record<string, number | string>>(`/data/hadith/${c}/refs.json`);
      const cited = refs[asked] !== undefined ? asked : refs[`${asked}a`] !== undefined ? `${asked}a` : null; // Muslim "82" → "82a"
      const entry = cited ? refs[cited] : undefined;
      const ref = typeof entry === "string" ? entry.slice(1) : cited;
      const chapter = ref ? refs[ref] : undefined;
      if (!ref || typeof chapter !== "number") return live && setState("missing");
      const file = await getJson<ChapterFile>(`/data/hadith/${c}/${chapter}.json`);
      const i = file.items.findIndex((x) => x.ref === ref);
      if (!live) return;
      if (i < 0) return setState("missing");
      setState({
        h: { ...file.items[i], chapter, ...(cited !== ref ? { alias: cited! } : {}) },
        // across chapter ends too, in the order the chapter list shows them
        prev: file.items[i - 1]?.ref ?? file.before,
        next: file.items[i + 1]?.ref ?? file.after,
        chapter,
      });
    })().catch(() => live && setState("missing"));
    return () => {
      live = false;
    };
  }, [c, r, meta]);

  if (state === "missing" || !meta) return <p className="mx-auto max-w-3xl gutter py-16 text-ink-3">হাদিসটি পাওয়া যায়নি।</p>;
  if (!state) return <div className="min-h-[60vh]" aria-busy />;
  const chapterName = NAMES[c]?.[String(state.chapter)];
  return (
    <div className="rise mx-auto max-w-3xl gutter pt-6 sm:px-6">
      <Link
        href={chapterName ? `${chapterHref(c, state.chapter)}#h-${encodeURIComponent(state.h.ref)}` : `/hadith/${c}/`}
        className="inline-flex min-h-12 items-center gap-1 text-[0.95rem] text-ink-2 hover:text-ink"
      >
        <IconBack size={16} /> {chapterName ?? meta.bn}
      </Link>
      <div className="mt-6">
        <HadithItem collection={c} h={state.h} standalone />
      </div>
      <nav className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-5" aria-label="হাদিস নেভিগেশন">
        {state.prev ? (
          <Link className="btn btn-quiet" href={hadithHref(c, state.prev)}>
            <IconBack size={16} /> {bnHadithNumber(state.prev)}
          </Link>
        ) : (
          <span />
        )}
        {state.next && (
          <Link className="btn btn-quiet ml-auto" href={hadithHref(c, state.next)}>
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
      className="mt-5 flex max-w-sm flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const ref = parseHadithNumber(v) ?? fromBnDigits(v.trim()).toLowerCase();
        if (ref) router.push(hadithHref(collection, ref));
      }}
    >
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        className="field min-w-[min(12rem,100%)] flex-1"
        placeholder="হাদিস নম্বর, যেমন ৫২৭"
        inputMode={collection === "muslim" ? "text" : "numeric"}
        aria-label="হাদিস নম্বর"
      />
      <button className="btn btn-quiet shrink-0" type="submit">
        যান
      </button>
    </form>
  );
}
