"use client";

/**
 * "সব ঠিক আছে কি না": the setup's last screen (onboarding.tsx) and the page /status, opened from আমল at any
 * time. Each thing the reminders depend on (lib/status.ts), read from the phone or the server, in plain
 * words with the button that sets it right; then "পরিবারকে পাঠান", the same as plain text for someone in the
 * family to look at. Read again on every return to the app (a phone setting may have been changed there).
 */
import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { needsSetup, syncProfile, update, useAppState, type AppState } from "@/lib/store";
import { IS_APP } from "@/lib/target";
import { bn } from "@/lib/bn";
import {
  CHECKING,
  phoneChecks,
  placeCheck,
  remindersCheck,
  statusText,
  webChecks,
  type Check,
  type Fix,
  type PhoneFacts,
  type PhoneWants,
  type ReminderFacts,
  type WebFacts,
} from "@/lib/status";
import { deliveryState, firstReminders, type Delivery } from "@/lib/delivery";
import { DAYS_AHEAD, screenChoice } from "@/lib/notify-plan";
import { alarmPrefs } from "@/lib/wake-plan";
import { listenPrefs } from "@/lib/listen-plan";
import { PUSH_MESSAGES, enablePush } from "@/lib/push";
import { sourceLine } from "./area-settings";
import { IconCheck, IconShare } from "./icons";

// the phone's own parts load only in the app, as the settings' do
const KeepRunning = dynamic(() => import("./phone-cards").then((m) => m.KeepRunning), { ssr: false });
const overlay = () => import("@/lib/overlay");
const care = () => import("@/lib/phone-care");

/** A step of the setup a fix leads to (the setup's own screens; elsewhere the matching part of আমল). */
export type SetupPart = "place" | "deeds" | "delivery";

const SUB = "btn btn-quiet !px-3.5";
const SUB_WARN = `${SUB} !border-madder/40 !text-madder`;

/** Where a fix that is a choice leads outside the setup. */
const AMAL: Partial<Record<Fix, string>> = { place: "/amal#location", deeds: "/amal#deeds", email: "/amal#channels" };
const PART: Partial<Record<Fix, SetupPart>> = { place: "place", deeds: "deeds", email: "delivery" };

const LABEL: Record<Exclude<Fix, "keepRunning" | "voice">, string> = {
  notifyAsk: "চালু করুন",
  notifySettings: "ফোনের সেটিংস খুলুন",
  exact: "অনুমতি দিন",
  fullScreen: "চালু করুন",
  overlay: "চালু করুন",
  media: "ভলিউম বাড়ান",
  alarmSettings: "অ্যালার্মের নোটিফিকেশন চালু করুন",
  alarmVolume: "অ্যালার্মের ভলিউম বাড়ান",
  push: "চালু করুন",
  email: "ইমেইল ঠিক করুন",
  server: "আবার পাঠান",
  place: "এলাকা বেছে নিন",
  deeds: "আমল বেছে নিন",
};

/** What to do by hand when a settings page couldn't be opened. */
const BY_HAND: Partial<Record<Fix, string>> = {
  notifySettings: "সেটিংস খোলা যায়নি। ফোনের Settings → Apps → তাযকিরাহ → Notifications থেকে চালু করুন।",
  alarmSettings: "সেটিংস খোলা যায়নি। ফোনের Settings → Apps → তাযকিরাহ → Notifications থেকে চালু করুন।",
  overlay: "সেটিংস খোলা যায়নি। ফোনের Settings-এ “Display over other apps” খুঁজে তাযকিরাহর জন্য চালু করুন।",
  fullScreen: "সেটিংস খোলা যায়নি। ফোনের Settings-এ “Full screen notifications” খুঁজে তাযকিরাহর জন্য চালু করুন।",
  voice: "ফোনের সেটিংসে “Text-to-speech” খুলে দেখুন।",
};

/** Whether a settings page opened (a plugin error counts as not). */
const opened = (p: Promise<{ opened?: boolean } | undefined>) => p.then((r) => r?.opened !== false, () => false);

