"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { update, useAppState } from "@/lib/store";
import { bn } from "@/lib/bn";
import { openExactAlarmSettings, permissionState, requestNotifications, reschedule, sendTest, upcoming } from "@/lib/local-notify";
import { ReminderOverlay, overlayAllowed } from "@/lib/overlay";
import { IconBell, IconCheck, IconScreen } from "./icons";

type Perm = { display: string; exact: string } | null;

/** Notification setup inside the Android app (replaces web push + email). */
export default function AppNotifications() {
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

      <FullScreenReminders />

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

/**
 * Reminders over the whole screen: needs Android's "display over other apps" permission,
 * which only the user can switch on (Settings opens on the right page).
 */
function FullScreenReminders() {
  const app = useAppState();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const on = app?.overlay !== false;

  const tryIt = async () => {
    const r = await sendTest();
    setNote(r.sent ? "১০ সেকেন্ড পরে আসবে — চাইলে এর মধ্যে অন্য অ্যাপে যান বা ফোন লক করুন।" : "আগে অন্তত একটি আমল বেছে নিন।");
  };

  useEffect(() => {
    let was: boolean | null = null;
    const check = async () => {
      const now = await overlayAllowed();
      setAllowed(now);
      if (was === false && now) void reschedule(); // just granted in Settings: hand over the schedule
      was = now;
    };
    void check();
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  if (allowed === null) return null;
  return (
    <div className="leaf p-4 !shadow-none">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-madder-wash text-madder">
          <IconScreen size={19} />
        </span>
        <div className="flex-1">
          <p className="font-semibold text-ink">পুরো স্ক্রিন জুড়ে রিমাইন্ডার</p>
          <p className="text-[0.86rem] leading-6 text-ink-3">
            রিমাইন্ডারের সময় যে অ্যাপই খোলা থাকুক, ফোন লক থাকলেও — পেছনের সবকিছু ঝাপসা হয়ে আয়াত বা হাদিসটি পুরো স্ক্রিনে আসবে।
            পড়ার জন্য {bn(5)} সেকেন্ড পর “বুঝেছি” চাপলে সরে যাবে।
          </p>
        </div>
      </div>

      {!allowed ? (
        <div className="mt-3">
          <p className="text-[0.86rem] leading-6 text-ink-2">
            এর জন্য একবার অনুমতি লাগবে: পরের পাতায় “অন্য অ্যাপের উপরে দেখানো” (Display over other apps) চালু করে ফিরে আসুন।
          </p>
          <div className="mt-3 flex justify-end">
            <button type="button" className="btn btn-primary !min-h-10" onClick={() => void ReminderOverlay.openOverlaySettings()}>
              অনুমতি দিন
            </button>
          </div>
        </div>
      ) : (
        <>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            onClick={() => update((s) => ({ ...s, overlay: !on }), { sync: true })}
            className="mt-4 flex w-full items-center justify-between gap-4 text-left"
          >
            <span className="font-medium text-ink">{on ? "চালু আছে" : "বন্ধ আছে"}</span>
            <span className="switch" aria-checked={on} />
          </button>
          {on && (
            <div className="mt-3 flex items-center gap-3">
              <button type="button" className="btn btn-quiet !min-h-10" onClick={() => void tryIt()}>
                পরীক্ষা করুন
              </button>
              {note && <span className="text-[0.82rem] leading-5 text-ink-2">{note}</span>}
            </div>
          )}
          <p className="mt-3 text-[0.8rem] leading-6 text-ink-3">
            Xiaomi/Redmi, Oppo, Vivo বা Realme ফোনে আরও দুটি অনুমতি লাগতে পারে — “Show on lock screen” ও “Display pop-up windows
            while running in the background”।{" "}
            <button type="button" className="font-medium text-green underline underline-offset-2" onClick={() => void ReminderOverlay.openAppSettings()}>
              অ্যাপের সেটিংস খুলুন
            </button>
          </p>
        </>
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
