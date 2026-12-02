"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { getAppState, needsSetup, syncProfile, update, useAppState, type AppState } from "@/lib/store";
import { SETUP_VERSION } from "@/lib/setup";
import type { Settings } from "@/lib/settings";
import { deedOf } from "@/lib/schedule";
import { reminderTitle } from "@/lib/message";
import { deliveryState, firstReminders, firstRemindersHeading, type Delivery } from "@/lib/delivery";
import { bn, bnClock } from "@/lib/bn";
import { Channels, DeedPicker, PlacePicker, TonePicker, deedCostLine, type ToneExample } from "./settings-parts";
import { IconBack, IconClose } from "./icons";
import { Mark } from "./ornament";
import { IS_APP } from "@/lib/target";

const FullScreenSetup = dynamic(() => import("./app-notify-ui").then((m) => m.FullScreenSetup), { ssr: false });
const AudioSetup = dynamic(() => import("./app-notify-ui").then((m) => m.AudioSetup), { ssr: false });
const PhoneHealth = dynamic(() => import("./phone-cards").then((m) => m.PhoneHealth), { ssr: false });

export type StepKey = "welcome" | "deeds" | "tone" | "place" | "channels" | "screen" | "audio" | "done";
export type Step = {
  key: StepKey;
  title: string;
  sub: string;
  /** How the step is listed on the welcome screen. Only these are counted: not the welcome, nor the closing summary. */
  label?: string;
  what?: string;
};
export type Epigraph = { ar: string; bn: string; citation: string } | null;

/** The Android app opens on this setup, and only after it on the app itself (see needsSetup). */
const STEPS: Step[] = [
  ...(IS_APP
    ? [
        {
          key: "welcome" as const,
          title: "শুরু করার আগে",
          sub: "কয়েকটি ধাপে ঠিক করে নিন কোন কোন বিষয়ে, কী দিয়ে, কখন আর কীভাবে মনে করাবো। সেটআপ শেষ হলেই পুরো অ্যাপ খুলবে।",
        },
      ]
    : []),
  {
    key: "deeds",
    title: "কোন কোন বিষয়ে মনে করাবো?",
    sub: "বেছে নিলে কয়েকটির নিচে ওয়াক্ত বা সময়ও ঠিক করা যায়। পরে যেকোনো সময় বদলানো যাবে।",
    label: "আমল",
    what: "কোন কোন বিষয়ে মনে করাবো, আর কখন",
  },
  {
    key: "tone",
    title: "কী দিয়ে মনে করাবো?",
    sub: "প্রতিটি রিমাইন্ডারে থাকবে কুরআনের আয়াত বা সহীহ/হাসান হাদিস, হুবহু ও রেফারেন্সসহ।",
    label: "রিমাইন্ডারের ধরন",
    what: "সতর্কবাণী, ফজিলত, নাকি সব ধরনের",
  },
  {
    key: "place",
    title: "আপনার এলাকা",
    sub: "নামাজের সময় এলাকা অনুযায়ী হিসাব হয়। লোকেশন শুধু এই হিসাবের কাজে লাগে।",
    label: "এলাকা",
    what: "নামাজের সময়ের হিসাবের জন্য",
  },
  {
    key: "channels",
    title: IS_APP ? "নোটিফিকেশন" : "কোথায় পৌঁছাবে?",
    sub: IS_APP ? "নির্দিষ্ট সময়ে এই ফোনে নোটিফিকেশন আসবে।" : "এই ডিভাইসে নোটিফিকেশন, ইমেইল, বা দুটোই।",
    label: "নোটিফিকেশন",
    what: "নির্দিষ্ট সময়ে এই ফোনে, ইন্টারনেট ছাড়াও",
  },
  ...(IS_APP
    ? [
        {
          key: "screen" as const,
          title: "পুরো স্ক্রিন জুড়ে রিমাইন্ডার",
          sub: `রিমাইন্ডারের সময় পেছনের সবকিছু ঝাপসা হয়ে আয়াত বা হাদিসটি পুরো স্ক্রিন জুড়ে আসবে। পড়ার জন্য ${bn(5)} সেকেন্ড, তারপর “বুঝেছি” চাপলে সরবে। সোয়াইপ, ব্যাক বা হোম চেপে সরানো যাবে না।`,
          label: "পুরো স্ক্রিন",
          what: "রিমাইন্ডার যেন এড়িয়ে যাওয়া না যায়",
        },
        {
          key: "audio" as const,
          title: "রিমাইন্ডারে অডিও",
          sub: "রিমাইন্ডার এলে আয়াতের তিলাওয়াত, আর বাংলা লেখাটি পড়ে শোনানো যাবে। যেটা চান চালু করুন, পরেও বদলাতে পারবেন।",
          label: "অডিও",
          what: "চাইলে তিলাওয়াত আর বাংলায় পড়ে শোনানো",
        },
      ]
    : []),
  // under its title: whether reminders reach the user, and the first ones to come (see Ready)
  { key: "done", title: "প্রস্তুত", sub: "" },
];

