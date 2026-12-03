"use client";

/**
 * The dua pages, the same in both builds: দোয়া ও যিকির (/dua), সকাল-সন্ধ্যার আমল (/adhkar) and কুরআনের দোয়া
 * (/dua/quran). The web page hands them their part of src/content/generated/duas.json; the app's reads its
 * bundled copy (mobile/duas.tsx). Every religious text on a card is the corpus's own, cut only where
 * scripts/data/duas.ts checked the cut; the app writes only labels.
 *
 * A hadith card: what the dua is for (or the times its hadith names), its Arabic, its meaning, how many times
 * when the hadith itself says so, its source and grade, "ফোনের কণ্ঠে শুনুন" for the meaning (never the Arabic),
 * "গুনুন" and share. A Quranic card: whole ayahs in the reader's chosen translation and their human recitation
 * in the reciter chosen in the reader — once, or the whole card three times over ("৩ বার শুনুন") — through the phone's own
 * player in the app (it goes on with the screen off), the page's on the web; on the adhkar page, the hadith that
 * places it, with its times and count.
 *
 * "গুনুন" opens the counter: the whole screen one button that counts, a short buzz at each 33 and a longer one
 * at the card's own count (a dhikr its hadith counts in steps, 34 + 33 + 33: at the end of each, the last
 * longer), the screen kept on while it is open, and nothing kept once it closes. "?count=1" opens a plain one
 * (voice control's "গোনার পর্দা খোলো").
 */
import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { DuaHadith, DuaPassage, DuaQuran, DuaSection, DuaSource } from "@/content/duas-types";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { bn } from "@/lib/bn";
import { refHref } from "@/lib/citation";
import { nativeNext, nativeStart, recitingLine, webFirst, webNext, type NativeRun, type Rounds } from "@/lib/dua-listen";
import { counterBuzz, counterGoal, countLabel, stepLine } from "@/lib/duas";
import { useKeepAwake } from "@/lib/keep-awake";
import type { NativePlan, Selection } from "@/lib/listen-plan";
import { RECITERS, reciterOf, recitationUrls, type ReciterId } from "@/lib/recitation";
import { TRANSLATIONS, type Translation } from "@/lib/settings";
import { stopSpeaking, useSpeaking } from "@/lib/speak";
import { useAppState } from "@/lib/store";
import { IS_APP } from "@/lib/target";
import { playFirst, type Run } from "@/lib/web-player";
import { ShareMenu } from "./share-menu";
import { ADHKAR_HREF, DUA_HREF, DuaRow, QURAN_DUAS_HREF } from "./dua-links";
import { IconClose, IconPlay } from "./icons";
import { ListenButton, PassageListen } from "./listen";
import { GradeBadge, GradeDetails, SourceLink } from "./passage";

/* ───────────────────────────── the pages ───────────────────────────── */

/** দোয়া ও যিকির: the duas grouped by occasion, and the ways to the other two pages. */
export function DuaIndex({ sections }: { sections: DuaSection<DuaHadith>[] }) {
  return (
    <Page title="দোয়া ও যিকির" sections={sections}>
      <nav aria-label="আরও" className="mt-6 space-y-2">
        <DuaRow href={ADHKAR_HREF} label="সকাল-সন্ধ্যার আমল" />
        <DuaRow href={QURAN_DUAS_HREF} label="কুরআনের দোয়া" />
      </nav>
      {sections.map((s) => (
        <Section key={s.id} id={s.id} title={s.title}>
          {s.items.map((it) => (
            <HadithCard key={it.id} item={it} counterTitle={it.label ?? s.title} />
          ))}
        </Section>
      ))}
    </Page>
  );
}

/** সকাল-সন্ধ্যার আমল: its sections in their order, each card placed by its hadith. */
export function AdhkarIndex({ sections }: { sections: DuaSection<DuaHadith | DuaQuran>[] }) {
  return (
    <Page title="সকাল-সন্ধ্যার আমল" sections={sections}>
      {sections.map((s) => (
        <Section key={s.id} id={s.id} title={s.title}>
          {s.items.map((it) =>
            it.kind === "quran" ? (
              <QuranCard key={it.id} item={it} counterTitle={s.title} />
            ) : (
              <HadithCard key={it.id} item={it} counterTitle={s.title} />
            ),
          )}
        </Section>
      ))}
      <nav aria-label="আরও" className="mt-12 space-y-2">
        <DuaRow href={DUA_HREF} label="দোয়া ও যিকির" />
        <DuaRow href={QURAN_DUAS_HREF} label="কুরআনের দোয়া" />
      </nav>
    </Page>
  );
}

