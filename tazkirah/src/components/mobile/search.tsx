"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { COLLECTIONS, COLLECTION_BY_SLUG } from "@/content/collections";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { GRADE_CLASS_BN, type GradeClass } from "@/lib/grades";
import { bnHadithNumber } from "@/lib/citation";
import { hadithHref, quranHref } from "@/lib/hrefs";
import {
  TOPICS,
  detectScript,
  matchText,
  parseJump,
  queryTerms,
  snippet,
  splitQuery,
  type Jump,
  type Script,
  type Seg,
  type TextMatch,
} from "@/lib/search-shared";
import { getJson } from "@/lib/app-data";
import { bn } from "@/lib/bn";
import { IconArrowUpRight, IconSearch } from "../icons";

type QuranRow = [number, number, number, string, string, string, string]; // id, surah, ayah, zakaria, taisirul, en, ar_plain
type HadithRow = [string, number, string, GradeClass]; // ref, chapter, text, grade: one file per book and script
type QHit = { id: number; surah: number; ayah: number; segs: Seg[]; score: number };
/** The excerpt is cut only for hits that make the list (`text`/`m` until then). */
type HHit = { c: string; ref: string; g: GradeClass; score: number; segs: Seg[] | null; text?: string; m?: TextMatch };

type Found = {
  quran: QHit[] | null; // null until the Quran is searched
  all: HHit[]; // the best KEEP hadith
  strong: HHit[]; // the best KEEP sahih or hasan hadith, kept apart so the filter loses none
  total: number;
  strongTotal: number;
  books: number; // hadith files to search
  done: number; // …searched so far
  finished: boolean;
  failed: boolean; // no hadith file could be read
};

const KEEP = 300;
const WEIGHT: Record<string, number> = { bukhari: 2, muslim: 1.5 };
const accepted = (g: GradeClass) => g === "sahih" || g === "hasan";
const tick = () => new Promise((r) => setTimeout(r, 0));

// ───────────── searches, kept for Back and the filter ─────────────

const found = new Map<string, Found>(); // by query, newest last
const listeners = new Set<() => void>();
let running: { q: string; stop: () => void } | null = null;

