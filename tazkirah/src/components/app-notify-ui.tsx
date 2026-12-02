"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PermissionState } from "@capacitor/core";
import { needsSetup, update, useAppState } from "@/lib/store";
import type { Settings } from "@/lib/settings";
import { bn, bnClock } from "@/lib/bn";
import { zoneFormat } from "@/lib/time";
import {
  onScheduleChange,
  openExactAlarmSettings,
  permissionState,
  requestNotifications,
  reschedule,
  scheduleInfo,
  sendTest,
  upcoming,
  type TestResult,
} from "@/lib/local-notify";
import { DAYS_AHEAD, TEST_SECONDS } from "@/lib/notify-plan";
import { ReminderOverlay, overlayStatus, type OverlayStatus } from "@/lib/overlay";
import { IconBell, IconCheck, IconScreen, IconSound } from "./icons";
import { ScreenChoiceChips, screenChoice } from "./screen-choice";
import { AlarmCard, AudioExtras, PhoneHealth, QuietCard, titleOn, VolumeCheck } from "./phone-cards";
import { phoneHealth } from "@/lib/phone-care";

type Perm = { display: PermissionState; exact: string };
type Held = { count: number; until: Date | null };

/** The one style of every action that opens a phone setting other than the notification permission itself. */
const SUB = "btn btn-quiet !px-3.5 !text-[0.88rem]";

/** What to do by hand when a settings page couldn't be opened (the phone has none of the pages tried). */
const BY_HAND = {
  notifications: "সেটিংস খোলা যায়নি। ফোনের Settings → Apps → তাযকিরাহ → Notifications থেকে চালু করুন।",
  overlay: "সেটিংস খোলা যায়নি। ফোনের Settings-এ “Display over other apps” খুঁজে তাযকিরাহর জন্য চালু করুন।",
  fullScreen: "সেটিংস খোলা যায়নি। ফোনের Settings-এ “Full screen notifications” খুঁজে তাযকিরাহর জন্য চালু করুন।",
  app: "সেটিংস খোলা যায়নি। ফোনের Settings → Apps → তাযকিরাহ খুলুন।",
} as const;

/** Whether a settings page opened (a plugin error counts as not). */
const opened = (p: Promise<{ opened?: boolean } | undefined>) => p.then((r) => r?.opened !== false, () => false);

/** "৩১ জানুয়ারি", the day where the user lives. */
const dayMonth = (d: Date, tz?: string) => bn(zoneFormat("bn-BD", tz, { day: "numeric", month: "long" }).format(d));

/** What the notification card knows. */
export type CardState = {
  /** the live permission, with the reminder channel turned off counting as "denied"; null until read */
  display: PermissionState | null;
  /** a request for it has just come back without it */
  refused: boolean;
  /** the setup isn't finished, so nothing is arranged yet (contract C8) */
  gated: boolean;
  deeds: number;
  place: boolean;
  /** what the phone holds; null until read */
  held: Held | null;
  /** a change has been made and the reminders arranged for it haven't come back yet */
  waiting: boolean;
};

/**
 * The card's state and its line: "ask" offers the permission dialog, "blocked" the phone's settings
 * (Android shows the dialog no more, or the reminder channel is off), "on" says what the phone holds.
 */
export function notifyStatus(c: CardState, tz?: string): { state: "loading" | "ask" | "blocked" | "on"; text: string } {
  if (c.display === null) return { state: "loading", text: "…" };
  if (c.display !== "granted") {
    return c.display === "denied" || c.refused
      ? { state: "blocked", text: "নোটিফিকেশন বন্ধ আছে, তাই কোনো রিমাইন্ডার আসবে না। ফোনের সেটিংসে তাযকিরাহর নোটিফিকেশন চালু করে এখানে ফিরে আসুন।" }
      : { state: "ask", text: "নামাজের ওয়াক্তে ও বেছে নেওয়া সময়ে লক স্ক্রিনে আসবে। ইন্টারনেট লাগে না।" };
  }
  if (c.gated) return { state: "on", text: "চালু আছে। সেটআপ শেষ হলেই রিমাইন্ডার আসা শুরু হবে।" };
  if (!c.deeds || !c.place) {
    const what = !c.deeds && !c.place ? "আমল ও এলাকা" : !c.deeds ? "অন্তত একটি আমল" : "এলাকা";
    return { state: "on", text: `চালু আছে। ${what} বেছে নিলে রিমাইন্ডার সাজানো হবে।` };
  }
  if (!c.held) return { state: "on", text: "চালু আছে।" };
  if (c.held.count > 0) {
    const until = c.held.until ? `, ${dayMonth(c.held.until, tz)} পর্যন্ত` : "";
    return {
      state: "on",
      text: `চালু আছে। ${bn(c.held.count)}টি রিমাইন্ডার ফোনে সাজানো আছে${until}। ইন্টারনেট ছাড়াও আসবে; অ্যাপ খুললে আরও সামনের রিমাইন্ডার যোগ হয়।`,
    };
  }
  return c.waiting
    ? { state: "on", text: "চালু আছে। রিমাইন্ডার সাজানো হচ্ছে…" }
    : { state: "on", text: `চালু আছে, তবে সামনের ${bn(DAYS_AHEAD)} দিনে বেছে নেওয়া আমলের কোনো রিমাইন্ডার নেই।` };
}

