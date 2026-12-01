"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { update, useAppState } from "@/lib/store";
import { bn } from "@/lib/bn";
import { openExactAlarmSettings, permissionState, requestNotifications, reschedule, sendTest, upcoming } from "@/lib/local-notify";
import { ReminderOverlay, overlayStatus, type OverlayStatus } from "@/lib/overlay";
import { IconBell, IconCheck, IconScreen, IconSound } from "./icons";

type Perm = { display: string; exact: string } | null;

/** Notification setup inside the Android app (replaces web push + email). */
export default function AppNotifications({ fullScreen = true }: { fullScreen?: boolean }) {
  const app = useAppState();
  const [perm, setPerm] = useState<Perm>(null);
  const [count, setCount] = useState<number | null>(null);
  const [until, setUntil] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setPerm(await permissionState());
    const list = await upcoming(500);
    setCount(list.length);
    setUntil(list.length ? list[list.length - 1].at : null);
  }, []);

  useEffect(() => {
    void refresh();
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const enable = async () => {
    setBusy(true);
    setMsg(null);
    const ok = await requestNotifications();
    if (!ok) setMsg("অনুমতি পাওয়া যায়নি। ফোনের Settings → Apps → তাযকিরাহ → Notifications থেকে চালু করুন।");
    await refresh();
    setBusy(false);
  };

  const test = async () => {
    setBusy(true);
    const r = await sendTest();
    setMsg(
      !r.sent
        ? "আগে অন্তত একটি আমল বেছে নিন।"
        : r.overlay
          ? "১০ সেকেন্ড পরে একটি নমুনা রিমাইন্ডার পুরো স্ক্রিনে আসবে — চাইলে এর মধ্যে ফোন লক করে দেখুন।"
          : "১০ সেকেন্ড পরে একটি নমুনা রিমাইন্ডার আসবে।",
    );
    setBusy(false);
  };

  const granted = perm?.display === "granted";
  return (
    <div className="space-y-4">
      <div className="leaf p-4 !shadow-none">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-green-wash text-green">
            <IconBell size={19} />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-ink">এই ফোনে নোটিফিকেশন</p>
            <p className="text-[0.86rem] leading-6 text-ink-3">
              {granted
                ? count
                  ? `চালু আছে — ${bn(count)}টি রিমাইন্ডার ফোনে নির্ধারিত${until ? `, ${new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "long" }).format(until)} পর্যন্ত` : ""}। ইন্টারনেট ছাড়াও আসবে; অ্যাপ খুললেই আরও সামনের রিমাইন্ডার যোগ হয়।`
                  : "চালু আছে। আমল ও এলাকা বেছে নিলে রিমাইন্ডার নির্ধারিত হবে।"
                : "নামাজের ওয়াক্তে ও বেছে নেওয়া সময়ে লক স্ক্রিনে আসবে। ইন্টারনেট লাগে না।"}
            </p>
          </div>
        </div>
        {!granted && (
          <div className="mt-3 flex justify-end">
            <button type="button" className="btn btn-primary !min-h-10" onClick={enable} disabled={busy}>
              {busy ? "চালু হচ্ছে…" : "চালু করুন"}
            </button>
          </div>
        )}
      </div>

      {fullScreen && <FullScreenReminders notifications={granted} />}
      {fullScreen && <ReminderAudio />}

      {granted && perm?.exact !== "granted" && (
        <div className="rounded-xl bg-madder-wash p-4 text-[0.9rem] leading-6 text-madder">
          <p>ঠিক ওয়াক্তের মিনিটে রিমাইন্ডার পেতে “Alarms &amp; reminders” অনুমতি দিন — না দিলে কয়েক মিনিট দেরিতে আসতে পারে।</p>
          <button type="button" className="btn btn-quiet mt-3 !min-h-10 !border-madder/40 !text-madder" onClick={() => void openExactAlarmSettings()}>
            অনুমতি দিন
          </button>
        </div>
      )}

      {granted && app?.onboarded && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-quiet !min-h-10" onClick={test} disabled={busy}>
            একটি নমুনা রিমাইন্ডার পাঠান
          </button>
          <button type="button" className="btn btn-text !px-0" onClick={() => void reschedule().then(refresh)}>
            আবার সাজান
          </button>
        </div>
      )}
      {msg && <p className="text-[0.86rem] text-ink-2">{msg}</p>}
    </div>
  );
}