/** কুরআনের দোয়া: ayahs that are themselves supplications, in the Quran's order. */
export function QuranDuaIndex({ items }: { items: DuaQuran[] }) {
  return (
    <Page title="কুরআনের দোয়া">
      <div className="mt-8 space-y-5">
        {items.map((it) => (
          <QuranCard key={it.id} item={it} />
        ))}
      </div>
      <nav aria-label="আরও" className="mt-12 space-y-2">
        <DuaRow href={DUA_HREF} label="দোয়া ও যিকির" />
        <DuaRow href={ADHKAR_HREF} label="সকাল-সন্ধ্যার আমল" />
      </nav>
    </Page>
  );
}

function Page({ title, sections, children }: { title: string; sections?: { id: string; title: string }[]; children: React.ReactNode }) {
  return (
    <Recitation>
      <CounterHost>
        <article className="rise mx-auto max-w-2xl gutter pt-8 pb-10 sm:px-6">
          <h1 className="display text-[1.9rem] leading-snug text-ink">{title}</h1>
          {sections && sections.length > 1 && (
            <nav aria-label="এই পাতায়" className="mt-5 flex flex-wrap gap-2">
              {sections.map((s) => (
                <a key={s.id} href={`#${s.id}`} className="chip">
                  {s.title}
                </a>
              ))}
            </nav>
          )}
          {children}
        </article>
      </CounterHost>
    </Recitation>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-12">
      <h2 id={`${id}-title`} className="display text-[1.4rem] text-ink">
        {title}
      </h2>
      <div className="mt-4 space-y-5">{children}</div>
    </section>
  );
}

/* ───────────────────────────── the cards ───────────────────────────── */

const CONTROL = "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border px-4 text-[0.95rem] font-medium transition";
const IDLE = `${CONTROL} border-rule-strong text-ink-2 hover:bg-paper-sunk hover:text-ink`;
const ACTIVE = `${CONTROL} border-green bg-green-wash text-green`;

const collectionOf = (ref: string) => ref.split(":")[0];
/** Bukhari and Muslim: the badge says it all; other books list their graders' words under the source. */
const listsGrades = (ref: string) => !COLLECTION_BY_SLUG[collectionOf(ref)]?.sahihByDefault;

function useChosenTranslation(): Translation {
  const t = useAppState()?.settings.translation;
  // a value saved by an older version that isn't a translation reads as the default
  return t === "taisirul" || t === "muhiuddin" ? t : "zakaria";
}

/** A dua from a hadith. `counterTitle`: what the counter is headed with. */
function HadithCard({ item, counterTitle }: { item: DuaHadith; counterTitle: string }) {
  // the record's pieces, one under another (never joined into one sentence)
  const ar = item.ar.join("\n");
  const meaning = item.bn.join("\n");
  const collection = collectionOf(item.ref);
  return (
    <article id={item.id} aria-labelledby={`${item.id}-label`} className="leaf gutter-5 py-5">
      <p id={`${item.id}-label`} className="eyebrow">
        {item.label}
        {item.count ? ` · ${countLabel(item.count)}` : ""}
      </p>
      {item.note && <p className="bn-text mt-2 text-ink-2">“… {item.note} …”</p>}
      {item.ar.map((a, i) => (
        <p key={i} className="ar-hadith mt-3" lang="ar">
          {a}
        </p>
      ))}
      {item.bn.map((b, i) => (
        <p key={i} className="bn-quote mt-3">
          “{b}”
        </p>
      ))}
      <footer className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule pt-3">
        <span className="display cite text-[1.02rem] text-ink-2">— {item.citation}</span>
        <GradeBadge cls={item.grade.class} grades={item.grade.by} collection={collection} />
        <SourceLink href={refHref(item.ref)} label="মূল উৎসে" />
      </footer>
      {listsGrades(item.ref) && (
        <div className="mt-2">
          <GradeDetails grades={item.grade.by} collection={collection} />
        </div>
      )}
      <div className="mt-4 space-y-2">
        <ListenButton text={meaning} citation={item.citation} />
        <div className="flex flex-wrap items-center gap-2">
          <CountButton {...hadithCounter(item, counterTitle)} />
          {/* the occasion too: two duas can come from one hadith (Bukhari 6312: on sleeping, on waking) */}
          <ShareMenu passage={{ ar, text: meaning, citation: item.citation, grade: item.grade.class, grades: item.grade.by }} label={`${item.label} (${item.citation}) শেয়ার`} />
        </div>
      </div>
    </article>
  );
}