const UNREAD: PhoneFacts = { display: undefined, exact: undefined, screen: undefined, health: undefined, volumes: undefined, voice: undefined };

/** Runs `read` now and on every return to the app or the tab. */
function useOnVisible(read: () => void) {
  useEffect(() => {
    read();
    const onVisible = () => document.visibilityState === "visible" && read();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [read]);
}

/** What the phone reports (the Android app only): each part as it comes, so the rows fill in one by one. */
function usePhoneFacts(on: boolean): [PhoneFacts, () => void] {
  const [facts, setFacts] = useState<PhoneFacts>(UNREAD);
  const read = useCallback(() => {
    if (!on) return;
    const set = (patch: Partial<PhoneFacts>) => setFacts((f) => ({ ...f, ...patch }));
    void import("@/lib/local-notify")
      .then((m) => m.permissionState())
      .then(
        (p) => set({ display: p.display, exact: p.exact === "granted" }),
        () => set({ display: null, exact: null }),
      );
    void overlay()
      .then((m) => m.overlayStatus())
      .then(
        (st) => set({ screen: st.available ? { fullScreen: st.fullScreen, overlay: st.overlay } : null }),
        () => set({ screen: null }),
      );
    void care()
      .then((m) => m.phoneHealth())
      .then(
        (health) => set({ health }),
        () => set({ health: null }),
      );
    void import("@/lib/recitation-native")
      .then((m) => Promise.all([m.volumes(), m.voiceStatus()]))
      .then(
        ([volumes, voice]) => set({ volumes, voice }),
        () => set({ volumes: null, voice: null }),
      );
  }, [on]);
  useOnVisible(read);
  return [facts, read];
}

/** The reminders the phone holds (the app, once they are arranged): how many and the next; null when it can't tell. */
function useHeld(on: boolean): { count: number; next: Date | null } | null | undefined {
  const [held, setHeld] = useState<{ count: number; next: Date | null } | null | undefined>(undefined);
  useEffect(() => {
    if (!on) return;
    let live = true;
    let off = () => {};
    const read = () =>
      void import("@/lib/local-notify")
        .then(async (m) => {
          const [info, next] = await Promise.all([m.scheduleInfo(), m.upcoming(1)]);
          if (live) setHeld({ count: info.count, next: next[0]?.at ?? null });
        })
        .catch(() => live && setHeld(null));
    read();
    // after every arrangement (a change of the settings is arranged a moment later)
    void import("@/lib/local-notify").then((m) => {
      if (live) off = m.onScheduleChange(read);
    });
    return () => {
      live = false;
      off();
    };
  }, [on]);
  return held;
}

/** The website: the server's copy of this device's profile, sent again first so it is the latest. */
function useServer(on: boolean, id: string): [WebFacts["server"], (force?: boolean) => Promise<void>] {
  const [server, setServer] = useState<WebFacts["server"]>(undefined);
  const read = useCallback(
    async (force = false) => {
      if (!on) return;
      setServer(undefined);
      await syncProfile(force).catch(() => false);
      try {
        const r = await fetch(`/api/profile?id=${encodeURIComponent(id)}`);
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as { exists?: boolean; devices?: number; email?: string | null; emailStatus?: AppState["emailStatus"] };
        setServer({ exists: d.exists === true, devices: typeof d.devices === "number" ? d.devices : 0 });
        // the email's state is the server's (its link may have been opened in the mail app meanwhile)
        if (d.exists) update((s) => ({ ...s, email: d.email ?? s.email, emailStatus: d.emailStatus ?? s.emailStatus }));
      } catch {
        setServer(null);
      }
    },
    [on, id],
  );
  useEffect(() => {
    void read();
  }, [read]);
  return [server, read];
}

/** The browser's notification permission, read again on coming back to the tab. */
function usePermission(): NotificationPermission | undefined {
  const [permission, setPermission] = useState<NotificationPermission | undefined>(undefined);
  const read = useCallback(() => setPermission(typeof Notification === "undefined" ? undefined : Notification.permission), []);
  useOnVisible(read);
  return permission;
}

/** What the user has chosen that the phone must allow. */
export function phoneWants(app: AppState): PhoneWants {
  const alarm = alarmPrefs(app.alarm);
  // the prayer's name said first, or only it (phone-cards.tsx titleOn)
  const spoken = app.sayTitle === "first" || app.sayTitle === "only";
  return {
    fullScreen: screenChoice(app) !== "off",
    audio: app.recite === true || app.speak === true || spoken,
    alarms: alarm.fajr.on || alarm.sehri.on,
    voice: app.speak === true || spoken || listenPrefs(app.listen).meaning,
    makerOpened: app.makerOpened === true,
  };
}

/**
 * The checks, each with its fix. `setup`: the setup's last screen, whose choices are set on its own screens
 * (`onGo`); elsewhere they lead to আমল.
 */
export function StatusChecks({ setup = false, onGo }: { setup?: boolean; onGo?: (part: SetupPart) => void }) {
  const app = useAppState();
  const gated = app !== null && needsSetup(app);
  const [phone, readPhone] = usePhoneFacts(IS_APP);
  // before the setup is done, the app arranges nothing: the first day's reminders are worked out instead
  const held = useHeld(IS_APP && app !== null && !gated);
  const permission = usePermission();
  const [server, readServer] = useServer(!IS_APP && app?.onboarded === true, app?.id ?? "");
  // a request for the notification permission came back without it: Android shows its dialog no more
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState<Fix | null>(null);
  const [hint, setHint] = useState<{ fix: Fix; text: string } | null>(null);
  const [now] = useState(() => new Date());

  const settings = app?.settings;
  const tracks = app?.tracks;
  const worked = !IS_APP || gated || held === null;
  const first = useMemo(() => (settings && worked ? firstReminders(settings, tracks, now) : null), [settings, tracks, now, worked]);

  if (!app || !settings) return <div className="min-h-40" aria-busy />;
  const s = settings;
  const tz = s.place?.tz;

  const display = refused && phone.display !== "granted" && phone.display !== undefined && phone.display !== null ? "denied" : phone.display;
  // whether anything carries the reminders: in the app the phone's notifications (undefined until read; when the
  // phone can't tell, app.push, which follows them), on the website this browser's notifications or the email
  const shows = display === undefined ? undefined : display === null ? null : display === "granted";
  const delivery: Delivery | undefined = IS_APP ? (shows === undefined ? undefined : shows === null ? deliveryState(app, true) : shows ? "on" : "off") : deliveryState(app, false, permission);
  const reminders: ReminderFacts =
    IS_APP && !worked
      ? { held: held ?? undefined, days: DAYS_AHEAD, notifications: shows }
      : { first: first ?? { offset: -1, items: [] }, delivery, app: IS_APP };
  const checks: Check[] = [
    ...(IS_APP
      ? phoneChecks({ ...phone, display }, phoneWants(app))
      : webChecks({ push: app.push, permission, emailStatus: app.emailStatus, onboarded: app.onboarded, server })),
    remindersCheck(reminders, { deeds: s.deeds.length, place: Boolean(s.place) }, tz),
    placeCheck(s.place, sourceLine(s)),
  ];
  const bad = checks.filter((c) => c.ok === false).length;
  const reading = checks.some((c) => c.line === CHECKING);

  const act = async (fix: Fix) => {
    setHint(null);
    setBusy(fix);
    const say = (text: string) => setHint({ fix, text });
    try {
      switch (fix) {
        case "notifyAsk": {
          const m = await import("@/lib/local-notify");
          if (!(await m.requestNotifications().catch(() => false))) setRefused(true);
          break;
        }
        case "notifySettings":
          if (!(await opened(overlay().then((m) => m.ReminderOverlay.openNotificationSettings())))) say(BY_HAND.notifySettings!);
          break;
        case "exact":
          await import("@/lib/local-notify").then((m) => m.openExactAlarmSettings());
          break;
        case "fullScreen":
          if (!(await opened(overlay().then((m) => m.ReminderOverlay.openFullScreenSettings())))) say(BY_HAND.fullScreen!);
          break;
        case "overlay":
          if (!(await opened(overlay().then((m) => m.ReminderOverlay.openOverlaySettings())))) say(BY_HAND.overlay!);
          break;
        case "alarmSettings":
          if (!(await opened(care().then((m) => m.openAlarmSettings())))) say(BY_HAND.alarmSettings!);
          break;
        case "media":
        case "alarmVolume":
          await import("@/lib/recitation-native").then((m) => m.raiseVolume(fix === "media" ? "music" : "alarm"));
          break;
        case "voice":
          if (!(await import("@/lib/recitation-native").then((m) => m.installBengaliVoice()).catch(() => false))) say(BY_HAND.voice!);
          break;
        case "push": {
          if (!(await syncProfile(true))) {
            say("সার্ভারে পৌঁছানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।");
            break;
          }
          const r = await enablePush(app.id);
          if (r === "granted") update((st) => ({ ...st, push: true }));
          else say(PUSH_MESSAGES[r]);
          if (app.onboarded) await readServer();
          break;
        }
        case "server":
          await readServer(true);
          break;
        default: {
          const part = PART[fix];
          if (part) onGo?.(part);
        }
      }
    } finally {
      setBusy(null);
      // what changed is read again (pages opened on the phone are read on coming back)
      readPhone();
    }
  };

  const fixes = (c: Check) => {
    const list = c.fix ?? [];
    if (!list.length) return null;
    const style = c.ok === false ? SUB_WARN : SUB;
    return (
      <>
        {list.includes("keepRunning") && phone.health && (
          <div className="mt-1 text-[0.95rem] leading-6 text-ink-2">
            <KeepRunning h={phone.health} />
          </div>
        )}
        <div className="mt-2.5 flex flex-wrap gap-2">
          {list
            .filter((f) => f !== "keepRunning")
            .map((f) => {
              const label = f === "voice" ? (phone.voice?.google === false ? "Speech Services খুলুন" : "বাংলা কণ্ঠ ডাউনলোড করুন") : LABEL[f];
              const to = AMAL[f];
              // the row's name read with the button: several rows have a "চালু করুন"
              if (to && !(setup && onGo)) {
                return (
                  <Link key={f} href={to} className={style} aria-describedby={`check-${c.id}`}>
                    {label}
                  </Link>
                );
              }
              return (
                <button key={f} type="button" className={style} onClick={() => void act(f)} disabled={busy !== null} aria-describedby={`check-${c.id}`}>
                  {label}
                </button>
              );
            })}
        </div>
        {hint && list.includes(hint.fix) && <p className="mt-2 text-[0.95rem] leading-6 text-ink-2">{hint.text}</p>}
      </>
    );
  };

  return (
    <div className="space-y-5">
      <p
        role="status"
        className={`rounded-xl px-4 py-3 text-[1rem] leading-7 ${bad ? "bg-madder-wash text-madder" : reading ? "bg-paper-sunk text-ink-2" : "bg-green-wash text-green"}`}
      >
        {bad ? `${bn(bad)}টি বিষয় ঠিক করা দরকার; নিচে দেখুন।` : reading ? CHECKING : "সব ঠিক আছে।"}
      </p>
      <ul className="leaf divide-y divide-rule !shadow-none">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-3 gutter py-4">
            <Mark ok={c.ok} />
            <div className="min-w-0 flex-1">
              <p id={`check-${c.id}`} className="font-medium text-ink">
                {c.label}
                <span className="sr-only">{c.ok === true ? ": ঠিক আছে" : c.ok === false ? ": ঠিক করা দরকার" : ""}</span>
              </p>
              <p className={`text-[0.95rem] leading-6 ${c.ok === false ? "text-madder" : "text-ink-3"}`}>{c.line}</p>
              {fixes(c)}
            </div>
          </li>
        ))}
      </ul>
      <ShareStatus checks={checks} tz={tz} />
    </div>
  );
}