function publish(q: string, f: Found) {
  found.delete(q);
  found.set(q, f);
  for (const k of [...found.keys()].slice(0, -8)) if (k !== running?.q) found.delete(k);
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Where the reader was in a result list, for Back. */
type View = { showQ: number; showH: number; y: number };
const views = new Map<string, View>();
const viewOf = (q: string) => {
  let v = views.get(q);
  if (!v) {
    if (views.size >= 50) views.delete(views.keys().next().value!);
    views.set(q, (v = { showQ: 10, showH: 20, y: 0 }));
  }
  return v;
};

/** Parsed hadith search files of one script; let go a while after leaving the search. */
const files = { script: null as Script | null, rows: new Map<string, Promise<HadithRow[] | null>>() };
let release: ReturnType<typeof setTimeout> | undefined;

function hadithRows(script: Script, c: string): Promise<HadithRow[] | null> {
  if (files.script !== script) {
    files.script = script;
    files.rows.clear();
  }
  let p = files.rows.get(c);
  if (!p) {
    p = getJson<HadithRow[]>(`/data/search/hadith/${script}/${c}.json`, false).then(
      (rows) => (Array.isArray(rows) ? rows : null),
      () => null,
    );
    files.rows.set(c, p);
    void p.then((rows) => {
      if (!rows && files.rows.get(c) === p) files.rows.delete(c);
    });
  }
  return p;
}

/** The books that have a search file for this script, in collection order. */
async function hadithBooks(script: Script): Promise<string[]> {
  try {
    const index = await getJson<Partial<Record<Script, string[]>>>("/data/search/hadith/index.json");
    const list = index[script];
    if (Array.isArray(list)) return list.filter((c) => c in COLLECTION_BY_SLUG);
  } catch {
    /* no index: try every book */
  }
  return COLLECTIONS.map((c) => c.slug);
}

/** Best first, at most KEEP; the kept ones get their excerpt. */
function best(list: HHit[]): HHit[] {
  list.sort((a, b) => b.score - a.score);
  const kept = list.length > KEEP ? list.slice(0, KEEP) : list;
  for (const h of kept) {
    if (!h.segs && h.text && h.m) h.segs = snippet(h.text, h.m);
    h.text = undefined;
    h.m = undefined;
  }
  return kept;
}

async function scan(q: string, stopped: () => boolean) {
  const script = detectScript(q);
  const terms = queryTerms(q, script);
  let f: Found = { quran: null, all: [], strong: [], total: 0, strongTotal: 0, books: 0, done: 0, finished: false, failed: false };
  publish(q, f);
  try {
    const rows = await getJson<QuranRow[]>("/data/search/quran.json");
    if (stopped()) return;
    const quran: QHit[] = [];
    // the screen stays responsive: a pause every 25 ms of matching
    let slice = performance.now();
    for (const r of rows) {
      if (performance.now() - slice > 25) {
        await tick();
        if (stopped()) return;
        slice = performance.now();
      }
      for (const text of script === "bn" ? [r[3], r[4]] : script === "ar" ? [r[6]] : [r[5]]) {
        const m = matchText(text, terms, script);
        if (m) {
          quran.push({ id: r[0], surah: r[1], ayah: r[2], segs: snippet(text, m), score: m.score });
          break;
        }
      }
    }
    quran.sort((a, b) => b.score - a.score);
    const books = await hadithBooks(script);
    if (stopped()) return;
    publish(q, (f = { ...f, quran, books: books.length }));

    let all: HHit[] = [];
    let strong: HHit[] = [];
    let total = 0;
    let strongTotal = 0;
    let read = 0;
    for (let i = 0; i < books.length; i++) {
      const c = books[i];
      const list = await hadithRows(script, c);
      if (stopped()) return;
      if (list) {
        read++;
        for (let j = 0; j < list.length; j++) {
          if (performance.now() - slice > 25) {
            await tick(); // keep the screen responsive inside a big book
            if (stopped()) return;
            slice = performance.now();
          }
          const [ref, , text, g] = list[j];
          const m = matchText(text, terms, script);
          if (!m) continue;
          const hit: HHit = { c, ref, g, score: m.score + (WEIGHT[c] ?? 0) + (accepted(g) ? 1 : 0), segs: null, text, m };
          total++;
          all.push(hit);
          if (accepted(g)) {
            strongTotal++;
            strong.push(hit);
          }
        }
        all = best(all);
        strong = best(strong);
      }
      publish(q, (f = { ...f, all: all.slice(), strong: strong.slice(), total, strongTotal, done: i + 1 }));
      await tick();
      if (stopped()) return;
    }
    publish(q, { ...f, finished: true, failed: books.length > 0 && read === 0 });
  } catch {
    if (!stopped()) publish(q, { ...f, quran: f.quran ?? [], finished: true, failed: true });
  }
}

/** Starts the search for `q` unless it is done or under way; stops any other. */
function ensure(q: string) {
  const have = found.get(q);
  if ((have?.finished && !have.failed) || running?.q === q) return;
  running?.stop();
  let stopped = false;
  const run = {
    q,
    stop: () => {
      stopped = true;
      found.delete(q); // a half search is not kept
    },
  };
  running = run;
  void scan(q, () => stopped).finally(() => {
    if (running === run) running = null;
  });
}

const TEXT_CLASS: Record<Script, string> = { bn: "bn-text", en: "en-text", ar: "ar-hadith" };

const Snippet = ({ segs, script }: { segs: Seg[]; script: Script }) => (
  <span className={`mt-1 block ${TEXT_CLASS[script]}`} lang={script === "bn" ? undefined : script} dir={script === "ar" ? "rtl" : undefined}>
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

const JumpCard = ({ jump }: { jump: Jump }) => (
  <Link href={jump.href} className="leaf mt-6 flex items-center justify-between p-4 !shadow-none">
    <span>
      <span className="eyebrow block">সরাসরি যান</span>
      <span className="font-semibold text-ink">{jump.label}</span>
    </span>
    <IconArrowUpRight className="text-green-2" />
  </Link>
);

export function MobileSearch() {
  const params = useSearchParams();
  const router = useRouter();
  const q = (params.get("q") ?? "").trim();
  const sahihOnly = params.get("s") === "1";
  const [input, setInput] = useState(q);

  useEffect(() => setInput(q), [q]);

  useEffect(() => {
    clearTimeout(release);
    return () => {
      const free = () => {
        if (running) release = setTimeout(free, 30_000);
        else {
          files.rows.clear();
          files.script = null;
        }
      };
      release = setTimeout(free, 180_000);
    };
  }, []);

  const search = (text: string) => {
    const t = text.trim();
    if (!t) return;
    views.delete(t); // a new search opens at the top
    router.push(`/search/?q=${encodeURIComponent(t)}${sahihOnly ? "&s=1" : ""}`);
  };

  return (
    <div className="rise mx-auto max-w-3xl px-4 pt-8 sm:px-6">
      <h1 className="display text-[2rem] text-ink">খুঁজুন</h1>
      <p className="mt-1 text-[0.92rem] text-ink-3">বাংলা, ইংরেজি বা আরবিতে লিখে কুরআন ও হাদিসে খুঁজুন। ইন্টারনেট লাগবে না।</p>
      <form
        className="relative mt-6"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          search(input);
        }}
      >
        <IconSearch size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-3" />
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="field !min-h-14 !rounded-2xl !pl-12 !text-[1.05rem]"
          placeholder="যেমন: নামাজ ছেড়ে দেওয়া"
          aria-label="খোঁজার শব্দ"
          enterKeyHint="search"
        />
      </form>

      {!q && (
        <section className="mt-8">
          <h2 className="eyebrow mb-3">বিষয় ধরে খুঁজুন</h2>
          <div className="flex flex-wrap gap-2">
            {TOPICS.map((t) => (
              <button key={t} type="button" className="chip" onClick={() => search(t)}>
                {t}
              </button>
            ))}
          </div>
          <p className="mt-8 text-[0.88rem] leading-7 text-ink-3">
            সরাসরি যেতে লিখুন: <span className="font-medium text-ink-2">২:২৫৫</span> (সূরা:আয়াত), <span className="font-medium text-ink-2">বুখারী ৫২৭</span>,{" "}
            <span className="font-medium text-ink-2">মুসলিম ৮২ক</span>
          </p>
        </section>
      )}

      {q && <Results key={q} q={q} sahihOnly={sahihOnly} onSearch={search} />}
    </div>
  );
}

