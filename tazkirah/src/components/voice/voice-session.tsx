"use client";

/**
 * Voice control's sheet at work (the Android app). One pass: the mic pressed → the phone hears up to five
 * versions of what was said (voice-native.ts) → understand() picks what was meant → planFor() works out the
 * answer → it is shown, said aloud if answers are spoken, its page opened, its change made (with "ফিরিয়ে নিন")
 * or asked about first.
 *
 * Its rules: it listens only when the mic is pressed (a mic button, the widget's mic or the app icon's shortcut),
 * once, and never again by itself. The reader and the player are read before the voice holds the recitation still,
 * so "থামো" pauses what was playing. A change that makes a sound (a surah played, the recitation going on, a
 * meaning read) waits for the answer to have been said, or the recitation would cut it off. A question waits for
 * its হ্যাঁ/না only while the sheet is open on the same page; it, and the choices shown, can be answered by voice
 * too ("বন্ধ রাখো", "তিন দিন", "প্রথমটা": lib/voice/replies.ts). Nothing heard is kept.
 */
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { stopSpeaking } from "@/lib/speak";
import { getAppState } from "@/lib/store";
import { IS_APP } from "@/lib/target";
import {
  answerVoices,
  downloadOffline,
  finishVoice,
  listen,
  micPermission,
  openAppSettings,
  sayAloud,
  voiceSupport,
  type VoiceErrorCode,
  type VoiceEvent,
  type VoiceSupport,
} from "@/lib/voice-native";
import { appEffects, applyEffect, makesSound, type Undo } from "@/lib/voice/effects";
import { planFor } from "@/lib/voice/plan";
import { SEARCH_HREF, VOICE_HELP_HREF, VOICE_SETTINGS_HREF } from "@/lib/voice/plan-hrefs";
import { RECOGNITION_TAG, voicePrefs, type VoicePrefs } from "@/lib/voice/prefs";
import { readerHandle } from "@/lib/voice/reader-handle";
import { answerSaid, choiceSaid, wayOf } from "@/lib/voice/replies";
import type { Choice, Effect, HeardAlt, PendingAsk, Plan, UnderstandContext, Understood, VoiceLang, VoicePage } from "@/lib/voice/types";
import { understand } from "@/lib/voice/understand";
import { voiceAvailable, type VoiceOpen } from "./open";
import {
  CLOSE_SAID_MS,
  CLOSE_UNSAID_MS,
  LISTEN_SAFETY_MS,
  RESULT_WAIT_MS,
  VOICE_UNDO_MS,
  afterEffect,
  closesBySelf,
  listeningOf,
  pageAt,
  readerOf,
  samePage,
  shownLines,
  type Where,
} from "./sheet-logic";
import { VoiceSheet, type SheetActions, type SheetView } from "./voice-sheet";

/** An opening of the sheet (voice-host.tsx): a new one each time, even for the same page. */
export type VoiceRequest = { o: VoiceOpen; n: number };

type Timer = ReturnType<typeof setTimeout> | undefined;

/** The page's side of the sheet. */
type Ui = {
  setOpen(open: boolean): void;
  setView(v: SheetView | ((v: SheetView) => SheetView)): void;
  setLang(lang: VoiceLang): void;
  setLevel(level: number): void;
  setWaiting(question: string | null): void;
  /** Opens an app page (the router's push). */
  push(href: string): void;
};

/** What the sheet keeps between its steps that isn't drawn. */
type Session = {
  open: boolean;
  page: VoicePage;
  /** Bumped by each listening, answer and closing: what an earlier one would still do is dropped. */
  run: number;
  listening: { stop(): void; cancel(): void } | null;
  /** The voice has the phone's sound (from a listening until finishVoice): the recitation holds still meanwhile. */
  holding: boolean;
  /** The reader and the player as they were when the mic was pressed, kept while the voice still holds them still. */
  where: Where | null;
  /** The question waiting for হ্যাঁ/না. */
  pending: PendingAsk | null;
  /** The choices shown (or how many days): a reply that names one is taken as its tap. */
  choices: Choice[];
  /** The words the last answer was made from (shown again with a choice picked from it). */
  heard: string;
  /** The page the last answer opened (it may still be opening): a surah to be played there isn't opened twice. */
  opened: string | null;
  /** A change that makes a sound: made once the answer has been said. */
  deferred: Effect | null;
  undo: Undo | null;
  /** A finger or a key on the sheet since the answer was shown: an answer that opened a page then stays. */
  touched: boolean;
  /** What the phone can do without the internet, asked when the internet is missing. */
  offline: VoiceSupport["offline"] | null;
  /** The phone's voices for the answers, asked once each time the sheet opens. */
  voices: Promise<{ bn: boolean; en: boolean } | null> | null;
  /** Said once since the sheet opened: the phone has no voice for the answers, so they are only shown. */
  toldNoVoice: boolean;
  safety: Timer;
  wait: Timer;
  undoTimer: Timer;
  closer: Timer;
};

