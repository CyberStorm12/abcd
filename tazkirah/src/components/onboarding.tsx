"use client";

/**
 * The setup (/start): three screens, then whether everything works (lib/setup-steps.ts). 1 "place": who the
 * phone is set up for (lib/for-whom.ts) and the area, with "আগের ফোনের ব্যাকআপ আছে?" on a first run; 2
 * "deeds": what to be reminded of (a few chosen already on a first run) with the tone below it; 3 "delivery":
 * how the reminders come (in the app the notifications, the full screen, the audio and what the phone may
 * stop; on the website the notifications and the email); then "done", the status page (status-page.tsx).
 * The Android app opens on it until it is done (store.ts needsSetup). Opened again from আমল it has a close
 * button on every screen and "আগের মতো করুন" after each change.
 */
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { getAppState, needsSetup, setForWhom, syncProfile, update, useAppState, type AppState } from "@/lib/store";
import { SETUP_VERSION } from "@/lib/setup";
import { deedOf } from "@/lib/schedule";
import { reminderTitle } from "@/lib/message";
import { deliveryState, firstReminders, firstRemindersHeading } from "@/lib/delivery";
import { COUNTED, STEP_KEYS, barPosition, openingStep, stepDone, withFirstDeeds, type StepKey } from "@/lib/setup-steps";
import { forWhomOf, type ForWhom } from "@/lib/for-whom";
import { bn, bnClock } from "@/lib/bn";
import { Channels, DeedPicker, PlacePicker, TonePicker, deedCostLine, type ToneExample } from "./settings-parts";
import { IconBack, IconClose } from "./icons";
import { Mark } from "./ornament";
import { IS_APP } from "@/lib/target";
import { UndoBar } from "./undo-bar";
import { StatusChecks, type SetupPart } from "./status-page";
import { RestoreOffer } from "./backup-ui";

const TITLE: Record<StepKey, string> = {
  place: IS_APP ? "ফোনটি কার জন্য?" : "কার জন্য চালু করছেন?",
  deeds: "কোন কোন বিষয়ে মনে করাবো?",
  delivery: IS_APP ? "কীভাবে মনে করাবো?" : "কোথায় পৌঁছাবে?",
  done: "সব ঠিক আছে কি না",
};

/** The step the setup is at, kept for the session: a detour to a reminder's page, or a reload, comes back to it. */
const STEP_KEY = "tz:setup-step";
/** A page to open once the setup is done (the app shell may keep one its gate stood in front of). */
const AFTER_KEY = "tz:after-setup";

function keptStep(): string | null {
  try {
    return sessionStorage.getItem(STEP_KEY);
  } catch {
    return null; // storage unavailable
  }
}

function keepStep(key: StepKey | null) {
  try {
    if (key) sessionStorage.setItem(STEP_KEY, key);
    else sessionStorage.removeItem(STEP_KEY);
  } catch {
    /* storage unavailable: a detour starts the setup over, with the choices kept */
  }
}

/** The step asked for (/start?step=delivery), else on a first run the one it was left at this session. */
function wantedStep(rerun: boolean): string | null {
  let asked: string | null = null;
  try {
    asked = new URLSearchParams(window.location.search).get("step");
  } catch {
    /* no address to read */
  }
  return asked ?? (rerun ? null : keptStep());
}

/** The page kept for after the setup, if it is one of this app's; it is used once. */
function takeAfterSetup(): string | null {
  try {
    const url = sessionStorage.getItem(AFTER_KEY);
    sessionStorage.removeItem(AFTER_KEY);
    return url && url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/start") ? url : null;
  } catch {
    return null;
  }
}

/** Whether there is a page of this site behind this one to go back to (false where the browser can't tell). */
function canGoBack(): boolean {
  try {
    return (window as Window & { navigation?: { canGoBack?: boolean } }).navigation?.canGoBack === true;
  } catch {
    return false;
  }
}