/** The setup's full-screen step: the same card, under the step's own heading. */
export function FullScreenSetup() {
  const [granted, setGranted] = useState<boolean | null>(null);
  useEffect(() => {
    const check = () => void permissionState().then((p) => setGranted(p.display === "granted"));
    check();
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  if (granted === null) return null;
  return (
    <div className="space-y-4">
      <FullScreenReminders notifications={granted} heading={false} />
      <ReminderAudio />
    </div>
  );
}

/**
 * A reminder's audio as it comes (android/.../RecitationService.java), each part on or off: the
 * recitation of its ayahs, and its Bengali text read aloud — an ayah's translation or a hadith — by
 * the phone's own Bengali voice (no recording of these texts exists in Bengali).
 */
function ReminderAudio() {
  const app = useAppState();
  const [available, setAvailable] = useState(false);
  const [voice, setVoice] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void overlayStatus().then((st) => setAvailable(st.available));
  }, []);

  // whether the phone has a Bengali voice: checked when reading is on, and again on returning to the app
  const speakOn = app?.speak ?? false;
  useEffect(() => {
    if (!available || !speakOn) return;
    const check = () => void import("@/lib/recitation-native").then((m) => m.bengaliVoice()).then(setVoice);
    check();
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [available, speakOn]);

  if (!available || !app) return null;
  const recite = app.recite;
  const speak = app.speak;

  const tryIt = async (kind: "quran" | "hadith") => {
    const r = await sendTest({ kind });
    setNote(
      !r.sent
        ? "আগে অন্তত একটি আমল বেছে নিন।"
        : r.recite
          ? `১০ সেকেন্ড পরে একটি ${kind === "quran" ? "আয়াতের" : "হাদিসের"} রিমাইন্ডার আসবে, সাথে অডিও। ফোন সাইলেন্ট বা ভাইব্রেটে থাকলে বাজবে না।`
          : "এই ধরনের রিমাইন্ডারের অডিও চালু নেই।",
    );
  };

  const toggle = (key: "recite" | "speak") => update((s) => ({ ...s, [key]: !s[key] }), { sync: true });

  return (
    <div className="leaf p-4 !shadow-none">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-green-wash text-green">
          <IconSound size={19} />
        </span>
        <div className="flex-1">
          <p className="font-semibold text-ink">রিমাইন্ডারে অডিও</p>
          <p className="text-[0.86rem] leading-6 text-ink-3">রিমাইন্ডার আসার সাথে সাথে শুনিয়ে দেবে — যেটা চান চালু করুন।</p>
        </div>
      </div>

      <ul className="mt-4 divide-y divide-rule border-t border-rule">
        <li className="py-3.5">
          <button type="button" role="switch" aria-checked={recite} onClick={() => toggle("recite")} className="flex w-full items-center justify-between gap-4 text-left">
            <span>
              <span className="block font-medium text-ink">আয়াতের তিলাওয়াত</span>
              <span className="text-[0.85rem] leading-6 text-ink-3">কুরআনের আয়াত থাকলে আরবি তিলাওয়াত — মিশারি রাশিদ আল-আফাসির কণ্ঠে</span>
            </span>
            <span className="switch shrink-0" aria-checked={recite} />
          </button>
        </li>
        <li className="py-3.5">
          <button type="button" role="switch" aria-checked={speak} onClick={() => toggle("speak")} className="flex w-full items-center justify-between gap-4 text-left">
            <span>
              <span className="block font-medium text-ink">বাংলায় পড়ে শোনানো</span>
              <span className="text-[0.85rem] leading-6 text-ink-3">
                পর্দায় যে বাংলা লেখা থাকে — আয়াতের অর্থ বা হাদিস — হুবহু সেটাই পড়ে শোনাবে ফোনের বাংলা কণ্ঠে (তিলাওয়াত চালু থাকলে তার পরে)
              </span>
            </span>
            <span className="switch shrink-0" aria-checked={speak} />
          </button>
          {speak && voice === false && (
            <div className="mt-3 rounded-xl bg-madder-wash p-3.5 text-[0.85rem] leading-6 text-madder">
              <p>এই ফোনে এখনো বাংলা কণ্ঠ নেই। Google-এর “Speech Services”-এ বাংলা (Bangladesh) ভয়েস ডাউনলোড করে নিলেই পড়বে।</p>
              <button
                type="button"
                className="btn btn-quiet mt-2.5 !min-h-9 !border-madder/40 !px-3 !text-[0.85rem] !text-madder"
                onClick={() => void import("@/lib/recitation-native").then((m) => m.installBengaliVoice())}
              >
                বাংলা কণ্ঠ ডাউনলোড করুন
              </button>
            </div>
          )}
        </li>
      </ul>

      {(recite || speak) && (
        <>
          <ul className="space-y-1.5 border-t border-rule pt-4 text-[0.85rem] leading-6 text-ink-3">
            <li>বাজে মিডিয়া ভলিউমে। ফোন সাইলেন্ট, ভাইব্রেট বা “বিরক্ত করবেন না” মোডে থাকলে, কিংবা কলের সময় বাজে না।</li>
            {recite && <li>তিলাওয়াত আসে ইন্টারনেট থেকে; সংযোগ না থাকলে শুধু বাংলা পড়া হয় (চালু থাকলে)।</li>}
            <li>“বুঝেছি” চাপলে, পর্দার “অডিও থামান” বা নোটিফিকেশনের “থামান” চাপলে থেমে যায়।</li>
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-quiet !min-h-10" onClick={() => void tryIt("quran")}>
              আয়াত শুনে দেখুন
            </button>
            {speak && (
              <button type="button" className="btn btn-quiet !min-h-10" onClick={() => void tryIt("hadith")}>
                হাদিস শুনে দেখুন
              </button>
            )}
          </div>
          {note && <p className="mt-2 text-[0.82rem] leading-5 text-ink-2">{note}</p>}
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
 * Once up, only its button removes it (android/.../ReminderView.java).
 */
function FullScreenReminders({ notifications, heading = true }: { notifications: boolean; heading?: boolean }) {
  const app = useAppState();
  const [st, setSt] = useState<OverlayStatus | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const on = app?.overlay !== false;

  useEffect(() => {
    let was: OverlayStatus | null = null;
    const check = async () => {
      const now = await overlayStatus();
      setSt(now);
      if (was && (now.overlay !== was.overlay || now.fullScreen !== was.fullScreen)) void reschedule();
      was = now;
    };
    void check();
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const tryIt = async () => {
    const r = await sendTest();
    setNote(
      !r.sent
        ? "আগে অন্তত একটি আমল বেছে নিন।"
        : st?.overlay
          ? "১০ সেকেন্ড পরে আসবে — চাইলে এর মধ্যে অন্য অ্যাপে যান বা ফোন লক করুন।"
          : "১০ সেকেন্ড পরে আসবে — এখনই ফোন লক করুন, তাহলে পুরো স্ক্রিনে দেখবেন।",
    );
  };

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
              “বুঝেছি” চাপলেই কেবল সরবে — সোয়াইপ, ব্যাক বা হোম চেপে নয়।
            </p>
          </div>
        </div>
      )}

      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => update((s) => ({ ...s, overlay: !on }), { sync: true })}
        className="flex w-full items-center justify-between gap-4 text-left"
      >
        <span className="font-medium text-ink">{on ? "চালু আছে" : "বন্ধ আছে"}</span>
        <span className="switch" aria-checked={on} />
      </button>

      {on && (
        <ul className="mt-4 space-y-3 border-t border-rule pt-4 text-[0.88rem] leading-6">
          <li className="flex items-start gap-2.5">
            <span className={`mt-1 grid size-4 shrink-0 place-items-center rounded-full ${st.fullScreen && notifications ? "bg-green text-on-green" : "bg-rule-strong"}`}>
              {st.fullScreen && notifications && <IconCheck size={11} />}
            </span>
            <span className="flex-1">
              <span className="block text-ink">ফোন লক বা স্ক্রিন বন্ধ থাকলে</span>
              {!notifications ? (
                <span className="text-ink-3">নোটিফিকেশন চালু থাকলে কাজ করবে।</span>
              ) : st.fullScreen ? (
                <span className="text-ink-3">চালু — আলাদা কোনো অনুমতি লাগে না।</span>
              ) : (
                <span className="text-ink-3">
                  “Full screen notifications” বন্ধ আছে।{" "}
                  <button type="button" className="font-medium text-green underline underline-offset-2" onClick={() => void ReminderOverlay.openFullScreenSettings()}>
                    চালু করুন
                  </button>
                </span>
              )}
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className={`mt-1 grid size-4 shrink-0 place-items-center rounded-full ${st.overlay ? "bg-green text-on-green" : "bg-rule-strong"}`}>
              {st.overlay && <IconCheck size={11} />}
            </span>
            <span className="flex-1">
              <span className="block text-ink">ফোন ব্যবহারের মাঝেও, যেকোনো অ্যাপের উপরে</span>
              {st.overlay ? (
                <span className="text-ink-3">চালু।</span>
              ) : (
                <>
                  <span className="block text-ink-3">
                    এখন ফোন ব্যবহারের সময় শুধু উপরে একটি পপ-আপ আসবে, চাপলে পুরো স্ক্রিন খুলবে। এটাও পুরো স্ক্রিনে চাইলে “অন্য অ্যাপের উপরে
                    দেখানো” (Display over other apps) চালু করুন।
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-3">
                    <button type="button" className="btn btn-quiet !min-h-9 !px-3 !text-[0.85rem]" onClick={() => void ReminderOverlay.openOverlaySettings()}>
                      চালু করুন
                    </button>
                    <button type="button" className="text-[0.85rem] font-medium text-green underline underline-offset-2" onClick={() => setHelp(!help)}>
                      সুইচটি ধূসর/বন্ধ হয়ে আছে?
                    </button>
                  </span>
                  {help && (
                    <ol className="mt-3 list-decimal space-y-1.5 rounded-xl bg-paper-sunk p-4 pl-8 text-[0.85rem] leading-6 text-ink-2">
                      <li>Play Store-এর বাইরে থেকে ইনস্টল করা অ্যাপের জন্য Android এই সুইচ আটকে রাখে। প্রথমে উপরের “চালু করুন” থেকে সুইচটি একবার চাপুন (একটি “Restricted setting” বার্তা আসবে)।</li>
                      <li>
                        তারপর{" "}
                        <button type="button" className="font-medium text-green underline underline-offset-2" onClick={() => void ReminderOverlay.openAppSettings()}>
                          অ্যাপের সেটিংস খুলুন
                        </button>{" "}
                        → উপরে ডান কোণের <b>⋮</b> → <b>Allow restricted settings</b> → আঙুলের ছাপ বা পিন দিন।
                      </li>
                      <li>আবার “চালু করুন” চাপুন — এবার সুইচটি চালু করা যাবে।</li>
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
      )}

      {on && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-quiet !min-h-10" onClick={() => void tryIt()}>
            পরীক্ষা করুন
          </button>
          {note && <span className="text-[0.82rem] leading-5 text-ink-2">{note}</span>}
        </div>
      )}
    </div>
  );
}

/** Next reminders scheduled on this phone (shown in place of the web's sent log). */
export function UpcomingReminders() {
  const [items, setItems] = useState<Awaited<ReturnType<typeof upcoming>> | null>(null);
  useEffect(() => {
    void upcoming(15).then(setItems);
  }, []);
  if (!items) return <p className="text-ink-3">…</p>;
  if (!items.length) return <p className="sunk px-4 py-5 text-[0.92rem] text-ink-3">কোনো রিমাইন্ডার নির্ধারিত নেই। নোটিফিকেশন চালু আছে কি না দেখুন।</p>;
  const fmt = new Intl.DateTimeFormat("bn-BD", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <ul className="leaf divide-y divide-rule !shadow-none">
      {items.map((it) => (
        <li key={it.id}>
          <Link href={it.url ?? "/"} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-paper-sunk/60">
            <span className="min-w-0">
              <span className="block font-medium text-ink">{it.title}</span>
              <span className="line-clamp-1 text-[0.82rem] text-ink-3">{it.body}</span>
            </span>
            <span className="shrink-0 text-right text-[0.8rem] text-ink-3">{fmt.format(it.at)}</span>
          </Link>
        </li>
      ))}
      <li className="flex items-center gap-2 px-4 py-2.5 text-[0.8rem] text-ink-3">
        <IconCheck size={15} /> ফোন বন্ধ-চালু হলেও রিমাইন্ডারগুলো থেকে যায়
      </li>
    </ul>
  );
}
