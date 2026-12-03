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
import { FEW, PASTE_MAX, PASTE_SHOW, Vocab, anchorsNeeded, isPaste, nearQueries, pasteAnchors, pasteSpan, pasteStrong, pasteWords, type VocabRows } from "@/lib/search-fuzzy";
import { coverLibrary, coverOf, libraryEntries, libraryHref, searchLibrary, type CoverHit, type LibEntry, type LibHit } from "@/lib/search-library";
import { BOOK_COLLECTIONS, bookQueryLabel, lookupBookIndex, parseBookQuery, type BookCollection, type BookHit, type BookIndex } from "@/lib/book-numbers";
import type { Library } from "@/content/library-types";
import type { Duas } from "@/content/duas-types";
import { getJson } from "@/lib/app-data";
import { bn } from "@/lib/bn";
import { IconArrowUpRight, IconSearch } from "../icons";
import { BookSection, LibrarySection, NearSection, PasteIntro, RowList, pasteList, type Row } from "../search-parts";
// the mic at the end of the box: the voice sheet's answer opens "/search/?q=…" itself
import { useVoiceAvailable } from "../voice/open";
import { SEARCH_MIC_ROOM, SearchVoiceButton } from "../voice/voice-button";

type QuranRow = [number, number, number, string, string, string, string]; // id, surah, ayah, zakaria, taisirul, en, ar_plain
type HadithRow = [string, number, string, GradeClass]; // ref, chapter, text, grade: one file per book and script
type QHit = { id: number; surah: number; ayah: number; segs: Seg[]; score: number };
/** The excerpt is cut only for hits that make the list (`text`/`m` until then). */
type HHit = { c: string; ref: string; g: GradeClass; score: number; segs: Seg[] | null; text?: string; m?: TextMatch };

/** The near spellings' results ("কাছাকাছি মিল"), looked for when the exact search finds almost nothing. */
type Near = { words: string[]; library: LibHit[]; quran: QHit[]; hadith: HHit[] };
/** `to`: the next ayah too, when the text runs on into it. */
type PasteQ = CoverHit & { id: number; surah: number; ayah: number; to?: number };
type PasteH = CoverHit & { c: string; ref: string; g: GradeClass };
/** A pasted text's check: the records that hold the most of it. */
type Paste = { library: (CoverHit & { e: LibEntry })[]; quran: PasteQ[]; hadith: PasteH[] };