/** The setup done before and opened again, from the settings: a close button on every screen, and nothing resumed. */
const isRerun = (s: AppState) => s.onboarded && !needsSetup(s);

/** The browser's notification permission (web); undefined where there is none. */
const browserPermission = () => (typeof Notification === "undefined" ? undefined : Notification.permission);

export function Onboarding({ examples }: { examples: Record<"warning" | "virtue", ToneExample | null> }) {
  const app = useAppState();
  const router = useRouter();
  // read once, on the client: whether this is a re-run doesn't change while the setup is open
  const [rerun] = useState(() => typeof window !== "undefined" && isRerun(getAppState()));
  const [step, setStep] = useState(() => (typeof window === "undefined" ? 0 : openingStep(wantedStep(rerun), getAppState().settings)));
  /** A backup was brought back on the first screen: the status page says so. */
  const [restored, setRestored] = useState(false);
  const gated = app !== null && needsSetup(app);
  /** Set while the setup is being left, so a second tap doesn't go back twice. */
  const leaving = useRef(false);
  const settle = () => setTimeout(() => (leaving.current = false), 1500);

  /** Out of the setup unfinished, its choices kept: back to the page it was opened from, else the settings (a re-run) or home. */
  const leave = (back = canGoBack()) => {
    if (leaving.current) return;
    leaving.current = true;
    keepStep(null);
    if (back) router.back();
    else router.replace(rerun ? "/amal" : "/");
    settle();
  };

  const latest = useRef({ step, gated, leave });
  latest.current = { step, gated, leave };

  // a first setup starts with a few deeds chosen (the prayers first), so its second screen has a sensible choice
  // made; never over deeds already chosen. No sync: nothing is arranged or sent before the setup is done.
  useEffect(() => {
    if (rerun) return;
    const s = getAppState();
    if (!s.onboarded && !s.settings.deeds.length) update((st) => ({ ...st, settings: withFirstDeeds(st.settings) }));
  }, [rerun]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  useEffect(() => {
    if (!rerun) keepStep(STEP_KEYS[step]);
  }, [step, rerun]);

  // Android's back button goes one screen back; on the first it leaves the setup, or the app while the setup must be done
  useEffect(() => {
    if (!IS_APP) return;
    let handle: { remove: () => Promise<void> } | undefined;
    let gone = false;
    import("@capacitor/app")
      .then(async ({ App }) => {
        const h = await App.addListener("backButton", ({ canGoBack: back }) => {
          const { step: at, gated: locked, leave: out } = latest.current;
          if (at > 0) setStep(at - 1);
          else if (locked) void App.minimizeApp();
          else out(back);
        });
        if (gone) void h.remove();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      gone = true;
      void handle?.remove();
    };
  }, []);

  // the deeds screen's line: what the chosen deeds bring a day (settings-parts.tsx deedCostLine)
  const settings = app?.settings;
  const costLine = useMemo(
    () => (app && settings?.deeds.length && settings.place ? deedCostLine(settings, app, new Date()) : null),
    [settings, app?.overlay, app?.screen], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!app) return <div className="min-h-dvh" aria-busy />;
  const s = app.settings;
  const key = STEP_KEYS[step];
  const position = barPosition(key);
  const canNext = stepDone(key, s);
  const delivery = deliveryState(app, IS_APP, IS_APP ? undefined : browserPermission());
  // nothing reaches the user yet: the notification card's own button stays the only primary one
  const skip = key === "delivery" && delivery === "off";
  const hint: { text: string; warn?: boolean } | null =
    key === "place" && !s.place
      ? { text: "এলাকা বেছে নিন" }
      : key === "deeds"
        ? { text: s.deeds.length ? (costLine ?? `${bn(s.deeds.length)}টি আমল বাছাই করা হয়েছে`) : "অন্তত একটি বেছে নিন" }
        : skip
          ? { text: IS_APP ? "চালু না করলে রিমাইন্ডার আসবে না" : "কোনোটি চালু না করলে রিমাইন্ডার পৌঁছাবে না", warn: true }
          : key === "delivery" && delivery === "pending-email"
            ? { text: "ইমেইলে পাঠানো লিংকে ক্লিক করুন" }
            : null;
  // the app's first setup has nothing behind its first screen: the app itself opens only after it
  const backShown = step > 0 || !gated;

  const back = () => (step > 0 ? setStep(step - 1) : leave());
  const go = (part: SetupPart) => setStep(STEP_KEYS.indexOf(part));
  // a backup brought back: straight to the status page, unless it lacks a choice the setup needs
  const fromBackup = () => {
    setRestored(true);
    setStep(openingStep("done", getAppState().settings));
  };

  const finish = async () => {
    if (leaving.current) return;
    leaving.current = true;
    update((st) => ({ ...st, onboarded: true, setup: SETUP_VERSION }));
    await syncProfile(true);
    keepStep(null);
    const after = takeAfterSetup();
    if (after) router.replace(after);
    else if (rerun && canGoBack()) router.back();
    else router.replace(rerun ? "/amal" : "/");
    settle();
  };

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-3.5rem)] max-w-xl flex-col gutter sm:px-6">
      <div className="sticky top-[calc(var(--bar-h)+1px+env(safe-area-inset-top))] z-10 -mx-[min(1rem,4vw)] bg-paper/90 gutter pt-3 pb-2 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex min-h-12 flex-wrap items-center gap-x-3">
          {backShown && (
            <button
              type="button"
              onClick={back}
              className="-ml-2 inline-flex min-h-12 shrink-0 items-center gap-1 rounded-full pr-3 pl-2 text-[0.95rem] font-medium text-ink-2 hover:bg-paper-sunk hover:text-ink"
            >
              <IconBack size={20} /> {step > 0 ? "আগের ধাপ" : "ফিরে যান"}
            </button>
          )}
          <span className="flex-1 text-[0.95rem] text-ink-3 tabular-nums" aria-hidden>
            {key !== "done" && `${bn(position + 1)}/${bn(COUNTED.length)}`}
          </span>
          {rerun && (
            <button
              type="button"
              onClick={() => leave()}
              className="-mr-2 inline-flex min-h-12 shrink-0 items-center gap-1 rounded-full pr-2 pl-3 text-[0.95rem] font-medium text-ink-2 hover:bg-paper-sunk hover:text-ink"
              aria-label="সেটআপ বন্ধ করুন"
            >
              <IconClose size={20} /> বন্ধ
            </button>
          )}
        </div>
        <ol className="mt-1 flex gap-1.5" aria-label={key === "done" ? "সব ধাপ শেষ" : `ধাপ ${bn(position + 1)} / ${bn(COUNTED.length)}`}>
          {COUNTED.map((x, i) => (
            <li key={x} className={`h-1 flex-1 rounded-full transition-colors ${i <= position ? "bg-green" : "bg-rule"}`} />
          ))}
        </ol>
      </div>

      <div key={key} className={`rise flex-1 pt-4 ${rerun ? "pb-48" : "pb-32"}`}>
        {key === "place" && (
          <>
            <h1 id="who-h" className="display text-[1.75rem] leading-snug text-ink">
              {TITLE.place}
            </h1>
            <div className="mt-5">
              <ForWhomPicker who={forWhomOf(app.forWhom)} />
            </div>
            <h2 className="display mt-10 text-[1.4rem] leading-snug text-ink">কোন এলাকায়?</h2>
            <p className="mt-1 mb-4 text-[0.95rem] leading-6 text-ink-3">নামাজের সময় এলাকা অনুযায়ী হিসাব হয়। লোকেশন শুধু এই হিসাবের কাজে লাগে।</p>
            <PlacePicker settings={s} />
            {/* after the screen's own choices: most who set up have no backup to bring back */}
            {!rerun && (
              <div className="mt-10">
                <RestoreOffer onRestored={fromBackup} />
              </div>
            )}
          </>
        )}
        {key === "deeds" && (
          <>
            <h1 className="display text-[1.75rem] leading-snug text-ink">{TITLE.deeds}</h1>
            <p className="mt-2 mb-7 text-[1rem] leading-7 text-ink-2">
              {rerun ? "" : "কয়েকটি বেছে রাখা হয়েছে, চাইলে বদলান। "}বেছে নিলে কয়েকটির নিচে ওয়াক্ত বা সময়ও ঠিক করা যায়। পরে যেকোনো সময় বদলানো যাবে।
            </p>
            <DeedPicker settings={s} />
            <h2 className="display mt-12 text-[1.4rem] leading-snug text-ink">কী দিয়ে মনে করাবো?</h2>
            <p className="mt-1 mb-4 text-[0.95rem] leading-6 text-ink-3">প্রতিটি রিমাইন্ডারে থাকবে কুরআনের আয়াত বা সহীহ/হাসান হাদিস, হুবহু ও রেফারেন্সসহ।</p>
            <TonePicker tone={s.tone} examples={examples} />
          </>
        )}
        {key === "delivery" && (
          <>
            <h1 className="display text-[1.75rem] leading-snug text-ink">{TITLE.delivery}</h1>
            <p className="mt-2 mb-7 text-[1rem] leading-7 text-ink-2">
              {IS_APP ? "নির্দিষ্ট সময়ে এই ফোনে নোটিফিকেশন আসবে; চাইলে পুরো স্ক্রিন জুড়ে আর অডিওসহ।" : "এই ডিভাইসে নোটিফিকেশন, ইমেইল, বা দুটোই।"}
            </p>
            <Channels app={app} setup />
          </>
        )}
        {key === "done" && (
          <>
            <h1 className="display text-[1.75rem] leading-snug text-ink">{TITLE.done}</h1>
            {restored && (
              <p className="mt-3 rounded-xl bg-green-wash px-4 py-3 text-[0.95rem] leading-6 text-green">
                ব্যাকআপ থেকে ফেরত আনা হয়েছে। নিচে দেখে নিন সব ঠিক আছে কি না।
              </p>
            )}
            <div className="mt-5">
              <StatusChecks setup onGo={go} />
            </div>
            <FirstReminders app={app} />
            <div className="mt-8 flex items-center gap-3 text-ink-3">
              <Mark size={18} className="shrink-0 text-gold" />
              <p className="text-[0.95rem]">প্রতিটি উদ্ধৃতি কুরআন বা হাদিসের মূল পাঠ থেকে, রেফারেন্সসহ।</p>
            </div>
          </>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        {/* opened again from আমল: "আগের মতো করুন" after each change, as there, over the screen's buttons */}
        {rerun && (
          <div className="mx-auto max-w-xl gutter pt-2 sm:px-6">
            <UndoBar inline />
          </div>
        )}
        <div className="mx-auto flex max-w-xl flex-wrap items-center justify-between gap-x-3 gap-y-1 gutter py-3 sm:px-6">
          <span className={`text-[0.95rem] ${hint?.warn ? "text-madder" : "text-ink-3"}`}>{hint?.text}</span>
          {key === "done" ? (
            <button type="button" className="btn btn-primary shrink-0 px-8" onClick={() => void finish()}>
              {rerun ? "সম্পন্ন" : IS_APP ? "অ্যাপ খুলুন" : "শুরু করুন"}
            </button>
          ) : (
            <button
              type="button"
              className={`btn ${skip ? "btn-quiet" : "btn-primary"} shrink-0 px-8`}
              disabled={!canNext}
              onClick={() => setStep(step + 1)}
            >
              {skip ? "এখন নয়" : "পরের ধাপ"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const WHO: { id: ForWhom; title: string; desc: string }[] = [
  { id: "self", title: "নিজের জন্য", desc: "সবকিছু নিজের মতো বেছে নিন।" },
  {
    id: "parent",
    title: "মা-বাবার জন্য",
    desc: IS_APP
      ? "বড় লেখা, আলো থিম আর ফজিলতের রিমাইন্ডার। নামাজের রিমাইন্ডার পুরো স্ক্রিনে আসবে, শুরুতে নামাজের নাম বলে, সাথে তিলাওয়াত।"
      : "বড় লেখা, আলো থিম আর ফজিলতের রিমাইন্ডার।",
  },
];

/**
 * "নিজের জন্য" or "মা-বাবার জন্য" (lib/for-whom.ts): the second applies its preset at once, and the first
 * puts back what it changed. Each part can be changed afterwards like any setting.
 */
function ForWhomPicker({ who }: { who: ForWhom }) {
  return (
    <div className="space-y-3" role="radiogroup" aria-labelledby="who-h">
      {WHO.map((o) => {
        const on = who === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => setForWhom(o.id)}
            className={`leaf block w-full gutter py-4 text-left !shadow-none transition ${on ? "!border-green ring-1 ring-green" : "hover:!border-rule-strong"}`}
          >
            <span className="flex items-center gap-3">
              <span className={`grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] ${on ? "border-green" : "border-ink-3"}`}>
                {on && <span className="size-2.5 rounded-full bg-green" />}
              </span>
              <span className="font-semibold text-ink">{o.title}</span>
            </span>
            <span className="mt-1 block pl-8 text-[0.95rem] leading-6 text-ink-3">{o.desc}</span>
          </button>
        );
      })}
      {who === "parent" && (
        <p className="text-[0.95rem] leading-6 text-ink-2">
          সবকিছু পরে আলাদা করে বদলানো যাবে।
          {IS_APP && " ফজরের অ্যালার্ম আর জামাতের সময় ফোন নীরব করা নিজে থেকে চালু হবে না; চাইলে সেটিংসে চালু করুন।"}
        </p>
      )}
    </div>
  );
}

/**
 * Under the checks: the first reminders to come, the rest of today's or those of the first day that has any (a
 * weekly, monthly or Ramadan-only deed's can be days or months away). Nothing when none is found: the
 * reminders' row says so.
 */
function FirstReminders({ app }: { app: AppState }) {
  const s = app.settings;
  const [now, setNow] = useState(() => new Date());
  const first = useMemo(() => firstReminders(s, app.tracks, now), [s, app.tracks, now]);
  // once the first of them is due, the list moves on (a timer can wait about 24 days at most)
  const due = first.items[0]?.at.getTime();
  useEffect(() => {
    if (due === undefined) return;
    const t = setTimeout(() => setNow(new Date()), Math.min(Math.max(due - Date.now(), 0) + 1000, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [due]);
  if (!s.place || !first.items.length) return null;
  const tz = s.place.tz;

  return (
    <div className="mt-8">
      <h2 className="mb-3 text-[1rem] leading-7 text-ink-2">{firstRemindersHeading(first, tz)}</h2>
      <ol className="leaf divide-y divide-rule !shadow-none">
        {first.items.map((o) => {
          const title = reminderTitle(o);
          const deed = deedOf(o.deedId)?.title;
          // as on the home screen: a follow-up's own title says enough
          const sub = o.kind === "main" && deed && deed !== title ? deed : null;
          return (
            <li key={o.slot} className="flex flex-wrap items-baseline gap-x-4 gutter py-3">
              <span className="w-24 shrink-0 text-[0.95rem] text-ink-3 tabular-nums">{bnClock(o.at, tz)}</span>
              <span className="min-w-0 flex-1 basis-[10rem]">
                <span className="block font-medium text-ink">{title}</span>
                {sub && <span className="text-[0.95rem] text-ink-3">{sub}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