const prefs = (): VoicePrefs => voicePrefs(getAppState().voice);
const stopTimer = (t: Timer) => {
  if (t !== undefined) clearTimeout(t);
};

/** The phone's player as it is now (null outside the app, or with nothing playing). */
async function playerNow() {
  if (!IS_APP) return null;
  try {
    const m = await import("@/lib/recitation-native");
    return await m.listeningNow();
  } catch {
    return null;
  }
}

/** The sheet's workings, apart from React: one per mounted sheet. */
function machine(ui: Ui) {
  const s: Session = {
    open: false,
    page: "other",
    run: 0,
    listening: null,
    holding: false,
    where: null,
    pending: null,
    choices: [],
    heard: "",
    opened: null,
    deferred: null,
    undo: null,
    touched: false,
    offline: null,
    voices: null,
    toldNoVoice: false,
    safety: undefined,
    wait: undefined,
    undoTimer: undefined,
    closer: undefined,
  };

  const effects = appEffects(
    // a surah to be played whose page is open, or opening already, is not opened twice
    (href) => {
      if (samePage(href, window.location.pathname) || (s.opened !== null && samePage(href, s.opened))) return;
      s.opened = href;
      ui.push(href);
    },
    (read) => {
      if (!read) ui.setView((v) => (v.kind === "answer" ? { ...v, unread: true } : v));
    },
  );

  const quietTimers = () => {
    stopTimer(s.safety);
    stopTimer(s.wait);
    s.safety = s.wait = undefined;
  };

  /** The listening is over: its result or error came (`cancel` false), or it is dropped. */
  const endListening = (cancel: boolean) => {
    const h = s.listening;
    s.listening = null;
    quietTimers();
    if (h && cancel) h.cancel();
  };

  const dropUndo = () => {
    stopTimer(s.undoTimer);
    s.undoTimer = undefined;
    s.undo = null;
  };

  const dropCloser = () => {
    stopTimer(s.closer);
    s.closer = undefined;
  };

  const make = (e: Effect): Undo | null => {
    try {
      return applyEffect(e, effects);
    } catch {
      return null;
    }
  };

  /** "ফিরিয়ে নিন" under answer `run`, for ten seconds. */
  const offerUndo = (u: Undo | null, run: number) => {
    if (!u || !s.open) return;
    dropUndo();
    s.undo = u;
    s.undoTimer = setTimeout(() => {
      s.undo = null;
      s.undoTimer = undefined;
      ui.setView((v) => (v.kind === "answer" ? { ...v, undo: false } : v));
    }, VOICE_UNDO_MS);
    ui.setView((v) => (v.kind === "answer" && v.run === run ? { ...v, undo: true, undone: false } : v));
  };

  /** The phone's sound given back (the recitation goes on), then the change that sounds, if one waits. */
  const release = (run: number) => {
    finishVoice();
    s.holding = false;
    s.where = null;
    const e = s.deferred;
    s.deferred = null;
    if (e) offerUndo(make(e), run);
  };

  /** The answer said, if answers are spoken and the phone has a voice for it; then the sound given back. null: overtaken. */
  const sayThenRelease = async (text: string, run: number, p: VoicePrefs): Promise<boolean | null> => {
    let said = false;
    if (text.trim() && p.speak) {
      s.voices ??= answerVoices();
      const voices = await s.voices;
      if (run !== s.run) return null;
      if (voices?.[p.lang]) {
        said = (await sayAloud(text, p.lang)) === "ended";
        if (run !== s.run) return null;
      } else if (voices && !s.toldNoVoice) {
        // no voice for the language: said once under the answer, with the way to get one
        s.toldNoVoice = true;
        ui.setView((v) => (v.kind === "answer" && v.run === run ? { ...v, noVoice: true } : v));
      }
    }
    release(run);
    return said;
  };

  /** The reader and the player for an answer: as they were when the mic was pressed while the voice still holds them. */
  const whereNow = async (): Promise<Where> => {
    if (s.holding && s.where) return s.where;
    const player = await playerNow();
    return { reader: readerOf(readerHandle()), listening: listeningOf(player) };
  };

  function present(u: Understood, w: Where) {
    const run = ++s.run;
    dropCloser();
    dropUndo();
    s.deferred = null;
    s.opened = null;
    const p = prefs();
    ui.setLang(p.lang);
    let plan: Plan;
    try {
      plan = planFor(u, { lang: p.lang, now: new Date(), app: getAppState(), page: s.page, reader: w.reader, listening: w.listening, pending: s.pending });
    } catch {
      void fail("client");
      return;
    }
    if (plan.close) {
      close();
      return;
    }
    // a question or choices are answered (or replaced) by the next answer; "বুঝতে পারিনি" leaves them on screen
    const kept = u.kind === "none" && s.pending !== null;
    const keptChoices = u.kind === "none" && !kept && s.choices.length > 0;
    s.pending = plan.ask ?? (kept ? s.pending : null);
    s.choices = plan.choices?.length ? plan.choices : keptChoices ? s.choices : [];
    let undo: Undo | null = null;
    if (plan.effect) {
      if (makesSound(plan.effect)) s.deferred = plan.effect;
      else {
        undo = make(plan.effect);
        s.where = afterEffect(w, plan.effect);
      }
    }
    if (plan.href) {
      // the page opens as the answer is shown; a surah to be played opens now and plays once it has been said
      const here = window.location.pathname + window.location.search + window.location.hash;
      const skip = plan.effect?.kind === "play" ? samePage(plan.href, window.location.pathname) : plan.href === here;
      if (!skip) {
        s.opened = plan.href;
        ui.push(plan.href);
      }
    }
    s.touched = false;
    const { line, note } = shownLines(plan);
    ui.setWaiting(null);
    ui.setView({
      kind: "answer",
      run,
      line,
      note,
      heard: (u.heard ?? "").trim(),
      ask: s.pending,
      kept,
      choices: s.choices,
      // "এগুলোর কোনোটা বলতে চেয়েছিলেন?" then points at the choices kept
      suggestions: keptChoices ? [] : (plan.suggestions ?? []),
      none: u.kind === "none",
      undo: false,
      undone: false,
      unread: false,
      noVoice: false,
    });
    offerUndo(undo, run);
    const auto = closesBySelf(u, plan);
    void sayThenRelease(plan.say, run, p).then((said) => {
      if (said === null || !auto) return;
      s.closer = setTimeout(() => {
        s.closer = undefined;
        if (run === s.run && !s.touched) close();
      }, said ? CLOSE_SAID_MS : CLOSE_UNSAID_MS);
    });
  }

  /** A reply to the question or the choices on screen, as the tap it stands for ("বন্ধ রাখো", "তিন দিন"); null: heard as usual. */
  function replyOf(list: HeardAlt[], ctx: UnderstandContext): Understood | null {
    const said = list[0]?.text ?? "";
    if (s.pending) {
      const a = answerSaid(list, wayOf(s.pending.effect, getAppState().settings.deeds ?? []));
      // "হ্যাঁ" said with the other way: nothing is done, and the question stays
      if (a === "unclear") return { kind: "none", heard: said };
      return a ? { kind: "intent", intent: { id: a }, heard: said } : null;
    }
    const picked = choiceSaid(list, s.choices, ctx);
    return picked ? { kind: "intent", intent: picked, heard: said } : null;
  }

  function heard(alts: HeardAlt[]) {
    const p = prefs();
    const w = s.where ?? { reader: null, listening: null };
    const list = Array.isArray(alts) ? alts : [];
    let u: Understood;
    try {
      const ctx: UnderstandContext = { lang: p.lang, page: s.page, surah: w.reader?.surah ?? null, pending: s.pending !== null };
      u = replyOf(list, ctx) ?? understand(list, ctx);
    } catch {
      u = { kind: "none", heard: list[0]?.text ?? "" };
    }
    s.heard = u.heard ?? "";
    present(u, w);
  }

  async function fail(code: VoiceErrorCode) {
    const run = ++s.run;
    endListening(true);
    dropCloser();
    // nothing will be said: the sound back at once
    release(run);
    if (code === "permission") {
      ui.setView({ kind: "denied" });
      return;
    }
    let offline: "available" | null = null;
    if (code === "network") {
      const known = s.offline ?? (await voiceSupport(RECOGNITION_TAG[prefs().lang]))?.offline ?? null;
      if (run !== s.run) return;
      offline = known === "available" ? "available" : null;
    }
    ui.setWaiting(null);
    ui.setView({ kind: "error", code, offline, download: null, ask: s.pending });
  }

  function onEvent(e: VoiceEvent, run: number) {
    if (run !== s.run) return;
    switch (e.type) {
      case "ready":
        ui.setView((v) => (v.kind === "listening" ? { ...v, ready: true } : v));
        return;
      case "speech":
        ui.setView((v) => (v.kind === "listening" ? { ...v, ready: true, speaking: true } : v));
        return;
      case "level":
        ui.setLevel(typeof e.level === "number" ? e.level : 0);
        return;
      case "partial":
        ui.setView((v) => (v.kind === "listening" || v.kind === "thinking" ? { ...v, partial: e.text ?? "" } : v));
        return;
      case "end":
        ui.setView((v) => ({ kind: "thinking", partial: v.kind === "listening" || v.kind === "thinking" ? v.partial : "" }));
        return;
      case "result":
        endListening(false);
        heard(e.alternatives);
        return;
      case "error":
        endListening(false);
        void fail(e.code);
        return;
    }
  }

  /** "থামুন" (or the sheet's own guard): what was heard so far is made out; given up if the phone says nothing more. */
  function stopNow() {
    const h = s.listening;
    if (!h) return;
    const run = s.run;
    h.stop();
    ui.setView((v) => ({ kind: "thinking", partial: v.kind === "listening" || v.kind === "thinking" ? v.partial : "" }));
    stopTimer(s.wait);
    s.wait = setTimeout(() => {
      s.wait = undefined;
      if (run !== s.run || !s.listening) return;
      endListening(true);
      void fail("client");
    }, RESULT_WAIT_MS);
  }

  async function hear(run: number) {
    const p = prefs();
    const tag = RECOGNITION_TAG[p.lang];
    // the reader and the player before the voice holds the recitation still (as they were before it did, while
    // it still holds it from the last answer)
    if (!s.holding || !s.where) {
      const player = await playerNow();
      if (run !== s.run) return;
      s.where = { reader: readerOf(readerHandle()), listening: listeningOf(player) };
    }
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (offline) {
      const support = await voiceSupport(tag);
      if (run !== s.run) return;
      s.offline = support?.offline ?? null;
      if (support?.offline !== "installed") {
        void fail("network");
        return;
      }
    }
    s.holding = true;
    s.listening = listen({ tag, offline }, (e) => onEvent(e, run));
    s.safety = setTimeout(() => {
      s.safety = undefined;
      if (run === s.run && s.listening) stopNow();
    }, LISTEN_SAFETY_MS);
  }

  /** The mic pressed: listens once. */
  async function begin() {
    const run = ++s.run;
    dropCloser();
    dropUndo();
    endListening(true);
    // a sound the last answer was to be followed by is overtaken by the new request
    s.deferred = null;
    s.opened = null;
    s.offline = null;
    // a meaning being read ("শুনুন") gives way
    stopSpeaking();
    const p = prefs();
    ui.setLang(p.lang);
    ui.setLevel(0);
    ui.setWaiting(s.pending?.question ?? null);
    ui.setView({ kind: "listening", ready: false, speaking: false, partial: "" });
    if (!(await voiceAvailable())) {
      if (run === s.run) void fail("unavailable");
      return;
    }
    const perm = await micPermission();
    if (run !== s.run) return;
    if (perm === "prompt" || perm === "prompt-with-rationale") {
      ui.setView({ kind: "intro" });
      return;
    }
    if (perm === "denied") {
      ui.setView({ kind: "denied" });
      return;
    }
    if (perm !== "granted") {
      void fail("unavailable");
      return;
    }
    await hear(run);
  }

  /** "ঠিক আছে, শুরু করুন": the phone asks for the microphone, and on yes it listens. */
  async function allow() {
    const run = ++s.run;
    ui.setView({ kind: "listening", ready: false, speaking: false, partial: "" });
    const perm = await micPermission(true);
    if (run !== s.run) return;
    if (perm === "granted") await hear(run);
    else ui.setView({ kind: "denied" });
  }

  function close() {
    if (!s.open) return;
    s.open = false;
    const run = ++s.run;
    endListening(true);
    dropCloser();
    dropUndo();
    s.pending = null;
    s.choices = [];
    // the sound back; a sound the answer was to be followed by (a surah asked for) is made now
    release(run);
    s.opened = null;
    s.touched = false;
    ui.setWaiting(null);
    ui.setOpen(false);
  }

  async function choose(c: Choice, chosen: boolean) {
    const run = s.run;
    const w = await whereNow();
    if (run !== s.run || !s.open) return;
    present({ kind: "intent", intent: c.intent, heard: chosen ? s.heard : "" }, w);
  }

  async function answerAsk(yes: boolean) {
    if (!s.pending) return;
    const run = s.run;
    const w = await whereNow();
    if (run !== s.run || !s.open || !s.pending) return;
    present({ kind: "intent", intent: { id: yes ? "yes" : "no" }, heard: "" }, w);
  }

  function undoNow() {
    const u = s.undo;
    if (!u) return;
    dropUndo();
    try {
      u();
    } catch {
      /* the store refused: nothing more to do */
    }
    ui.setView((v) => (v.kind === "answer" ? { ...v, undo: false, undone: true } : v));
  }

  async function download() {
    const ok = await downloadOffline(RECOGNITION_TAG[prefs().lang]);
    ui.setView((v) => (v.kind === "error" ? { ...v, download: ok ? "started" : "failed" } : v));
  }

  const actions: SheetActions = {
    close,
    listen: () => void begin(),
    stop: stopNow,
    allow: () => void allow(),
    settings: openAppSettings,
    choose: (c, chosen) => void choose(c, chosen),
    answer: (yes) => void answerAsk(yes),
    undo: undoNow,
    typeSearch: () => {
      close();
      ui.push(SEARCH_HREF);
    },
    download: () => void download(),
    helpPage: () => {
      close();
      ui.push(VOICE_HELP_HREF);
    },
    voiceSettings: () => {
      close();
      ui.push(VOICE_SETTINGS_HREF);
    },
    touch: () => {
      s.touched = true;
    },
  };

  return {
    actions,
    /** An opening: listening at once unless `listen` is false (then its help, unless it listens already). */
    open(o: VoiceOpen) {
      s.page = o.page;
      s.voices = null;
      s.touched = false;
      if (!s.open) {
        s.open = true;
        s.pending = null;
        s.choices = [];
        s.toldNoVoice = false;
        ui.setOpen(true);
      }
      if (o.listen === false) {
        if (s.listening) return;
        ++s.run;
        dropCloser();
        ui.setLang(prefs().lang);
        ui.setView({ kind: "help" });
        return;
      }
      void begin();
    },
    /** Another page: the mic is there now, and a question asked on the page before is dropped. */
    moved(pathname: string) {
      if (!s.open) return;
      s.page = pageAt(pathname, readerHandle() !== null);
      if (!s.pending) return;
      s.pending = null;
      ui.setWaiting(null);
      ui.setView((v) => ((v.kind === "answer" || v.kind === "error") && v.ask ? { ...v, ask: null } : v));
    },
    dispose: close,
  };
}

/** The sheet, mounted by voice-host.tsx at the first opening and kept while the app shell is there. */
export default function VoiceSession({ request }: { request: VoiceRequest }) {
  const router = useRouter();
  const pathname = usePathname();
  const go = useRef(router);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<SheetView>({ kind: "help" });
  const [lang, setLang] = useState<VoiceLang>("bn");
  const [level, setLevel] = useState(0);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [m] = useState(() => machine({ setOpen, setView, setLang, setLevel, setWaiting, push: (href) => go.current.push(href) }));

  useEffect(() => {
    go.current = router;
  }, [router]);

  // before the opening below, so the page it opens on is the one it was asked on
  useEffect(() => m.moved(pathname), [m, pathname]);

  useEffect(() => m.open(request.o), [m, request]);

  // the app shell going (the setup opened again): no listening, no voice left holding the sound
  useEffect(() => () => m.dispose(), [m]);

  return <VoiceSheet open={open} view={view} lang={lang} level={level} waiting={waiting} actions={m.actions} />;
}