/** The steps the user goes through, as the welcome lists them and the progress bar counts them. */
export const COUNTED = STEPS.filter((x) => x.label);

/** Whether a step's choice is made: the steps after it need it. */
export function stepDone(key: StepKey, s: Pick<Settings, "deeds" | "place">): boolean {
  return key === "deeds" ? s.deeds.length > 0 : key === "place" ? Boolean(s.place) : true;
}

/** The progress bar's position (from 0) among the counted steps; the closing summary fills the bar. */
export function barPosition(steps: Pick<Step, "key" | "label">[], key: StepKey): number {
  const counted = steps.filter((x) => x.label);
  return key === "done" ? counted.length - 1 : counted.findIndex((x) => x.key === key);
}

/**
 * Where the setup opens: at the step it was left at this session (`kept`: after a reminder's page or
 * a reload), else at `first`; never past a step whose choice is missing.
 */
export function openingStep(steps: Pick<Step, "key">[], kept: string | null, first: number, s: Pick<Settings, "deeds" | "place">): number {
  const at = Math.max(first, kept === null ? -1 : steps.findIndex((x) => x.key === kept));
  const missing = steps.findIndex((x) => !stepDone(x.key, s));
  return missing < 0 ? at : Math.max(first, Math.min(at, missing));
}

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

/** The setup done before and opened again, from the settings: no welcome, a close button on every step, and nothing resumed. */
const isRerun = (s: AppState) => s.onboarded && !needsSetup(s);

/** The browser's notification permission (web); undefined where there is none. */
const browserPermission = () => (typeof Notification === "undefined" ? undefined : Notification.permission);