/** Why a test didn't go (sendTest's reason). In the setup, the notification permission is the step before. */
export function reasonNote(reason: TestResult["reason"], setup = false): string {
  if (reason === "no-deeds") return "আগে অন্তত একটি আমল বেছে নিন।";
  if (reason === "permission") return setup ? "আগের ধাপে নোটিফিকেশন চালু করুন, তারপর দেখুন।" : "আগে নোটিফিকেশন চালু করুন।";
  return "পাঠানো যায়নি, আবার চেষ্টা করুন।";
}

/** What to expect from the sample reminder, by how the phone will show it. */
export function sampleNote(r: TestResult, st: Pick<OverlayStatus, "overlay" | "fullScreen">, setup = false): string {
  if (!r.sent) return reasonNote(r.reason, setup);
  const after = `${bn(TEST_SECONDS)} সেকেন্ড পরে`;
  if (!r.overlay) return `${after} একটি নমুনা রিমাইন্ডার আসবে।`;
  if (st.overlay) return `${after} পুরো স্ক্রিনে আসবে। চাইলে এর মধ্যে অন্য অ্যাপে যান বা ফোন লক করুন।`;
  if (st.fullScreen) return `${after} আসবে। এখনই ফোন লক করুন, তাহলে পুরো স্ক্রিনে দেখবেন।`;
  // Android 14+ with full-screen notifications turned off: a notification at the top only
  return `${after} একটি নোটিফিকেশন আসবে।`;
}

/** What to expect from the audio card's sample. */
export function listenNote(r: TestResult, setup = false): string {
  if (!r.sent) return reasonNote(r.reason, setup);
  return r.recite
    ? `${bn(TEST_SECONDS)} সেকেন্ড পরে একটি রিমাইন্ডার আসবে, সাথে অডিও। ফোন সাইলেন্ট বা ভাইব্রেটে থাকলে বাজবে না।`
    : `${bn(TEST_SECONDS)} সেকেন্ড পরে একটি রিমাইন্ডার আসবে; এর কোনো অডিও চালু নেই।`;
}

/** Whether the phone shows the reminders (null until known), read again on coming back to the app. */
function useNotificationsOn(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    const check = () =>
      void permissionState().then(
        (p) => setOn(p.display === "granted"),
        () => setOn(false),
      );
    check();
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  return on;
}