function Results({ q, sahihOnly, onSearch }: { q: string; sahihOnly: boolean; onSearch: (text: string) => void }) {
  const script = useMemo(() => detectScript(q), [q]);
  const words = useMemo(() => [...new Set(splitQuery(q, script).map((w) => w.raw))], [q, script]);
  const hasTerms = useMemo(() => queryTerms(q, script).length > 0, [q, script]);
  const jump = useMemo(() => parseJump(q), [q]);
  const res = useSyncExternalStore(
    subscribe,
    () => found.get(q) ?? null,
    () => null,
  );
  const [showQ, setShowQ] = useState(() => views.get(q)?.showQ ?? 10);
  const [showH, setShowH] = useState(() => views.get(q)?.showH ?? 20);
  /** Back to a list the reader had scrolled: where to put them once the list is there. */
  const restoreY = useRef(views.get(q)?.y ?? 0);

  useEffect(() => {
    if (hasTerms) ensure(q);
  }, [q, hasTerms]);

  useEffect(() => {
    const v = viewOf(q);
    v.showQ = showQ;
    v.showH = showH;
  }, [q, showQ, showH]);

  useLayoutEffect(() => {
    const save = () => {
      viewOf(q).y = window.scrollY;
    };
    const touched = () => {
      restoreY.current = 0;
    };
    window.addEventListener("scroll", save, { passive: true });
    window.addEventListener("touchstart", touched, { passive: true });
    window.addEventListener("wheel", touched, { passive: true });
    return () => {
      window.removeEventListener("scroll", save);
      window.removeEventListener("touchstart", touched);
      window.removeEventListener("wheel", touched);
    };
  }, [q]);

  useLayoutEffect(() => {
    const y = restoreY.current;
    if (!y || !res?.quran) return;
    const room = document.documentElement.scrollHeight - window.innerHeight;
    if (room >= y || res.finished) {
      window.scrollTo(0, Math.min(y, room));
      restoreY.current = 0;
    }
  }, [res]);

  const toggleSahih = () => {
    const p = new URLSearchParams(window.location.search);
    if (sahihOnly) p.delete("s");
    else p.set("s", "1");
    window.history.replaceState(null, "", `${window.location.pathname}?${p}`);
  };

  if (!hasTerms) {
    return jump ? <JumpCard jump={jump} /> : <p className="mt-6 text-ink-3">খোঁজার মতো কোনো শব্দ পাওয়া যায়নি। একটি শব্দ লিখে আবার খুঁজুন।</p>;
  }

  const quran = res?.quran ?? null;
  const list = res ? (sahihOnly ? res.strong : res.all) : [];
  const total = res ? (sahihOnly ? res.strongTotal : res.total) : 0;
  const finished = !!res?.finished;
  const nothing = finished && !res?.failed && quran?.length === 0 && res?.total === 0;
  // "মুসলিম ৮২ক" finds no text, only its jump: show that alone
  if (jump && nothing) return <JumpCard jump={jump} />;

  return (
    <>
      {jump && <JumpCard jump={jump} />}
      <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-rule pb-4">
        <span className="text-[0.88rem] text-ink-3">
          কুরআন · {bn(quran?.length ?? 0)} &nbsp; হাদিস · {bn(total)}
          {!finished && (res?.books ? ` (খোঁজা হচ্ছে ${bn(res.done)}/${bn(res.books)})` : " (খোঁজা হচ্ছে…)")}
        </span>
        <button type="button" className="chip ml-auto" aria-pressed={sahihOnly} onClick={toggleSahih}>
          শুধু সহীহ ও হাসান
        </button>
      </div>

      {nothing && words.length > 1 && (
        <div className="mt-6">
          <p className="text-ink-3">সব শব্দ একসাথে কোথাও মেলেনি। আলাদা করে খুঁজে দেখুন:</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {words.map((w) => (
              <button key={w} type="button" className="chip" onClick={() => onSearch(w)}>
                {w}
              </button>
            ))}
          </div>
        </div>
      )}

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
                  {/* Arabic is searched in a plain form (no harakat, letters folded) that is not the text itself: no excerpt */}
                  {script !== "ar" && <Snippet segs={a.segs} script={script} />}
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
        {finished && res?.failed ? (
          <p className="py-3 text-ink-3">হাদিস খোঁজা গেল না।</p>
        ) : (
          finished &&
          total === 0 && <p className="py-3 text-ink-3">{sahihOnly && res?.total ? "সহীহ বা হাসান হাদিসে মেলেনি।" : "হাদিসে মেলেনি।"}</p>
        )}
        <ul className="divide-y divide-rule">
          {list.slice(0, showH).map((h) => (
            <li key={`${h.c}:${h.ref}`}>
              <Link href={hadithHref(h.c, h.ref)} className="block py-4">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[0.82rem] font-semibold text-green-2">
                    {COLLECTION_BY_SLUG[h.c]?.bn} {bnHadithNumber(h.ref)}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[0.78rem] font-semibold ${accepted(h.g) ? "bg-green-wash text-green" : h.g === "daif" ? "bg-madder-wash text-madder" : "bg-paper-sunk text-ink-3"}`}
                  >
                    {GRADE_CLASS_BN[h.g]}
                  </span>
                </span>
                {h.segs && script !== "ar" && <Snippet segs={h.segs} script={script} />}
              </Link>
            </li>
          ))}
        </ul>
        {list.length > showH && (
          <button type="button" className="btn btn-text !px-0" onClick={() => setShowH((n) => n + 30)}>
            আরও হাদিস
          </button>
        )}
        {finished && list.length <= showH && total > list.length && (
          <p className="mt-2 text-[0.88rem] leading-7 text-ink-3">
            মোট {bn(total)}টির মধ্যে প্রথম {bn(list.length)}টি দেখানো হলো। আরও নির্দিষ্ট শব্দ লিখে খুঁজুন।
          </p>
        )}
      </section>
    </>
  );
}
