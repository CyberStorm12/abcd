"use client";

/**
 * The voice sheet as it looks: a sheet from the bottom of the screen over the page and its tab bar, never more
 * than three quarters of the screen (nine tenths while it asks something; it scrolls in itself), with large words
 * and buttons. A question's answers and the choices come right under the answer's line, so they are in view at a
 * large font, with a word on how to answer them by voice. What it does is
 * voice-session.tsx's. A tap on the dimmed page around it, Esc or Android's back closes it (app-shell.tsx closes
 * the topmost sheet only), and the focus goes back where it was.
 *
 * The listening line is no live region and nothing else speaks up while the mic is open: a screen reader talking
 * then would be heard as the person's words. Each step's main line takes the focus once shown.
 */
import { useEffect, useRef } from "react";
import type { VoiceErrorCode } from "@/lib/voice-native";
import type { Choice, PendingAsk, VoiceLang } from "@/lib/voice/types";
import { IconClose, IconMic } from "../icons";
import { errorWays } from "./sheet-logic";
import { SHEET_WORDS, type SheetWords } from "./sheet-words";

/** What the sheet shows. */
export type SheetView =
  /** Opened without listening: what can be said, and the mic. */
  | { kind: "help" }
  /** Before the phone asks for the microphone the first time: what happens to the voice. */
  | { kind: "intro" }
  /** The microphone refused: the phone's settings. */
  | { kind: "denied" }
  /** The mic being opened (`ready` false) and open. */
  | { kind: "listening"; ready: boolean; speaking: boolean; partial: string }
  /** The words being made out. */
  | { kind: "thinking"; partial: string }
  | {
      kind: "answer";
      /** Which answer (an answer replaced is another one: the focus goes to it). */
      run: number;
      line: string;
      note: string | null;
      heard: string;
      /** The question waiting for হ্যাঁ/না, and whether it is an earlier one still waiting (after "বুঝতে পারিনি"). */
      ask: PendingAsk | null;
      kept: boolean;
      choices: Choice[];
      suggestions: Choice[];
      /** Nothing usable was heard: "লিখে খুঁজুন" too. */
      none: boolean;
      undo: boolean;
      undone: boolean;
      /** A meaning asked for couldn't be read aloud. */
      unread: boolean;
      /** Answers are spoken but the phone has no voice for the language: said once, with the way to get one. */
      noVoice: boolean;
    }
  | { kind: "error"; code: VoiceErrorCode; offline: "available" | null; download: "started" | "failed" | null; ask: PendingAsk | null };

export type SheetActions = {
  /** Closes the sheet (its buttons, the dimmed page around it, Esc, Android's back). */
  close(): void;
  /** The mic: listens (again). */
  listen(): void;
  /** "থামুন": what was heard so far is made out. */
  stop(): void;
  /** "ঠিক আছে, শুরু করুন": the phone asks for the microphone. */
  allow(): void;
  settings(): void;
  choose(c: Choice, chosen: boolean): void;
  answer(yes: boolean): void;
  undo(): void;
  typeSearch(): void;
  download(): void;
  helpPage(): void;
  /** The voice settings (Amal › ভয়েস): getting a voice for the answers. */
  voiceSettings(): void;
  /** A finger or a key on the sheet: an answer that opened a page then stays. */
  touch(): void;
};

const BTN_ROW = "mt-5 flex flex-wrap gap-2";
/** A button that keeps to the sheet's width and lets its words wrap at a large font. */
const WIDE = "!h-auto min-w-0 max-w-full py-2 text-center whitespace-normal";

/** The question still waiting, with its two answers. */
function Asking({ ask, kept, w, actions }: { ask: PendingAsk; kept: boolean; w: SheetWords; actions: SheetActions }) {
  return (
    <div className="mt-4 rounded-xl border border-rule bg-paper-sunk/60 p-3">
      {kept ? (
        <p className="text-[1.02rem] leading-relaxed text-ink">{w.waiting(ask.question)}</p>
      ) : (
        ask.note && <p className="text-[1rem] leading-relaxed text-ink-2">{ask.note}</p>
      )}
      <div className={`${kept || ask.note ? "mt-3" : ""} flex flex-wrap gap-2`}>
        <button type="button" onClick={() => actions.answer(true)} className={`btn btn-primary flex-1 basis-[8rem] ${WIDE}`}>
          {ask.yes}
        </button>
        <button type="button" onClick={() => actions.answer(false)} className={`btn btn-quiet flex-1 basis-[8rem] ${WIDE}`}>
          {ask.no}
        </button>
      </div>
      <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-3">{w.answerHint}</p>
    </div>
  );
}