/** A row's mark: a green tick when fine, a madder ring when to be set right, a grey ring otherwise (its words say which). */
function Mark({ ok }: { ok: boolean | null }) {
  return (
    <span
      aria-hidden
      className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${
        ok === true ? "bg-green text-on-green" : ok === false ? "border-2 border-madder" : "border-[1.5px] border-ink-3"
      }`}
    >
      {ok === true && <IconCheck size={13} />}
    </span>
  );
}

/**
 * "পরিবারকে পাঠান": the rows as plain text (statusText: no coordinates, email, deed or reminder text), through
 * the phone's share sheet (IMO, WhatsApp, SMS…), the browser's, or copied where there is none. What is sent
 * can be read first.
 */
function ShareStatus({ checks, tz }: { checks: Check[]; tz?: string }) {
  const [note, setNote] = useState<string | null>(null);
  const text = statusText(checks, new Date(), tz);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setNote("কপি হয়েছে; এখন যেকোনো মেসেজে পেস্ট করে পাঠান।");
    } catch {
      setNote("পাঠানো যায়নি। নিচের লেখাটি দেখে লিখে পাঠান।");
    }
  };
  const share = async () => {
    setNote(null);
    if (IS_APP) {
      try {
        const { Share } = await import("@capacitor/share");
        await Share.share({ text, dialogTitle: "পরিবারকে পাঠান" });
      } catch (e) {
        // closing the sheet rejects too ("Share canceled"); copy only when there was no sheet
        if (!/cancel|in progress/i.test(e instanceof Error ? e.message : String(e))) await copy();
      }
      return;
    }
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text });
      } catch (e) {
        if (!(e instanceof Error && e.name === "AbortError")) await copy();
      }
      return;
    }
    await copy();
  };
  return (
    <div>
      <button type="button" className="btn btn-quiet" onClick={() => void share()}>
        <IconShare size={18} /> পরিবারকে পাঠান
      </button>
      {note && (
        <p className="mt-2 text-[0.95rem] leading-6 text-ink-2" role="status">
          {note}
        </p>
      )}
      <details className="mt-2">
        <summary className="inline-flex min-h-12 cursor-pointer items-center text-[0.95rem] font-medium text-green underline underline-offset-2">
          কী পাঠানো হবে দেখুন
        </summary>
        <p className="sunk mt-1 p-4 text-[0.95rem] leading-6 whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">{text}</p>
      </details>
    </div>
  );
}

/** The page /status: the checks under their title; before the setup, the way to it. */
export function StatusPage() {
  const app = useAppState();
  const [restored, setRestored] = useState(false);
  // the flag is taken once: in development React runs this effect twice, and the second run found it gone
  const took = useRef<boolean | null>(null);
  useEffect(() => {
    if (took.current === null) took.current = takeRestored();
    setRestored(took.current);
  }, []);
  if (!app) return <div className="min-h-dvh" aria-busy />;
  if (!app.onboarded) {
    return (
      <div className="mx-auto max-w-xl gutter py-16 text-center">
        <h1 className="display text-[1.8rem]">এখনো সেটআপ করা হয়নি</h1>
        <p className="mt-3 text-ink-2">কয়েকটি ধাপে এলাকা, আমল আর নোটিফিকেশন ঠিক করে নিন।</p>
        <Link href="/start" className="btn btn-primary mt-8 px-8">
          শুরু করুন
        </Link>
      </div>
    );
  }
  return (
    <div className="rise mx-auto max-w-2xl gutter pt-8 pb-10 sm:px-6">
      <h1 className="display text-[2rem] text-ink">সব ঠিক আছে কি না</h1>
      {restored && <p className="mt-4 rounded-xl bg-green-wash px-4 py-3 text-[0.95rem] leading-6 text-green">ব্যাকআপ থেকে ফেরত আনা হয়েছে।</p>}
      <div className="mt-5">
        <StatusChecks />
      </div>
    </div>
  );
}

/** Set by a restore (backup-ui.tsx) just before it opens this page: the page says so, once. */
export const RESTORED_KEY = "tz:restored";

function takeRestored(): boolean {
  try {
    const v = sessionStorage.getItem(RESTORED_KEY) === "1";
    sessionStorage.removeItem(RESTORED_KEY);
    return v;
  } catch {
    return false;
  }
}