/**
 * A hadith card's counter: the words to say; where the hadith counts its dhikrs (34, 33, 33) or counts to a
 * total, its own counting words (the instruction, the note) — so the counter never shows a number as the
 * words' own (Muslim 597: 33 each, then these words for the hundredth).
 */
function hadithCounter(item: DuaHadith, title: string): CounterOf {
  const lines: CounterOf["lines"] = item.instruction
    ? item.bn.map((text) => ({ text, ar: false }))
    : [...((item.target || item.steps) && item.note ? [{ text: `… ${item.note} …`, ar: false }] : []), ...item.ar.map((text) => ({ text, ar: true }))];
  const sub = item.steps ? item.steps.map((n) => bn(n)).join(" + ") : item.count ? countLabel(item.count) : item.target ? `${bn(item.target)} পর্যন্ত` : null;
  return { title, lines, sub, goal: counterGoal(item.count ?? item.target, item.steps), steps: item.steps };
}

/** Whole ayahs, in the reader's chosen translation. `counterTitle`: a counter too (the adhkar page's), headed so. */
function QuranCard({ item, counterTitle }: { item: DuaQuran; counterTitle?: string }) {
  const t = useChosenTranslation();
  const citation = item.passages.map((p) => p.citation).join(", ");
  const title = item.title ?? citation;
  const texts = useMemo<Record<Translation, string>>(
    () => ({ zakaria: meaningOf(item.passages, "zakaria"), taisirul: meaningOf(item.passages, "taisirul"), muhiuddin: meaningOf(item.passages, "muhiuddin") }),
    [item],
  );
  const arabic = item.passages.flatMap((p) => p.ayahs.map((a) => a.ar)).join(" ");
  const selections = useMemo<Selection[]>(() => item.passages.map((p) => ({ surah: p.surah, from: p.from, to: p.to })), [item]);
  const many = item.passages.length > 1;
  return (
    <article id={item.id} aria-labelledby={`${item.id}-title`} className="leaf gutter-5 py-5">
      <h3 id={`${item.id}-title`} className="display text-[1.15rem] leading-snug text-ink">
        {title}
      </h3>
      <div className="mt-4 space-y-6">
        {item.passages.map((p) => (
          <div key={p.ref} className="space-y-6">
            {many && <p className="eyebrow">{p.citation}</p>}
            {p.ayahs.map((a) => (
              <div key={a.n} className="space-y-2">
                <p className="ar-quran" lang="ar">
                  {a.ar} <span className="font-sans text-[0.95rem] text-gold">﴿{a.n.toLocaleString("ar-EG")}﴾</span>
                </p>
                <p className="bn-quote">
                  <span className="mr-1 align-top text-[0.95rem] text-ink-3">
                    {bn(p.surah)}:{bn(a.n)}
                  </span>
                  {a[t]}
                </p>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="mt-3 text-[0.95rem] text-ink-3">অনুবাদ: {TRANSLATIONS[t].label}</p>
      {item.sources.length > 0 && (
        <ul className="mt-4 space-y-4 border-t border-rule pt-3">
          {item.sources.map((s) => (
            <SourceLine key={s.ref} source={s} />
          ))}
        </ul>
      )}
      <footer className={`mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 ${item.sources.length ? "" : "border-t border-rule pt-3"}`}>
        {item.passages.map((p) => (
          <SourceLink key={p.ref} href={refHref(p.ref)} label={many || item.title ? p.citation : "কুরআনে পড়ুন"} />
        ))}
      </footer>
      <div className="mt-4 space-y-2">
        <ReciteButtons id={item.id} selections={selections} />
        <PassageListen texts={texts} citation={citation} />
        <div className="flex flex-wrap items-center gap-2">
          {counterTitle && <CountButton title={counterTitle} lines={[]} sub={item.count ? countLabel(item.count) : null} goal={item.count} steps={null} />}
          <ShareMenu passage={{ ar: arabic, text: texts[t], citation, quran: true, translation: TRANSLATIONS[t].label }} label={`${citation} শেয়ার`} />
        </div>
      </div>
    </article>
  );
}

const meaningOf = (passages: DuaPassage[], t: Translation) => passages.flatMap((p) => p.ayahs.map((a) => a[t])).join(" ");

/** The hadith that places a Quranic card: its times and count, its words on how (when given), its source and grade. */
function SourceLine({ source: s }: { source: DuaSource }) {
  const collection = collectionOf(s.ref);
  return (
    <li className="space-y-1">
      <p className="text-[0.95rem] font-semibold text-ink">{s.label}</p>
      {s.note && <p className="bn-text text-ink-2">“… {s.note} …”</p>}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="display cite text-[1.02rem] text-ink-2">— {s.citation}</span>
        <GradeBadge cls={s.grade.class} grades={s.grade.by} collection={collection} />
        <SourceLink href={refHref(s.ref)} label="মূল উৎসে" />
      </p>
      {listsGrades(s.ref) && <GradeDetails grades={s.grade.by} collection={collection} />}
    </li>
  );
}

/* ───────────────────────────── the counter ───────────────────────────── */

/**
 * What a counter is opened with: its heading, the lines to count by (verbatim, Arabic or Bengali), the count
 * under the heading ("৩ বার", "১০০ পর্যন্ত", "৩৪ + ৩৩ + ৩৩"), where the count is complete, and the hadith's steps.
 */
type CounterOf = { title: string; lines: { text: string; ar: boolean }[]; sub: string | null; goal: number | null; steps: number[] | null };
const CounterCtx = createContext<(c: CounterOf) => void>(() => {});

function CountButton(c: CounterOf) {
  const open = useContext(CounterCtx);
  return (
    <button type="button" aria-haspopup="dialog" className={IDLE} onClick={() => open(c)}>
      গুনুন
    </button>
  );
}

/** The plain counter: a heading, no words to count by, no count to reach. */
const PLAIN_COUNTER: CounterOf = { title: "গণনা", lines: [], sub: null, goal: null, steps: null };

/**
 * "?count=1" on a dua page ("/dua/?count=1#salah", voice's "গোনার পর্দা খোলো": voice only opens it, the counting
 * stays a tap): the plain counter, opened over the page. The address then loses its `count`, so going back to the
 * page or reloading it doesn't open the counter again, and the next "গোনার পর্দা খোলো" on this page does.
 */
function CountLink({ open }: { open: (c: CounterOf) => void }) {
  const params = useSearchParams();
  const asked = params?.get("count") === "1";
  useEffect(() => {
    if (!asked) return;
    open(PLAIN_COUNTER);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("count");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch {
      /* history unavailable: the counter is open all the same */
    }
  }, [asked, open]);
  return null;
}

/** One buzz: the phone's own in the app (PhoneCarePlugin.vibrate), the browser's where it has one. */
function buzz(ms: number) {
  if (IS_APP) {
    void import("@/lib/phone-care").then((m) => m.vibrate(ms)).catch(() => {});
    return;
  }
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not allowed here */
  }
}

/**
 * The full-screen counter: the words to say, whole (they scroll with the screen however large the text, and
 * "নিচে আরও আছে" says when more of them is below), and under them one big button that counts, kept at the
 * bottom of the screen (TalkBack hears the count in its label, and each new count; a dhikr counted in steps,
 * where its step is and when one ends); "আবার শুরু", and "বন্ধ" (Android's back and Esc close it too). Nothing
 * of it is kept.
 */
function CounterHost({ children }: { children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [of, setOf] = useState<CounterOf | null>(null);
  const [n, setN] = useState(0);
  const [more, setMore] = useState(false);
  const count = useRef(0);
  // the screen stays on while counting
  useKeepAwake(of !== null);

  const open = useCallback((c: CounterOf) => {
    count.current = 0;
    setN(0);
    setOf(c);
  }, []);
  useEffect(() => {
    const d = dialog.current;
    if (!of || !d) return;
    if (!d.open) d.showModal();
    d.scrollTop = 0;
    // whether some of the words are still below, under the button
    const look = () => setMore(d.scrollHeight - d.scrollTop - d.clientHeight > 4);
    look();
    d.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(look);
    if (ro && d.firstElementChild) ro.observe(d.firstElementChild);
    return () => {
      d.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
      ro?.disconnect();
    };
  }, [of]);

  const tap = () => {
    const next = ++count.current;
    setN(next);
    const ms = of?.steps ? counterBuzz(next, null, of.steps) : counterBuzz(next, of?.goal);
    if (ms) buzz(ms);
  };
  const goal = of?.goal ?? null;
  const reached = goal !== null && n >= goal;
  const step = stepLine(n, of?.steps);

  return (
    <CounterCtx.Provider value={open}>
      {children}
      {/* reading the address's query needs its own boundary (Next.js useSearchParams) */}
      <Suspense fallback={null}>
        <CountLink open={open} />
      </Suspense>
      <dialog
        ref={dialog}
        aria-labelledby="counter-title"
        onClose={() => setOf(null)}
        className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-y-auto overscroll-contain border-0 bg-paper p-0 text-ink backdrop:bg-paper"
      >
        {of && (
          <div className="mx-auto flex min-h-full max-w-2xl flex-col gutter pt-[calc(env(safe-area-inset-top)+0.5rem)] sm:px-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 pt-2.5">
                <h2 id="counter-title" className="text-[1.05rem] leading-snug font-semibold">
                  {of.title}
                </h2>
                {of.sub && <p className="text-[0.95rem] text-ink-2">{of.sub}</p>}
              </div>
              <button
                type="button"
                onClick={() => dialog.current?.close()}
                className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full px-3 text-[0.95rem] font-medium text-ink-2 transition hover:bg-paper-sunk hover:text-ink"
              >
                <IconClose size={18} /> বন্ধ
              </button>
            </div>
            {of.lines.length > 0 && (
              <div className="mt-2 space-y-1">
                {of.lines.map((l, i) =>
                  l.ar ? (
                    <p key={i} className="ar-hadith" lang="ar">
                      {l.text}
                    </p>
                  ) : (
                    <p key={i} className="bn-text text-ink-2">
                      {l.text}
                    </p>
                  ),
                )}
              </div>
            )}
            {/* at the bottom of the screen while the words above it scroll; below them once they end */}
            <div className="sticky bottom-0 flex flex-1 flex-col bg-paper pt-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
              {more && (
                <p aria-hidden className="border-t border-rule pt-2 pb-2 text-center text-[0.95rem] text-ink-2">
                  নিচে আরও আছে
                </p>
              )}
              <button
                type="button"
                onClick={tap}
                aria-label={`গণনা ${bn(n)}${step ? `, ${step.text}` : of.sub ? `, ${of.sub}` : ""}। গুনতে চাপুন`}
                className="flex min-h-[30vh] flex-1 touch-manipulation flex-col items-center justify-center rounded-2xl border border-rule bg-leaf px-3 py-3 transition-colors active:bg-paper-sunk"
              >
                <span aria-hidden className={`display text-[min(30vw,9rem)] leading-none tabular-nums ${reached ? "text-green" : "text-ink"}`}>
                  {bn(n)}
                </span>
                <span aria-hidden className={`mt-3 text-center text-[0.95rem] ${step ? "font-semibold text-ink-2" : "text-ink-3"}`}>
                  {step ? step.text : "চাপুন"}
                </span>
              </button>
              <p role="status" className="sr-only">
                {n > 0 ? (step?.ended ? `${bn(n)}, ${step.text}` : bn(n)) : ""}
              </p>
              <button
                type="button"
                onClick={() => {
                  count.current = 0;
                  setN(0);
                }}
                className="btn btn-quiet mt-3 w-full shrink-0"
              >
                আবার শুরু
              </button>
            </div>
          </div>
        )}
      </dialog>
    </CounterCtx.Provider>
  );
}

/* ───────────────────────────── the recitation ───────────────────────────── */

/** How long a server may take to start playing before the next one is tried (as the reader). */
const STALL_MS = 12_000;
const OFFLINE = "তিলাওয়াত শুনতে ইন্টারনেট লাগবে। সংযোগ চালু করে আবার চাপুন।";
const FAILED = "তিলাওয়াত চালানো যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।";

type Playing = { id: string; rounds: Rounds; round: number; started: boolean };
type Rec = {
  now: Playing | null;
  failed: { id: string; text: string } | null;
  reciter: ReciterId;
  play(id: string, selections: Selection[], rounds: Rounds): void;
  stop(): void;
};
const RecCtx = createContext<Rec | null>(null);

/** A new token for each leg handed to the phone's player: its news carries the token back. */
let lastToken = Date.now() % 1_000_000_000;
const nextToken = () => ++lastToken;

/**
 * One recitation at a time on the page: the card's ayahs once, or the whole card three times over
 * (lib/dua-listen.ts), in the reader's reciter. The app hands them to the phone's player (RecitationService) a
 * leg at a time, the web plays them itself (web-player.ts). A "ফোনের কণ্ঠে শুনুন" stops it, and leaving the page.
 */
function Recitation({ children }: { children: React.ReactNode }) {
  const app = useAppState();
  const reciter = reciterOf(app?.reciter);
  const t = app?.settings.translation;
  const translation: Translation = t === "taisirul" || t === "muhiuddin" ? t : "zakaria";
  const [now, setNow] = useState<Playing | null>(null);
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null);
  /** The web: the recording being fetched or played; bumped by every start and stop. */
  const audio = useRef<HTMLAudioElement | null>(null);
  const run = useRef<Run | null>(null);
  const attempt = useRef(0);
  /** The app: what this page handed the phone's player, and what is still to come after it. */
  const native = useRef<NativeRun | null>(null);
  const latest = useRef({ reciter, translation });
  useEffect(() => {
    latest.current = { reciter, translation };
  }, [reciter, translation]);

  const fail = useCallback((id: string, offline: boolean) => {
    setNow(null);
    setFailed({ id, text: offline ? OFFLINE : FAILED });
  }, []);

  /** Ends what this page plays; the phone's player is told only when it plays this page's. */
  const halt = useCallback((tellPhone: boolean) => {
    attempt.current++;
    run.current?.cancel();
    run.current = null;
    audio.current?.pause();
    if (IS_APP && native.current && tellPhone) void import("@/lib/recitation-native").then((m) => m.controlListening("stop")).catch(() => {});
    native.current = null;
  }, []);

  const stop = useCallback(() => {
    halt(true);
    setNow(null);
  }, [halt]);

  /** A new round has begun: the line beside "থামান" says which. */
  const roundOf = useCallback((id: string, round: number) => setNow((p) => (p && p.id === id && p.round !== round ? { ...p, round } : p)), []);

  /** Hands the phone's player a leg of the card; a failure to hand it over is told on the card. */
  const hand = useCallback(
    (next: { run: NativeRun; plan: NativePlan }) => {
      native.current = next.run;
      const { token, id } = next.run;
      void import("@/lib/recitation-native")
        .then((m) => m.listenNative(next.plan))
        .catch(() => {
          if (native.current?.token !== token) return;
          native.current = null;
          fail(id, navigator.onLine === false);
        });
    },
    [fail],
  );

  const startWeb = useCallback(
    (id: string, sels: Selection[], rounds: Rounds) => {
      const mine = ++attempt.current;
      let w = webFirst(sels);
      const go = () => {
        if (mine !== attempt.current) return;
        if (navigator.onLine === false) {
          attempt.current++;
          fail(id, true);
          return;
        }
        const el = (audio.current ??= new Audio());
        run.current?.cancel();
        run.current = playFirst(
          el,
          recitationUrls(w.step.surah, w.step.ayah, latest.current.reciter),
          {
            playing: () => {
              if (mine === attempt.current) setNow((p) => (p && p.id === id && !p.started ? { ...p, started: true } : p));
            },
            ended: () => {
              if (mine !== attempt.current) return;
              const next = webNext(w, sels, rounds);
              if (!next) {
                attempt.current++;
                setNow(null);
                return;
              }
              if (next.round !== w.round) roundOf(id, next.round);
              w = next;
              go();
            },
            failed: () => {
              if (mine !== attempt.current) return;
              attempt.current++;
              fail(id, navigator.onLine === false);
            },
          },
          STALL_MS,
        );
      };
      go();
    },
    [fail, roundOf],
  );

  const play = useCallback(
    (id: string, selections: Selection[], rounds: Rounds) => {
      if (!selections.length) return;
      // the phone's player takes the new plan in place of whatever it plays: nothing to stop there first
      halt(false);
      stopSpeaking(); // a "ফোনের কণ্ঠে শুনুন" gives way
      setFailed(null);
      setNow({ id, rounds, round: 1, started: false });
      if (IS_APP) hand(nativeStart(id, selections, rounds, { token: nextToken(), ...latest.current }));
      else startWeb(id, selections, rounds);
    },
    [halt, hand, startWeb],
  );

  // the app: the phone's player's news of what this page handed it
  useEffect(() => {
    if (!IS_APP) return;
    let alive = true;
    let off = () => {};
    void import("@/lib/recitation-native")
      .then((m) => {
        if (!alive) return;
        off = m.onListening((e) => {
          const cur = native.current;
          if (!cur || cur.token !== e.token) return;
          if (e.state === "stopped") {
            native.current = null;
            setNow(null);
            return;
          }
          if (e.state === "error" || e.state === "offline") {
            native.current = null;
            fail(cur.id, e.state === "offline");
            return;
          }
          // done with a leg: it ended, or went on past the card's last surah into another's
          if (e.state === "ended" || e.surah > cur.last) {
            const next = nativeNext(cur, { token: nextToken(), ...latest.current });
            if (next) {
              // the new plan takes the place of whatever the phone plays
              if (next.run.round !== cur.round) roundOf(cur.id, next.run.round);
              hand(next);
            } else if (e.state === "ended") {
              native.current = null;
              setNow(null);
            } else stop();
            return;
          }
          if (e.state === "playing") setNow((p) => (p && p.id === cur.id && !p.started ? { ...p, started: true } : p));
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
      off();
    };
  }, [hand, fail, stop, roundOf]);

  // the web: a "ফোনের কণ্ঠে শুনুন" stops the recitation (in the app the phone's player does it itself)
  const speaking = useSpeaking();
  useEffect(() => {
    if (IS_APP || !speaking) return;
    if (run.current || audio.current?.src) {
      halt(false);
      setNow(null);
    }
  }, [speaking, halt]);

  // leaving the page stops what it plays
  useEffect(() => () => halt(true), [halt]);

  const value = useMemo<Rec>(() => ({ now, failed, reciter, play, stop }), [now, failed, reciter, play, stop]);
  return <RecCtx.Provider value={value}>{children}</RecCtx.Provider>;
}

/** "তিলাওয়াত শুনুন" (the card once) and "৩ বার শুনুন" (the whole card three times over); "থামান" while it plays. */
function ReciteButtons({ id, selections }: { id: string; selections: Selection[] }) {
  const r = useContext(RecCtx);
  if (!r) return null;
  const mine = r.now?.id === id ? r.now : null;
  const failed = !mine && r.failed?.id === id ? r.failed.text : null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {mine ? (
          <>
            <button type="button" onClick={r.stop} className={ACTIVE}>
              থামান
            </button>
            <span role="status" className="text-[0.95rem] text-ink-3">
              {mine.started ? recitingLine(RECITERS[r.reciter].name, mine.rounds, mine.round) : "শুরু হচ্ছে…"}
            </span>
          </>
        ) : (
          <>
            <button type="button" onClick={() => r.play(id, selections, 1)} className={IDLE}>
              <IconPlay size={18} /> তিলাওয়াত শুনুন
            </button>
            <button type="button" onClick={() => r.play(id, selections, 3)} className={IDLE}>
              ৩ বার শুনুন
            </button>
          </>
        )}
      </div>
      {failed && (
        <p role="status" className="text-[0.95rem] text-madder">
          {failed}
        </p>
      )}
    </div>
  );
}