/** The example a spoken reply to the choices is given: a short one of them ("৩ দিন"), else "প্রথমটা"; "হ্যাঁ" to one. */
function sayLike(choices: Choice[], w: SheetWords): string {
  if (choices.length === 1) return w.yesWord;
  return choices.find((c, i) => i > 0 && c.label.length <= 12)?.label ?? w.firstOne;
}

/** The mic as the sheet's main button ("বলুন", "আবার বলুন"). */
function MicButton({ label, onClick, focus = false }: { label: string; onClick: () => void; focus?: boolean }) {
  return (
    <button type="button" onClick={onClick} data-focus={focus || undefined} className={`btn btn-primary flex-1 basis-[9rem] text-[1.02rem] ${WIDE}`}>
      <IconMic size={20} />
      {label}
    </button>
  );
}

function Body({ view, w, level, waiting, actions }: { view: SheetView; w: SheetWords; level: number; waiting: string | null; actions: SheetActions }) {
  switch (view.kind) {
    case "help":
      return (
        <>
          <p data-focus tabIndex={-1} className="mt-2 text-[1.15rem] leading-relaxed outline-none">
            {w.helpLead}
          </p>
          <ul className="mt-2 space-y-1">
            {w.examples.map((x) => (
              <li key={x} className="text-[1.05rem] leading-relaxed text-ink-2">
                “{x}”
              </li>
            ))}
          </ul>
          <div className={BTN_ROW}>
            <MicButton label={w.speak} onClick={actions.listen} />
          </div>
          <button type="button" onClick={actions.helpPage} className={`btn btn-text mt-2 ${WIDE}`}>
            {w.allExamples}
          </button>
        </>
      );
    case "intro":
      return (
        <>
          <p data-focus tabIndex={-1} className="mt-2 text-[1.12rem] leading-relaxed outline-none">
            {w.intro}
          </p>
          <div className={BTN_ROW}>
            <button type="button" onClick={actions.allow} className={`btn btn-primary flex-1 basis-[10rem] ${WIDE}`}>
              {w.introYes}
            </button>
            <button type="button" onClick={actions.close} className={`btn btn-quiet flex-1 basis-[6rem] ${WIDE}`}>
              {w.cancel}
            </button>
          </div>
        </>
      );
    case "denied":
      return (
        <>
          <p data-focus tabIndex={-1} className="mt-2 text-[1.12rem] leading-relaxed outline-none">
            {w.denied}
          </p>
          <div className={BTN_ROW}>
            <button type="button" onClick={actions.settings} className={`btn btn-primary flex-1 basis-[9rem] ${WIDE}`}>
              {w.openSettings}
            </button>
            <button type="button" onClick={actions.close} className={`btn btn-quiet flex-1 basis-[7rem] ${WIDE}`}>
              {w.closeSheet}
            </button>
          </div>
        </>
      );
    case "listening": {
      const pct = Math.round(6 + Math.min(1, Math.max(0, level)) * 94);
      return (
        <>
          <div className="mt-3 flex flex-col items-center text-center">
            <span
              aria-hidden
              className={`grid size-[64px] shrink-0 place-items-center rounded-full ${view.ready ? "bg-green text-on-green motion-safe:animate-pulse" : "border border-rule-strong text-ink-3"}`}
            >
              <IconMic size={30} />
            </span>
            <p data-focus tabIndex={-1} className="mt-3 text-[1.35rem] leading-snug font-semibold outline-none">
              {view.ready ? w.listening : w.starting}
            </p>
            {/* how loud: a bar that follows the voice; still where motion is reduced (the line under it says it hears) */}
            <div aria-hidden className="mt-3 h-2 w-44 max-w-full overflow-hidden rounded-full bg-paper-sunk motion-reduce:hidden">
              <div className="h-full rounded-full bg-green transition-[width] duration-100" style={{ width: view.ready ? `${pct}%` : "0%" }} />
            </div>
            <p className="mt-2 min-h-[1.6em] text-[0.95rem] text-ink-2">{view.speaking ? w.hearing : ""}</p>
            {view.partial && <p className="mt-1 max-w-full text-[1.15rem] leading-relaxed break-words text-ink-2">“{view.partial}”</p>}
            {waiting && <p className="mt-2 max-w-full text-[0.95rem] leading-relaxed break-words text-ink-3">{w.waiting(waiting)}</p>}
          </div>
          <div className={BTN_ROW}>
            <button type="button" onClick={actions.stop} className={`btn btn-primary flex-1 basis-[9rem] text-[1.1rem] ${WIDE}`}>
              {w.stop}
            </button>
            <button type="button" onClick={actions.close} className={`btn btn-quiet flex-1 basis-[6rem] ${WIDE}`}>
              {w.cancel}
            </button>
          </div>
        </>
      );
    }
    case "thinking":
      return (
        <>
          <div className="mt-3 flex flex-col items-center text-center">
            <p data-focus tabIndex={-1} className="text-[1.3rem] leading-snug font-semibold outline-none">
              {w.thinking}
            </p>
            {view.partial && <p className="mt-2 max-w-full text-[1.15rem] leading-relaxed break-words text-ink-2">“{view.partial}”</p>}
          </div>
          <div className={BTN_ROW}>
            <button type="button" onClick={actions.close} className={`btn btn-quiet flex-1 ${WIDE}`}>
              {w.cancel}
            </button>
          </div>
        </>
      );
    case "answer":
      return (
        <>
          <p data-focus tabIndex={-1} className="mt-2 text-[1.3rem] leading-snug font-semibold break-words outline-none">
            {view.line}
          </p>
          {/* what to answer comes first, in view at a large font; the note and what was heard after it */}
          {view.ask && <Asking ask={view.ask} kept={view.kept} w={w} actions={actions} />}
          {view.choices.length > 0 && (
            <div className="mt-4">
              <div className="grid gap-2">
                {view.choices.map((c) => (
                  <button key={JSON.stringify(c.intent)} type="button" onClick={() => actions.choose(c, true)} className={`btn btn-quiet w-full text-[1.05rem] ${WIDE}`}>
                    {c.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-3">{w.choiceHint(sayLike(view.choices, w))}</p>
            </div>
          )}
          {view.note && <p className="mt-2 text-[1.02rem] leading-relaxed break-words text-ink-2">{view.note}</p>}
          {view.unread && <p className="mt-2 text-[0.95rem] leading-relaxed text-madder">{w.meaningFailed}</p>}
          {view.heard && <p className="mt-2 text-[0.95rem] leading-relaxed break-words text-ink-3">{w.heard(view.heard)}</p>}
          {view.noVoice && (
            <div className="mt-3">
              <p className="text-[0.95rem] leading-relaxed text-ink-2">{w.noVoice}</p>
              <button type="button" onClick={actions.voiceSettings} className={`btn btn-quiet mt-2 ${WIDE}`}>
                {w.getVoice}
              </button>
            </div>
          )}
          {view.undo && (
            <button type="button" onClick={actions.undo} className={`btn btn-quiet mt-3 ${WIDE}`}>
              {w.undo}
            </button>
          )}
          {view.undone && (
            <p role="status" className="mt-3 text-[1rem] leading-relaxed text-ink-2">
              {w.undone}
            </p>
          )}
          {view.suggestions.length > 0 && !view.ask && (
            <div className="mt-4">
              <p className="text-[0.95rem] text-ink-2">{w.tryThese}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {view.suggestions.map((c) => (
                  <button key={JSON.stringify(c.intent)} type="button" onClick={() => actions.choose(c, false)} className={`chip max-w-full ${WIDE}`}>
                    “{c.label}”
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className={BTN_ROW}>
            <MicButton label={w.again} onClick={actions.listen} />
            {view.none && (
              <button type="button" onClick={actions.typeSearch} className={`btn btn-quiet flex-1 basis-[8rem] ${WIDE}`}>
                {w.typeSearch}
              </button>
            )}
            <button type="button" onClick={actions.close} className={`btn btn-quiet flex-1 basis-[7rem] ${WIDE}`}>
              {w.closeSheet}
            </button>
          </div>
        </>
      );
    case "error": {
      const ways = errorWays(view.code, view.offline);
      return (
        <>
          <p data-focus tabIndex={-1} className="mt-2 text-[1.25rem] leading-snug font-semibold outline-none">
            {w.errors[view.code]}
          </p>
          {ways.download && view.download === null && (
            <button type="button" onClick={actions.download} className={`btn btn-quiet mt-3 w-full ${WIDE}`}>
              {w.download}
            </button>
          )}
          {view.download && (
            <p role="status" className="mt-3 text-[1rem] leading-relaxed text-ink-2">
              {view.download === "started" ? w.downloading : w.downloadFailed}
            </p>
          )}
          {view.ask && <Asking ask={view.ask} kept w={w} actions={actions} />}
          <div className={BTN_ROW}>
            {ways.again && <MicButton label={w.again} onClick={actions.listen} />}
            {ways.settings && (
              <button type="button" onClick={actions.settings} className={`btn btn-primary flex-1 basis-[9rem] ${WIDE}`}>
                {w.openSettings}
              </button>
            )}
            {ways.typeSearch && (
              <button type="button" onClick={actions.typeSearch} className={`btn btn-quiet flex-1 basis-[8rem] ${WIDE}`}>
                {w.typeSearch}
              </button>
            )}
            <button type="button" onClick={actions.close} className={`btn btn-quiet flex-1 basis-[7rem] ${WIDE}`}>
              {w.closeSheet}
            </button>
          </div>
        </>
      );
    }
  }
}

/** Which step is shown, for the focus: a new answer is a new step, the mic opening is not. */
function stepOf(v: SheetView): string {
  if (v.kind === "answer") return `answer:${v.run}`;
  if (v.kind === "error") return `error:${v.code}`;
  return v.kind;
}

export function VoiceSheet({ open, view, lang, level, waiting, actions }: { open: boolean; view: SheetView; lang: VoiceLang; level: number; waiting: string | null; actions: SheetActions }) {
  const ref = useRef<HTMLDialogElement>(null);
  const w = SHEET_WORDS[lang];
  const step = stepOf(view);
  // asking something: taller, so the answers to it fit in view at a large font
  const tall = view.kind === "answer" && (view.ask !== null || view.choices.length > 0);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!open) {
      if (d.open) d.close();
      return;
    }
    if (!d.open) d.showModal();
    // each step's main line takes the focus (and a screen reader reads it)
    d.querySelector<HTMLElement>("[data-focus]")?.focus();
  }, [open, step]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="voice-title"
      onClose={actions.close}
      onClick={(e) => {
        if (e.target === e.currentTarget) actions.close(); // the dimmed page around the sheet
      }}
      onPointerDown={actions.touch}
      onKeyDown={actions.touch}
      className={`mx-auto mt-auto mb-0 ${tall ? "max-h-[90dvh]" : "max-h-[75dvh]"} w-full max-w-lg overflow-x-hidden overflow-y-auto overscroll-contain rounded-t-2xl border border-b-0 border-rule bg-leaf p-0 text-ink shadow-xl backdrop:bg-[rgb(0_0_0/0.3)]`}
    >
      <div lang={lang} className="gutter-5 pt-2 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
        <div className="flex items-center justify-between gap-3">
          <h2 id="voice-title" className="flex min-w-0 items-center gap-2 text-[1.05rem] font-semibold">
            <IconMic size={19} className="shrink-0 text-green" />
            {w.title}
          </h2>
          <button
            type="button"
            onClick={actions.close}
            className="-mr-2 inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full px-3 text-[0.95rem] font-medium text-ink-2 transition hover:bg-paper-sunk hover:text-ink"
          >
            <IconClose size={18} /> {w.close}
          </button>
        </div>
        {open && <Body view={view} w={w} level={level} waiting={waiting} actions={actions} />}
      </div>
    </dialog>
  );
}