/** Notification setup inside the Android app (replaces web push + email). `fullScreen={false}`: only the permission (the setup's step). */
export default function AppNotifications({ fullScreen = true }: { fullScreen?: boolean }) {
  const app = useAppState();
  const [perm, setPerm] = useState<Perm | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  // the reminders have been arranged once more from here, since the phone held none (see below)
  const [healed, setHealed] = useState(false);

  const readPerm = useCallback(
    () =>
      permissionState().then(
        (p) => {
          setPerm(p);
          if (p.display === "granted") setRefused(false);
        },
        () => {},
      ),
    [],
  );
  // `settled`: read after reminders were arranged, so a change waited for has come through
  const readHeld = useCallback((settled = false) => {
    const done = () => settled && setWaiting(false);
    return scheduleInfo().then(
      (h) => {
        setHeld(h);
        done();
      },
      done,
    );
  }, []);

  useEffect(() => {
    void readPerm();
    void readHeld();
    // after every arrangement, whoever made it (a change here, a tick, coming back to the app)
    const off = onScheduleChange(() => void readHeld(true));
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void readPerm();
      void readHeld();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [readPerm, readHeld]);

  // a change of the settings is arranged a moment later (store.ts → local-notify.ts): until then the count is the old one
  const settings = app?.settings;
  const seen = useRef<Settings | undefined>(undefined);
  useEffect(() => {
    if (!settings) return;
    const before = seen.current;
    seen.current = settings;
    if (!before || before === settings) return;
    setWaiting(true);
    const t = setTimeout(() => setWaiting(false), 15_000);
    return () => clearTimeout(t);
  }, [settings]);

  const granted = perm?.display === "granted";
  const gated = !app || needsSetup(app);
  const ready = Boolean(app?.settings.deeds.length && app.settings.place);

  // the permission is there and so are deeds and a place, yet the phone holds nothing (just allowed in the
  // phone's settings, say, or a run that failed): arrange them once more, once; until then it says so
  useEffect(() => {
    if (!granted || gated || !ready || !held || held.count > 0 || waiting || healed) return;
    setHealed(true);
    setWaiting(true);
    void reschedule()
      .catch(() => 0)
      .finally(() => void readHeld(true));
  }, [granted, gated, ready, held, waiting, healed, readHeld]);

  const enable = async () => {
    setBusy(true);
    setHint(null);
    const ok = await requestNotifications().catch(() => false);
    if (!ok) setRefused(true);
    await readPerm();
    setBusy(false);
  };

  const openSettings = async () => {
    setHint(null);
    if (!(await opened(ReminderOverlay.openNotificationSettings()))) setHint(BY_HAND.notifications);
  };

  const status = notifyStatus(
    {
      display: perm?.display ?? null,
      refused,
      gated,
      deeds: app?.settings.deeds.length ?? 0,
      place: Boolean(app?.settings.place),
      held,
      waiting: waiting || !healed,
    },
    app?.settings.place?.tz,
  );
  return (
    <div className="space-y-4">
      <div className="leaf p-4 !shadow-none">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-green-wash text-green">
            <IconBell size={19} />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-ink">এই ফোনে নোটিফিকেশন</p>
            <p className={`text-[0.86rem] leading-6 ${status.state === "blocked" ? "text-madder" : "text-ink-3"}`} role="status">
              {status.text}
            </p>
          </div>
        </div>
        {status.state === "ask" && (
          <div className="mt-3 flex justify-end">
            <button type="button" className="btn btn-primary" onClick={() => void enable()} disabled={busy}>
              {busy ? "চালু হচ্ছে…" : "চালু করুন"}
            </button>
          </div>
        )}
        {status.state === "blocked" && (
          <div className="mt-3 flex justify-end">
            <button type="button" className="btn btn-primary" onClick={() => void openSettings()}>
              ফোনের সেটিংস খুলুন
            </button>
          </div>
        )}
        {hint && status.state === "blocked" && <p className="mt-2 text-[0.85rem] leading-6 text-ink-2">{hint}</p>}
      </div>

      {granted && perm.exact !== "granted" && (
        <div className="rounded-xl bg-madder-wash p-4 text-[0.9rem] leading-6 text-madder">
          <p>“Alarms &amp; reminders” অনুমতি না থাকলে রিমাইন্ডার কয়েক মিনিট দেরিতে আসতে পারে।</p>
          <button type="button" className={`${SUB} mt-3 !border-madder/40 !text-madder`} onClick={() => void openExactAlarmSettings()}>
            অনুমতি দিন
          </button>
        </div>
      )}

      {fullScreen && <PhoneHealth />}
      {fullScreen && perm && <FullScreenReminders notifications={granted} />}
      {fullScreen && perm && <ReminderAudio notifications={granted} />}
      {fullScreen && granted && <SampleReminder />}
      {fullScreen && perm && <AlarmCard notifications={granted} />}
      {fullScreen && perm && <QuietCard />}
    </div>
  );
}

/** One sample reminder, delivered as a real one is (notification, full screen, audio), whatever the settings. */
function SampleReminder({ setup = false }: { setup?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setNote(null);
    try {
      const [r, st] = await Promise.all([sendTest(), overlayStatus()]);
      setNote(sampleNote(r, st, setup));
    } catch {
      setNote(reasonNote("error"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <button type="button" className="btn btn-quiet" onClick={() => void run()} disabled={busy}>
        নমুনা রিমাইন্ডার দেখুন
      </button>
      {note && (
        <p className="mt-2 text-[0.86rem] leading-6 text-ink-2" role="status">
          {note}
        </p>
      )}
    </div>
  );
}

/**
 * The setup's full-screen step: the same card, under the step's own heading, then the sample.
 * `audio={false}` when the setup gives the audio a step of its own (AudioSetup).
 */
export function FullScreenSetup({ audio = true }: { audio?: boolean }) {
  const granted = useNotificationsOn();
  if (granted === null) return null;
  return (
    <div className="space-y-4">
      <FullScreenReminders notifications={granted} heading={false} setup />
      {audio && <ReminderAudio notifications={granted} setup />}
      {granted && <SampleReminder setup />}
    </div>
  );
}

/** A setup step of its own for the reminders' audio, under the step's heading. */
export function AudioSetup() {
  const granted = useNotificationsOn();
  if (granted === null) return null;
  return <ReminderAudio notifications={granted} heading={false} setup />;
}

/**
 * A reminder's audio as it comes (android/.../RecitationService.java), each part on or off: the
 * recitation of its ayahs, and its Bengali text read aloud — an ayah's translation or a hadith — by
 * the phone's own Bengali voice (no recording of these texts exists in Bengali).
 */
function ReminderAudio({ notifications, heading = true, setup = false }: { notifications: boolean; heading?: boolean; setup?: boolean }) {
  const app = useAppState();
  const [available, setAvailable] = useState(false);
  // whether some speech engine here reads Bengali, and whether Google's (the one with a Bengali voice) is installed
  const [voice, setVoice] = useState<{ bengali: boolean; google: boolean } | null>(null);
  const [voiceHint, setVoiceHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void overlayStatus().then((st) => setAvailable(st.available));
  }, []);

  // whether the phone has a Bengali voice: checked when reading (or the spoken prayer title) is on, and again on returning to the app
  const speakOn = Boolean(app && (app.speak || titleOn(app)));
  useEffect(() => {
    if (!available || !speakOn) return;
    const check = () =>
      void import("@/lib/recitation-native")
        .then((m) => m.voiceStatus())
        .then(setVoice)
        .catch(() => {});
    check();
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [available, speakOn]);

  if (!available || !app) return null;
  const recite = app.recite;
  const speak = app.speak;
  const titled = titleOn(app);

  // one sample: an ayah while recitation is on (its Bengali is read too, if that is on), else a hadith read aloud; a prayer's, to hear its title
  const tryIt = async () => {
    setBusy(true);
    setNote(null);
    try {
      setNote(listenNote(await sendTest({ kind: recite ? "quran" : "hadith", prayer: titled }), setup));
    } catch {
      setNote(reasonNote("error"));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (key: "recite" | "speak") => update((s) => ({ ...s, [key]: !s[key] }), { sync: true });

  return (
    <div className="leaf p-4 !shadow-none">
      {heading && (
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-green-wash text-green">
            <IconSound size={19} />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-ink">রিমাইন্ডারে অডিও</p>
            <p className="text-[0.86rem] leading-6 text-ink-3">রিমাইন্ডার এলে সাথে সাথে শুনিয়ে দেবে। যেটা চান চালু করুন।</p>
          </div>
        </div>
      )}

      <ul className={`divide-y divide-rule ${heading ? "mt-4 border-t border-rule" : "-my-3.5"}`}>
        <li className="py-3.5">
          <button type="button" role="switch" aria-checked={recite} onClick={() => toggle("recite")} className="flex w-full items-center justify-between gap-4 text-left">
            <span>
              <span className="block font-medium text-ink">আয়াতের তিলাওয়াত</span>
              <span className="text-[0.85rem] leading-6 text-ink-3">কুরআনের আয়াত থাকলে আরবি তিলাওয়াত, মিশারি রাশিদ আল-আফাসির কণ্ঠে</span>
            </span>
            <span className="switch shrink-0" aria-checked={recite} />
          </button>
        </li>
        <li className="py-3.5">
          <button type="button" role="switch" aria-checked={speak} onClick={() => toggle("speak")} className="flex w-full items-center justify-between gap-4 text-left">
            <span>
              <span className="block font-medium text-ink">বাংলায় পড়ে শোনানো</span>
              <span className="text-[0.85rem] leading-6 text-ink-3">
                পর্দায় যে বাংলা লেখা থাকে (আয়াতের অর্থ বা হাদিস), হুবহু সেটাই ফোনের বাংলা কণ্ঠে পড়ে শোনাবে; তিলাওয়াত চালু থাকলে তার পরে
              </span>
            </span>
            <span className="switch shrink-0" aria-checked={speak} />
          </button>
          {(speak || titled) && voice && !voice.bengali && (
            <div className="mt-3 rounded-xl bg-madder-wash p-3.5 text-[0.85rem] leading-6 text-madder">
              <p>
                {voice.google
                  ? "এই ফোনে এখনো বাংলা কণ্ঠ নেই। Google-এর “Speech Services”-এ বাংলা (Bangladesh) ভয়েস ডাউনলোড করে নিলেই পড়বে।"
                  : "বাংলায় পড়তে Google-এর “Speech Services” লাগবে। Play Store থেকে সেটি ইনস্টল বা চালু করে বাংলা (Bangladesh) ভয়েস ডাউনলোড করুন।"}
              </p>
              <button
                type="button"
                className={`${SUB} mt-2.5 !border-madder/40 !text-madder`}
                onClick={() =>
                  void import("@/lib/recitation-native")
                    .then((m) => m.installBengaliVoice())
                    .then((opened) => setVoiceHint(!opened))
                    .catch(() => setVoiceHint(true))
                }
              >
                {voice.google ? "বাংলা কণ্ঠ ডাউনলোড করুন" : "Speech Services খুলুন"}
              </button>
              {voiceHint && <p className="mt-2">ফোনের সেটিংসে “Text-to-speech” খুলে দেখুন।</p>}
            </div>
          )}
        </li>
        <AudioExtras app={app} />
      </ul>

      {(recite || speak || titled) && (
        <>
          <VolumeCheck sample={tryIt} className="mt-4" />
          <ul className="mt-4 space-y-1.5 border-t border-rule pt-4 text-[0.85rem] leading-6 text-ink-3">
            {!notifications && <li className="text-madder">নোটিফিকেশন চালু না থাকলে অডিওও বাজবে না।</li>}
            <li>বাজে মিডিয়া ভলিউমে। ফোন সাইলেন্ট, ভাইব্রেট বা “বিরক্ত করবেন না” মোডে থাকলে, কিংবা কলের সময় বাজে না।</li>
            {recite && <li>তিলাওয়াত আসে ইন্টারনেট থেকে; সংযোগ না থাকলে শুধু বাংলা পড়া হয় (চালু থাকলে)।</li>}
            <li>“বুঝেছি” চাপলে, পর্দার “অডিও থামান” বা নোটিফিকেশনের “থামান” চাপলে থেমে যায়।</li>
          </ul>
          {notifications && (
            <div className="mt-4">
              <button type="button" className="btn btn-quiet" onClick={() => void tryIt()} disabled={busy}>
                শুনে দেখুন
              </button>
              {note && (
                <p className="mt-2 text-[0.86rem] leading-6 text-ink-2" role="status">
                  {note}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Reminders over the whole screen. Without any permission Android covers the screen when the
 * phone is locked (a full-screen notification, as alarm clocks do); covering it while the phone is
 * in use needs "display over other apps", which only the user can switch on — and which Android
 * 13+ greys out for apps installed outside the Play Store until "restricted settings" are allowed.
 * Once up, only its button removes it (android/.../ReminderView.java). Without notifications nothing
 * comes, full screen included: the app arranges no reminder then (local-notify.ts).
 */
function FullScreenReminders({ notifications, heading = true, setup = false }: { notifications: boolean; heading?: boolean; setup?: boolean }) {
  const app = useAppState();
  const [st, setSt] = useState<OverlayStatus | null>(null);
  const [help, setHelp] = useState(false);
  const [hint, setHint] = useState<{ for: "overlay" | "fullScreen" | "app"; text: string } | null>(null);
  // any reminder over the whole screen (the prayers' or all): then the permissions matter
  const on = screenChoice(app ?? {}) !== "off";
  // Android Go never lets an app show over others: that row can't be switched on there
  const [goPhone, setGoPhone] = useState(false);
  useEffect(() => void phoneHealth().then((h) => setGoPhone(h?.goPhone === true)), []);

  // the permissions are read again on coming back from the phone's settings
  useEffect(() => {
    const check = () => void overlayStatus().then(setSt);
    check();
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const openPage = async (which: "overlay" | "fullScreen" | "app") => {
    setHint(null);
    const page =
      which === "overlay"
        ? ReminderOverlay.openOverlaySettings()
        : which === "fullScreen"
          ? ReminderOverlay.openFullScreenSettings()
          : ReminderOverlay.openAppSettings();
    if (!(await opened(page))) setHint({ for: which, text: BY_HAND[which] });
  };
  const hintFor = (which: "overlay" | "fullScreen" | "app") =>
    hint?.for === which && <span className="mt-2 block text-[0.85rem] leading-6 text-ink-2">{hint.text}</span>;

  if (!st?.available) return null;
  return (
    <div className="leaf p-4 !shadow-none">
      {heading && (
        <div className="mb-4 flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-madder-wash text-madder">
            <IconScreen size={19} />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-ink">পুরো স্ক্রিন জুড়ে রিমাইন্ডার</p>
            <p className="text-[0.86rem] leading-6 text-ink-3">
              রিমাইন্ডারের সময় পেছনের সবকিছু ঝাপসা হয়ে আয়াত বা হাদিসটি পুরো স্ক্রিনে আসবে। পড়ার জন্য {bn(5)} সেকেন্ড, তারপর
              “বুঝেছি” চাপলে সরবে। সোয়াইপ, ব্যাক বা হোম চেপে সরানো যাবে না।
            </p>
          </div>
        </div>
      )}

      <ScreenChoiceChips app={app} />

      {on && (
        <div className="mt-3 space-y-3 border-t border-rule pt-4 text-[0.88rem] leading-6">
          {!notifications && (
            <p className="text-madder">নোটিফিকেশন চালু না থাকলে পুরো স্ক্রিনেও কোনো রিমাইন্ডার আসবে না।{setup ? " আগের ধাপে চালু করে নিন।" : ""}</p>
          )}
          <ul className="space-y-3">
            <li className="flex items-start gap-2.5">
              <Dot ok={notifications && st.fullScreen} />
              <span className="flex-1">
                <span className="block text-ink">ফোন লক বা স্ক্রিন বন্ধ থাকলে</span>
                {st.fullScreen ? (
                  <span className="text-ink-3">{notifications ? "চালু, আলাদা কোনো অনুমতি লাগে না।" : "আলাদা কোনো অনুমতি লাগে না।"}</span>
                ) : (
                  <>
                    <span className="block text-ink-3">“Full screen notifications” বন্ধ আছে।</span>
                    <button type="button" className={`${SUB} mt-2`} onClick={() => void openPage("fullScreen")}>
                      চালু করুন
                    </button>
                    {hintFor("fullScreen")}
                  </>
                )}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Dot ok={notifications && (st.overlay || goPhone)} />
              <span className="flex-1">
                <span className="block text-ink">ফোন ব্যবহারের মাঝেও, যেকোনো অ্যাপের উপরে</span>
                {st.overlay ? (
                  <span className="text-ink-3">{notifications ? "চালু।" : "অনুমতি দেওয়া আছে।"}</span>
                ) : goPhone ? (
                  <span className="text-ink-3">এই ফোনে সম্ভব নয়; লক স্ক্রিনে পুরো স্ক্রিনে আসবে।</span>
                ) : (
                  <>
                    <span className="block text-ink-3">
                      এখন ফোন ব্যবহারের সময় শুধু উপরে একটি পপ-আপ আসবে, চাপলে পুরো স্ক্রিন খুলবে। এটাও পুরো স্ক্রিনে চাইলে “অন্য অ্যাপের উপরে
                      দেখানো” (Display over other apps) চালু করুন।
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                      <button type="button" className={SUB} onClick={() => void openPage("overlay")}>
                        চালু করুন
                      </button>
                      <button
                        type="button"
                        className="inline-flex min-h-11 items-center text-[0.85rem] font-medium text-green underline underline-offset-2"
                        aria-expanded={help}
                        onClick={() => setHelp(!help)}
                      >
                        সুইচটি ধূসর/বন্ধ হয়ে আছে?
                      </button>
                    </span>
                    {hintFor("overlay")}
                    {help && (
                      <ol className="mt-3 list-decimal space-y-1.5 rounded-xl bg-paper-sunk p-4 pl-8 text-[0.85rem] leading-6 text-ink-2">
                        <li>Play Store-এর বাইরে থেকে ইনস্টল করা অ্যাপের জন্য Android এই সুইচ আটকে রাখে। প্রথমে উপরের “চালু করুন” থেকে সুইচটি একবার চাপুন (একটি “Restricted setting” বার্তা আসবে)।</li>
                        <li>
                          তারপর{" "}
                          <button type="button" className="font-medium text-green underline underline-offset-2" onClick={() => void openPage("app")}>
                            অ্যাপের সেটিংস খুলুন
                          </button>{" "}
                          → উপরে ডান কোণের <b>⋮</b> → <b>Allow restricted settings</b> → আঙুলের ছাপ বা পিন দিন।{hintFor("app")}
                        </li>
                        <li>আবার “চালু করুন” চাপুন; এবার সুইচটি চালু করা যাবে।</li>
                        <li>
                          Xiaomi/Redmi, Oppo, Vivo, Realme ফোনে অ্যাপের সেটিংসের “Other permissions”-এ “Show on lock screen” ও “Display pop-up windows while
                          running in the background”-ও চালু করুন।
                        </li>
                      </ol>
                    )}
                  </>
                )}
              </span>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** A permission's state: a green tick when it works, an outlined circle when not (3:1 against the card). */
function Dot({ ok }: { ok: boolean }) {
  return (
    <span
      className={`mt-1 grid size-4 shrink-0 place-items-center rounded-full ${ok ? "bg-green text-on-green" : "border-[1.5px] border-ink-3"}`}
      aria-hidden
    >
      {ok && <IconCheck size={11} />}
    </span>
  );
}

/** "বুধ ২ ডিসে, রাত ৮:৩০": a reminder's day and time where the user lives (no AM/PM). */
export function whenBn(at: Date, tz?: string): string {
  return `${bn(zoneFormat("bn-BD", tz, { weekday: "short", day: "numeric", month: "short" }).format(at))}, ${bnClock(at, tz)}`;
}

/** Why the phone holds no reminder. */
export function emptyNote(app: { push: boolean; settings: Pick<Settings, "deeds" | "place"> } | null): string {
  if (app && !app.push) return "নোটিফিকেশন বন্ধ থাকায় কোনো রিমাইন্ডার সাজানো নেই।";
  if (app && (!app.settings.deeds.length || !app.settings.place)) return "আমল ও এলাকা বেছে নিলে এখানে সামনের রিমাইন্ডারগুলো দেখা যাবে।";
  return `সামনের ${bn(DAYS_AHEAD)} দিনে কোনো রিমাইন্ডার নেই।`;
}

/** Next reminders scheduled on this phone (shown in place of the web's sent log): read again after every arrangement. */
export function UpcomingReminders() {
  const app = useAppState();
  const [items, setItems] = useState<Awaited<ReturnType<typeof upcoming>> | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      void upcoming(15).then(
        (list) => live && setItems(list),
        () => live && setItems((was) => was ?? []),
      );
    load();
    const off = onScheduleChange(load);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      off();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  if (!items) return <p className="text-ink-3">…</p>;
  if (!items.length) return <p className="sunk px-4 py-5 text-[0.92rem] text-ink-3">{emptyNote(app)}</p>;
  const tz = app?.settings.place?.tz;
  return (
    <ul className="leaf divide-y divide-rule !shadow-none">
      {items.map((it) => (
        <li key={`${it.id}-${it.at.getTime()}`}>
          <Link href={it.url ?? "/"} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-paper-sunk/60">
            <span className="min-w-0">
              <span className="block font-medium text-ink">{it.title}</span>
              <span className="line-clamp-1 text-[0.82rem] text-ink-3">{it.body}</span>
            </span>
            <span className="shrink-0 text-right text-[0.8rem] text-ink-3">{whenBn(it.at, tz)}</span>
          </Link>
        </li>
      ))}
      <li className="flex items-center gap-2 px-4 py-2.5 text-[0.8rem] text-ink-3">
        <IconCheck size={15} /> ফোন বন্ধ-চালু হলেও রিমাইন্ডারগুলো থেকে যায়
      </li>
    </ul>
  );
}