type Found = {
  library: LibHit[]; // the verified library's results, shown first
  quran: QHit[] | null; // null until the Quran is searched
  all: HHit[]; // the best KEEP hadith
  strong: HHit[]; // the best KEEP sahih or hasan hadith, kept apart so the filter loses none
  total: number;
  strongTotal: number;
  books: number; // hadith files to search
  done: number; // …searched so far
  finished: boolean;
  failed: boolean; // no hadith file could be read
  /** "looking": the exact search found almost nothing and the near spellings are being tried. */
  near: Near | "looking" | null;
  paste: Paste | null;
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

/** The verified library (search-library.ts): the reminder passages and the dua cards, from the bundled files. */
let library: Promise<LibEntry[]> | null = null;
function libraryList(): Promise<LibEntry[]> {
  if (!library) {
    const p = Promise.all([getJson<Library>("/data/library.json").catch(() => null), getJson<Duas>("/data/duas.json").catch(() => null)]).then(([l, d]) => {
      if (!l && !d && library === p) library = null; // try again next time
      return libraryEntries(l, d);
    });
    library = p;
  }
  return library;
}

/** The texts' own words (search-fuzzy.ts), for near spellings and pasted texts; let go with the search files. */
const vocabs: Partial<Record<Script, Promise<Vocab | null>>> = {};
function appVocab(script: Script): Promise<Vocab | null> {
  if (script === "ar") return Promise.resolve(null);
  return (vocabs[script] ??= getJson<VocabRows>(`/data/search/vocab-${script}.json`, false).then(
    // read a slice at a time: the screen stays responsive on a slow phone
    (rows) => (Array.isArray(rows) && rows.length ? Vocab.build(rows, () => tick().then(() => true)) : null),
    () => {
      delete vocabs[script];
      return null;
    },
  ));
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

const quranTexts = (r: QuranRow, script: Script) => (script === "bn" ? [r[3], r[4]] : script === "ar" ? [r[6]] : [r[5]]);

/** Every Quran row and hadith row of the script, `look` at each, with a pause every 25 ms for the screen. */
async function eachRow(
  script: Script,
  stopped: () => boolean,
  quran: (r: QuranRow) => void,
  hadith: (c: string, r: HadithRow) => void,
  progress: (books: number, done: number, read: number) => void,
): Promise<boolean> {
  const rows = await getJson<QuranRow[]>("/data/search/quran.json");
  if (stopped()) return false;
  let slice = performance.now();
  for (const r of rows) {
    if (performance.now() - slice > 25) {
      await tick();
      if (stopped()) return false;
      slice = performance.now();
    }
    quran(r);
  }
  const books = await hadithBooks(script);
  if (stopped()) return false;
  progress(books.length, 0, 0);
  let read = 0;
  for (let i = 0; i < books.length; i++) {
    const list = await hadithRows(script, books[i]);
    if (stopped()) return false;
    if (list) {
      read++;
      for (let j = 0; j < list.length; j++) {
        if (performance.now() - slice > 25) {
          await tick(); // keep the screen responsive inside a big book
          if (stopped()) return false;
          slice = performance.now();
        }
        hadith(books[i], list[j]);
      }
    }
    progress(books.length, i + 1, read);
    await tick();
    if (stopped()) return false;
  }
  return true;
}

/** The near spellings (search-fuzzy.ts nearQueries): the first reading that finds anything new. */
async function scanNear(q: string, script: Script, f: Found, stopped: () => boolean): Promise<Near | null> {
  const vocab = await appVocab(script);
  if (stopped()) return null;
  const seen = new Set([...(f.quran ?? []).map((a) => `q${a.id}`), ...f.all.map((h) => `${h.c}:${h.ref}`), ...f.library.map((h) => `${h.e.kind}:${h.e.id}`)]);
  const entries = await libraryList();
  for (const n of nearQueries(q, script, vocab).slice(0, 2)) {
    const lib = searchLibrary(entries, n.terms, script).filter((h) => !seen.has(`${h.e.kind}:${h.e.id}`));
    const quran: QHit[] = [];
    let hadith: HHit[] = [];
    const done = await eachRow(
      script,
      stopped,
      (r) => {
        if (seen.has(`q${r[0]}`)) return;
        for (const text of quranTexts(r, script)) {
          const m = matchText(text, n.terms, script);
          if (m) {
            quran.push({ id: r[0], surah: r[1], ayah: r[2], segs: snippet(text, m), score: m.score });
            break;
          }
        }
      },
      (c, [ref, , text, g]) => {
        if (seen.has(`${c}:${ref}`)) return;
        const m = matchText(text, n.terms, script);
        if (m) hadith.push({ c, ref, g, score: m.score + (WEIGHT[c] ?? 0) + (accepted(g) ? 1 : 0), segs: null, text, m });
      },
      () => {
        if (hadith.length > KEEP * 2) hadith = best(hadith);
      },
    );
    if (!done) return null;
    if (lib.length || quran.length || hadith.length) {
      return { words: n.words, library: lib, quran: quran.sort((a, b) => b.score - a.score), hadith: best(hadith).slice(0, 60) };
    }
  }
  return null;
}

/** A pasted text (search-fuzzy.ts isPaste): the records that hold the most of it, each with how much. */
async function scanPaste(q: string, stopped: () => boolean) {
  const script = detectScript(q);
  let f: Found = { library: [], quran: null, all: [], strong: [], total: 0, strongTotal: 0, books: 0, done: 0, finished: false, failed: false, near: null, paste: null };
  publish(q, f);
  try {
    const vocab = await appVocab(script);
    const entries = await libraryList();
    if (stopped()) return;
    const words = pasteWords(q, script, vocab);
    const span = pasteSpan(q);
    // a record is looked at closely only if it has some of the text's rarest words
    const anchors = pasteAnchors(words, vocab, 6).map((a) => a.forms.slice(0, 6));
    const need = anchorsNeeded(anchors.length);
    const has = (text: string) => {
      let n = 0;
      for (const forms of anchors) if (forms.some((f) => text.indexOf(f) >= 0) && ++n >= need) return true;
      return false;
    };
    const paste: Paste = { library: coverLibrary(entries, words, script, PASTE_SHOW, span), quran: [], hadith: [] };
    const lower = (t: string) => (script === "en" ? t.toLowerCase() : t);
    let failed = false;
    let prev: { r: QuranRow; texts: string[] } | null = null; // the ayah before, if it has some of the text
    const done =
      anchors.length === 0 ||
      (await eachRow(
        script,
        stopped,
        (r) => {
          let bestHit: (CoverHit & { to?: number }) | null = null;
          const texts = quranTexts(r, script);
          const near = texts.some((t) => has(lower(t)));
          if (near) {
            for (const text of texts) {
              const c = coverOf(text, words, script, PASTE_SHOW, span);
              if (c && (!bestHit || c.share > bestHit.share)) bestHit = c;
            }
          }
          if (bestHit) paste.quran.push({ ...bestHit, id: r[0], surah: r[1], ayah: r[2] });
          // a text that runs on from the ayah before into this one: the two together
          if (near && prev && prev.r[1] === r[1]) {
            const before = prev;
            let pair: CoverHit | null = null;
            before.texts.forEach((t, i) => {
              const c = coverOf(`${t} ${texts[i]}`, words, script, PASTE_SHOW, span * 2);
              if (c && (!pair || c.share > pair.share)) pair = c;
            });
            const alone = paste.quran.filter((a) => a.id === before.r[0] || a.id === r[0]).reduce((m, a) => Math.max(m, a.share), 0);
            if (pair && (pair as CoverHit).share > alone + 0.05) {
              paste.quran = paste.quran.filter((a) => a.id !== before.r[0] && a.id !== r[0]);
              paste.quran.push({ ...(pair as CoverHit), id: before.r[0], surah: before.r[1], ayah: before.r[2], to: r[2] });
            }
          }
          prev = near ? { r, texts } : null;
        },
        (c, [ref, , text, g]) => {
          if (!has(lower(text))) return;
          const hit = coverOf(text, words, script, PASTE_SHOW, span);
          if (hit) paste.hadith.push({ ...hit, c, ref, g });
        },
        (books, doneBooks, read) => {
          failed = books > 0 && doneBooks === books && read === 0;
          publish(q, (f = { ...f, quran: f.quran ?? [], books, done: doneBooks }));
        },
      ));
    if (!done) return;
    const order = (a: CoverHit, b: CoverHit) => b.share - a.share || b.inOrder - a.inOrder;
    paste.quran = paste.quran.sort(order).slice(0, 8);
    paste.hadith = paste.hadith.sort(order).slice(0, 8);
    publish(q, { ...f, quran: [], paste, finished: true, failed });
  } catch {
    if (!stopped()) publish(q, { ...f, quran: f.quran ?? [], paste: f.paste ?? { library: [], quran: [], hadith: [] }, finished: true, failed: true });
  }
}

async function scan(q: string, stopped: () => boolean) {
  if (isPaste(q, detectScript(q))) return scanPaste(q, stopped);
  const script = detectScript(q);
  const terms = queryTerms(q, script);
  let f: Found = { library: [], quran: null, all: [], strong: [], total: 0, strongTotal: 0, books: 0, done: 0, finished: false, failed: false, near: null, paste: null };
  publish(q, f);
  try {
    // the verified library first: few entries, found at once
    const entries = await libraryList();
    if (stopped()) return;
    publish(q, (f = { ...f, library: searchLibrary(entries, terms, script) }));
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
      for (const text of quranTexts(r, script)) {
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
    const failed = books.length > 0 && read === 0;
    // almost nothing in this spelling: the near spellings too ("কাছাকাছি মিল"), after what was found
    if (!failed && script !== "ar" && f.library.length + quran.length + total < FEW) {
      publish(q, (f = { ...f, near: "looking" }));
      const near = await scanNear(q, script, f, stopped);
      if (stopped()) return;
      f = { ...f, near };
    }
    publish(q, { ...f, finished: true, failed });
  } catch {
    if (!stopped()) publish(q, { ...f, quran: f.quran ?? [], near: f.near === "looking" ? null : f.near, finished: true, failed: true });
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
  const asked = (params.get("q") ?? "").trim();
  // a pasted text is checked up to PASTE_MAX letters, as on the web
  const q = asked.slice(0, PASTE_MAX);
  const sahihOnly = params.get("s") === "1";
  const [input, setInput] = useState(q);
  // room in the box for the mic, once the phone is known to hear speech (the button itself waits for the same)
  const mic = useVoiceAvailable();

  useEffect(() => setInput(q), [q]);

  useEffect(() => {
    clearTimeout(release);
    return () => {
      const free = () => {
        if (running) release = setTimeout(free, 30_000);
        else {
          files.rows.clear();
          files.script = null;
          delete vocabs.bn;
          delete vocabs.en;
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
    <div className="rise mx-auto max-w-3xl gutter pt-8 sm:px-6">
      <h1 className="display text-[2rem] text-ink">খুঁজুন</h1>
      <form
        className="relative mt-6"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          search(input);
        }}
      >
        <IconSearch size={20} className="pointer-events-none absolute top-1/2 left-[14px] -translate-y-1/2 text-ink-3" />
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className={`field !min-h-14 !rounded-2xl !pl-[44px] !text-[1.05rem] ${mic ? SEARCH_MIC_ROOM : ""}`}
          placeholder="যেমন: নামাজ ছেড়ে দেওয়া"
          aria-label="খোঁজার শব্দ"
          enterKeyHint="search"
          maxLength={PASTE_MAX}
        />
        <SearchVoiceButton />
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
          <p className="mt-8 text-[0.95rem] leading-7 text-ink-3">
            সরাসরি যেতে লিখুন: <span className="font-medium text-ink-2">২:২৫৫</span> (সূরা:আয়াত), <span className="font-medium text-ink-2">বুখারী ৫২৭</span>,{" "}
            <span className="font-medium text-ink-2">মুসলিম ৮২ক</span>; বাংলা বইয়ের নম্বরে: <span className="font-medium text-ink-2">বুখারী আধুনিক ৬৯৫</span>,{" "}
            <span className="font-medium text-ink-2">মুসলিম ইফা ১২২৫</span>
          </p>
          <p className="mt-3 text-[0.95rem] leading-7 text-ink-3">কোথাও পাওয়া কোনো হাদিস বা আয়াতের লেখা মিলিয়ে দেখতে পুরো লেখাটি এখানে বসিয়ে খুঁজুন।</p>
        </section>
      )}

      {q && <Results key={q} q={q} long={asked.length >= PASTE_MAX} sahihOnly={sahihOnly} onSearch={search} />}
    </div>
  );
}

/** "বুখারী আধুনিক ৬৯৫": the book's index files (scripts/data/mobile.ts books/{c}.json), read on demand. */
async function bookHits(collections: readonly BookCollection[], q: NonNullable<ReturnType<typeof parseBookQuery>>): Promise<BookHit[]> {
  const index: Partial<Record<BookCollection, BookIndex>> = {};
  await Promise.all(
    collections.map((c) =>
      getJson<BookIndex>(`/data/books/${c}.json`, false).then(
        (b) => {
          index[c] = b;
        },
        () => {},
      ),
    ),
  );
  return lookupBookIndex(index, q);
}

const hadithTitle = (c: string, ref: string) => `${COLLECTION_BY_SLUG[c]?.bn ?? c} ${bnHadithNumber(ref)}`;
const ayahTitle = (surah: number, ayah: number) => `সূরা ${SURAH_NAMES_BN[surah - 1]} ${bn(surah)}:${bn(ayah)}`;

function Results({ q, long, sahihOnly, onSearch }: { q: string; long: boolean; sahihOnly: boolean; onSearch: (text: string) => void }) {
  const script = useMemo(() => detectScript(q), [q]);
  const words = useMemo(() => [...new Set(splitQuery(q, script).map((w) => w.raw))], [q, script]);
  const hasTerms = useMemo(() => queryTerms(q, script).length > 0, [q, script]);
  // "বুখারী আধুনিক ৬৯৫" is the printed book's number, never the app's own ৬৯৫
  const book = useMemo(() => parseBookQuery(q), [q]);
  const jump = useMemo(() => (book ? null : parseJump(q)), [q, book]);
  const paste = useMemo(() => isPaste(q, script), [q, script]);
  /** The book's records: undefined while its file is read. */
  const [books, setBooks] = useState<BookHit[] | undefined>(undefined);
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
    if (!book) return;
    let live = true;
    void bookHits(book.collection ? [book.collection] : BOOK_COLLECTIONS, book).then((h) => {
      if (live) setBooks(h);
    });
    return () => {
      live = false;
    };
  }, [book]);

  // a book's number that is found is shown alone; one that isn't, with the search in the texts
  const bookFound = !!book && (books === undefined || books.length > 0);
  useEffect(() => {
    if (hasTerms && !bookFound) ensure(q);
  }, [q, hasTerms, bookFound]);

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

  const bookPart = book && books !== undefined && (
    <BookSection
      label={bookQueryLabel(book, book.collection ? COLLECTION_BY_SLUG[book.collection]?.bn : undefined)}
      rows={books.map((h) => ({ key: `${h.collection}:${h.ref}`, href: hadithHref(h.collection, h.ref), title: `${hadithTitle(h.collection, h.ref)}${h.part ? ` (${h.part})` : ""}` }))}
      fewNumbers={book.edition === "if" && book.collection !== "muslim"}
    />
  );
  if (bookFound) return bookPart || <p className="mt-6 text-ink-3">…</p>;

  if (!hasTerms) {
    return jump ? <JumpCard jump={jump} /> : <p className="mt-6 text-ink-3">খোঁজার মতো কোনো শব্দ পাওয়া যায়নি। একটি শব্দ লিখে আবার খুঁজুন।</p>;
  }

  const finished = !!res?.finished;
  const progress = !finished && (
    <p className="mt-6 text-[0.95rem] text-ink-3" role="status">
      {res?.books ? `খোঁজা হচ্ছে ${bn(res.done)}/${bn(res.books)}` : "খোঁজা হচ্ছে…"}
    </p>
  );

  if (paste) {
    const p = res?.paste;
    const rowsOf = (list: (CoverHit & { key: string; href: string; title: string; grade?: GradeClass | null; place?: string })[]): Row[] =>
      list.map((h) => ({ key: h.key, href: h.href, title: h.title, grade: h.grade, place: h.place, segs: h.segs, share: h.share, missing: h.missing }));
    const lib = p ? rowsOf(p.library.map((h) => ({ ...h, key: `${h.e.kind}:${h.e.id}`, href: libraryHref(h.e), title: h.e.citation, grade: h.e.grade, place: h.e.place }))) : [];
    const qr = p
      ? rowsOf(p.quran.map((h) => ({ ...h, key: `q${h.id}`, href: quranHref(h.surah, h.ayah), title: `${ayahTitle(h.surah, h.ayah)}${h.to ? `–${bn(h.to)}` : ""}` })))
      : [];
    const hr = p ? rowsOf(p.hadith.map((h) => ({ ...h, key: `${h.c}:${h.ref}`, href: hadithHref(h.c, h.ref), title: hadithTitle(h.c, h.ref), grade: h.g }))) : [];
    // one list, the most of the text first (search-parts.tsx pasteList)
    const rows = pasteList(lib, qr, hr);
    return (
      <>
        {progress}
        {finished && res?.failed && <p className="mt-6 text-ink-3">হাদিস খোঁজা গেল না।</p>}
        {p && (
          <>
            <PasteIntro strong={rows.some((r) => pasteStrong(r.share ?? 0))} any={rows.length > 0} long={long} />
            {rows.length > 0 && (
              <div className="mt-4">
                <RowList rows={rows} script={script} show={8} more="আরও মিল" />
              </div>
            )}
          </>
        )}
      </>
    );
  }

  const quran = res?.quran ?? null;
  const list = res ? (sahihOnly ? res.strong : res.all) : [];
  const total = res ? (sahihOnly ? res.strongTotal : res.total) : 0;
  const near = res?.near && res.near !== "looking" ? res.near : null;
  const nothing = finished && !res?.failed && quran?.length === 0 && res?.total === 0 && !res?.library.length;
  // "মুসলিম ৮২ক" finds no text, only its jump: show that alone
  if (jump && nothing && !near) return <JumpCard jump={jump} />;

  const nearRows: Row[] = near
    ? [
        ...near.library.map((h) => ({ key: `${h.e.kind}:${h.e.id}`, href: libraryHref(h.e), title: h.e.citation, grade: h.e.grade, place: h.e.place, segs: h.segs })),
        ...near.quran.slice(0, 6).map((a) => ({ key: `q${a.id}`, href: quranHref(a.surah, a.ayah), title: ayahTitle(a.surah, a.ayah), segs: script === "ar" ? [] : a.segs })),
        ...near.hadith
          .filter((h) => !sahihOnly || accepted(h.g))
          .slice(0, 10)
          .map((h) => ({ key: `${h.c}:${h.ref}`, href: hadithHref(h.c, h.ref), title: hadithTitle(h.c, h.ref), grade: h.g, segs: script === "ar" ? [] : (h.segs ?? []) })),
      ]
    : [];

  // nothing in this spelling: the near spellings in the empty lists' place, once looked for
  const nearFirst = !!nothing && (res?.near === "looking" || nearRows.length > 0);
  const nearPart =
    res?.near === "looking" ? (
      <p className={`${nearFirst ? "mt-6" : "mt-8 border-t border-rule pt-6"} text-[0.95rem] text-ink-3`} role="status">
        কাছাকাছি বানানে খোঁজা হচ্ছে…
      </p>
    ) : (
      near &&
      nearRows.length > 0 && (
        <NearSection
          typed={q}
          words={near.words.join(" ")}
          searchHref={`/search/?q=${encodeURIComponent(near.words.join(" "))}${sahihOnly ? "&s=1" : ""}`}
          exactNone={!!nothing}
          first={nearFirst}
        >
          <RowList rows={nearRows} script={script} />
        </NearSection>
      )
    );

  return (
    <>
      {bookPart}
      {jump && <JumpCard jump={jump} />}
      {res && (
        <LibrarySection
          script={script}
          rows={res.library.map((h) => ({ key: `${h.e.kind}:${h.e.id}`, href: libraryHref(h.e), title: h.e.citation, grade: h.e.grade, place: h.e.place, segs: h.segs }))}
        />
      )}
      <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-rule pb-4">
        <span className="text-[0.95rem] text-ink-3">
          কুরআন · {bn(quran?.length ?? 0)} &nbsp; হাদিস · {bn(total)}
          {!finished && (res?.books ? ` (খোঁজা হচ্ছে ${bn(res.done)}/${bn(res.books)})` : " (খোঁজা হচ্ছে…)")}
        </span>
        <button type="button" className="chip ml-auto" aria-pressed={sahihOnly} onClick={toggleSahih}>
          শুধু সহীহ ও হাসান
        </button>
      </div>

      {nearFirst && nearPart}

      {nothing && !near && res?.near !== "looking" && words.length > 1 && (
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

      {!nearFirst && (
        <>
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
                      <span className="text-[0.95rem] font-semibold text-green-2">{ayahTitle(a.surah, a.ayah)}</span>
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
                      <span className="text-[0.95rem] font-semibold text-green-2">{hadithTitle(h.c, h.ref)}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[0.95rem] font-semibold ${accepted(h.g) ? "bg-green-wash text-green" : h.g === "daif" ? "bg-madder-wash text-madder" : "bg-paper-sunk text-ink-3"}`}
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
              <p className="mt-2 text-[0.95rem] leading-7 text-ink-3">
                মোট {bn(total)}টির মধ্যে প্রথম {bn(list.length)}টি দেখানো হলো। আরও নির্দিষ্ট শব্দ লিখে খুঁজুন।
              </p>
            )}
          </section>
        </>
      )}

      {!nearFirst && nearPart}
    </>
  );
}