export function Onboarding({
  examples,
  epigraph,
}: {
  examples: Record<"warning" | "virtue", ToneExample | null>;
  epigraph: Epigraph;
}) {
  const app = useAppState();
  const router = useRouter();
  // read once, on the client: whether this is a re-run doesn't change while the setup is open
  const [rerun] = useState(() => typeof window !== "undefined" && isRerun(getAppState()));
  /** The first step shown: a re-run skips the welcome. */
  const first = rerun && STEPS[0].key === "welcome" ? 1 : 0;
  const [step, setStep] = useState(() =>
    typeof window === "undefined" ? 0 : openingStep(STEPS, rerun ? null : keptStep(), first, getAppState().settings),
  );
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

  const latest = useRef({ step, gated, first, leave });
  latest.current = { step, gated, first, leave };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  useEffect(() => {
    if (!rerun) keepStep(STEPS[step].key);
  }, [step, rerun]);

  // Android's back button goes one step back; on the first step it leaves the setup, or the app while the setup must be done
  useEffect(() => {
    if (!IS_APP) return;
    let handle: { remove: () => Promise<void> } | undefined;
    let gone = false;
    import("@capacitor/app")
      .then(async ({ App }) => {
        const h = await App.addListener("backButton", ({ canGoBack: back }) => {
          const { step: at, gated: locked, first: start, leave: out } = latest.current;
          if (at > start) setStep(at - 1);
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

  // the deed step's line, once the place is known (a re-run): what the chosen deeds bring a day (settings-parts.tsx deedCostLine)
  const settings = app?.settings;
  const costLine = useMemo(
    () => (app && settings?.deeds.length && settings.place ? deedCostLine(settings, app, new Date()) : null),
    [settings, app?.overlay, app?.screen], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!app) return <div className="min-h-dvh" aria-busy />;
  const s = app.settings;
  const current = STEPS[step];
  const position = barPosition(STEPS, current.key);
  const canNext = stepDone(current.key, s);
  const delivery = deliveryState(app, IS_APP, IS_APP ? undefined : browserPermission());
  // nothing reaches the user yet: the notification card's own button stays the only primary one
  const skip = current.key === "channels" && delivery === "off";
  const hint: { text: string; warn?: boolean } | null =
    current.key === "welcome"
      ? { text: `${bn(COUNTED.length)}টি ধাপ` }
      : current.key === "deeds"
        ? { text: s.deeds.length ? (costLine ?? `${bn(s.deeds.length)}টি আমল বাছাই করা হয়েছে`) : "অন্তত একটি বেছে নিন" }
        : current.key === "place" && !s.place
          ? { text: "এলাকা বেছে নিন" }
          : skip
            ? { text: IS_APP ? "চালু না করলে রিমাইন্ডার আসবে না" : "কোনোটি চালু না করলে রিমাইন্ডার পৌঁছাবে না", warn: true }
            : current.key === "channels" && delivery === "pending-email"
              ? { text: "ইমেইলে পাঠানো লিংকে ক্লিক করুন" }
              : null;

  const back = () => (step > first ? setStep(step - 1) : leave());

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
    <div className="mx-auto flex min-h-[calc(100dvh-3.5rem)] max-w-xl flex-col px-4 sm:px-6">
      {current.key !== "welcome" && (
        <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-4 bg-paper/90 px-4 pt-3 pb-2 backdrop-blur sm:-mx-6 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={back}
              className="-ml-1 grid size-11 shrink-0 place-items-center rounded-full hover:bg-paper-sunk"
              aria-label={step > first ? "আগের ধাপ" : "ফিরে যান"}
            >
              <IconBack size={20} />
            </button>
            <ol className="flex flex-1 gap-1.5" aria-label={current.key === "done" ? "সব ধাপ শেষ" : `ধাপ ${bn(position + 1)} / ${bn(COUNTED.length)}`}>
              {COUNTED.map((x, i) => (
                <li key={x.key} className={`h-1 flex-1 rounded-full transition-colors ${i <= position ? "bg-green" : "bg-rule"}`} />
              ))}
            </ol>
            <span className="w-10 text-right text-[0.8rem] text-ink-3 tabular-nums" aria-hidden>
              {current.key !== "done" && `${bn(position + 1)}/${bn(COUNTED.length)}`}
            </span>
            {rerun && (
              <button
                type="button"
                onClick={() => leave()}
                className="-mr-1 grid size-11 shrink-0 place-items-center rounded-full hover:bg-paper-sunk"
                aria-label="সেটআপ বন্ধ করুন"
              >
                <IconClose size={20} />
              </button>
            )}
          </div>
        </div>
      )}

      <div key={current.key} className={`rise flex-1 pb-32 ${current.key === "welcome" ? "pt-8" : "pt-4"}`}>
        {current.key === "welcome" && epigraph && (
          <figure className="mb-9 border-y border-rule py-6 text-center">
            <p className="ar-quran !text-center !text-[1.75rem]" lang="ar">
              {epigraph.ar}
            </p>
            <blockquote className="bn-text mt-1 text-ink-2">“{epigraph.bn}”</blockquote>
            <figcaption className="eyebrow mt-2">{epigraph.citation}</figcaption>
          </figure>
        )}
        <h1 className="display text-[1.75rem] leading-snug text-ink">{current.title}</h1>
        {current.sub && <p className="mt-2 mb-7 text-[0.98rem] leading-7 text-ink-2">{current.sub}</p>}

        {current.key === "welcome" && (
          <ol className="leaf divide-y divide-rule !shadow-none">
            {COUNTED.map((x, i) => (
              <li key={x.key} className="flex items-start gap-4 px-4 py-3.5">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-green-wash text-[0.85rem] font-semibold text-green">
                  {bn(i + 1)}
                </span>
                <span>
                  <span className="block font-semibold text-ink">{x.label}</span>
                  <span className="text-[0.86rem] text-ink-3">{x.what}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
        {current.key === "deeds" && <DeedPicker settings={s} />}
        {current.key === "tone" && <TonePicker tone={s.tone} examples={examples} />}
        {current.key === "place" && <PlacePicker settings={s} />}
        {current.key === "channels" && <Channels app={app} fullScreen={false} />}
        {current.key === "screen" && <FullScreenSetup audio={false} />}
        {current.key === "audio" && <AudioSetup />}
        {current.key === "done" && (
          <Ready
            app={app}
            delivery={delivery}
            onEnable={() => {
              const at = STEPS.findIndex((x) => x.key === "channels");
              if (at >= 0) setStep(at);
            }}
          />
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <span className={`text-[0.85rem] ${hint?.warn ? "text-madder" : "text-ink-3"}`}>{hint?.text}</span>
          {current.key === "done" ? (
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
              {skip ? "এখন নয়" : current.key === "welcome" ? "শুরু করুন" : "পরের ধাপ"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The closing summary: first whether the reminders will reach the user (and, in the app, anything on
 * the phone that would keep them from coming on time: PhoneHealth, shown only then), then the first
 * of them, the rest of today's or those of the first day that has any (a weekly, monthly or
 * Ramadan-only deed's can be days or months away).
 */
function Ready({ app, delivery, onEnable }: { app: AppState; delivery: Delivery; onEnable: () => void }) {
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
  const tz = s.place?.tz ?? "UTC";
  const heading = firstRemindersHeading(first, tz);

  return (
    <div className="mt-5 space-y-6">
      {delivery !== "on" && (
        <div className="rounded-xl bg-madder-wash px-4 py-3 text-[0.9rem] leading-6 text-madder">
          <p>
            {delivery === "pending-email"
              ? "ইমেইল যাচাই বাকি। ইনবক্স (বা স্প্যাম) থেকে লিংকে ক্লিক না করা পর্যন্ত রিমাইন্ডার পৌঁছাবে না।"
              : IS_APP
                ? "নোটিফিকেশন চালু নেই, তাই রিমাইন্ডার আসবে না।"
                : "নোটিফিকেশন বা ইমেইল চালু নেই, তাই রিমাইন্ডার পৌঁছাবে না।"}
          </p>
          {delivery === "off" && (
            <button type="button" className="btn btn-quiet mt-3 !border-madder/40 !text-madder" onClick={onEnable}>
              চালু করুন
            </button>
          )}
        </div>
      )}
      {IS_APP && delivery === "on" && <PhoneHealth setup />}
      {first.items.length ? (
        <div>
          <p className="mb-3 text-[0.98rem] leading-7 text-ink-2">{heading}</p>
          <ol className="leaf divide-y divide-rule !shadow-none">
            {first.items.map((o) => {
              const title = reminderTitle(o);
              const deed = deedOf(o.deedId)?.title;
              // as on the home screen: a follow-up comes only for a prayer left unticked
              const sub = o.kind === "followup" ? "আদায় করে টিক না দিলে" : deed && deed !== title ? deed : null;
              return (
                <li key={o.slot} className="flex items-center gap-4 px-4 py-3">
                  <span className="w-24 shrink-0 text-[0.88rem] text-ink-3 tabular-nums">{bnClock(o.at, tz)}</span>
                  <span>
                    <span className="block font-medium text-ink">{title}</span>
                    {sub && <span className="text-[0.82rem] text-ink-3">{sub}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <p className="sunk p-4 text-[0.92rem] text-ink-3">{heading}</p>
      )}
      <div className="flex items-center gap-3 text-ink-3">
        <Mark size={18} className="text-gold" />
        <p className="text-[0.88rem]">প্রতিটি উদ্ধৃতি কুরআন বা হাদিসের মূল পাঠ থেকে, রেফারেন্সসহ।</p>
      </div>
    </div>
  );
}
