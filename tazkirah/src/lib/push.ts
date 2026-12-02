"use client";

import { getAppState, syncProfile, update } from "./store";
import { IS_APP } from "./target";

export type PushResult = "granted" | "denied" | "unsupported" | "unconfigured" | "ios-install" | "error";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
export function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

type Key = ReturnType<typeof urlBase64ToUint8Array>;

/** The server's VAPID key; null when web push is off there. Throws when the server can't be reached. */
async function serverKey(): Promise<Key | null> {
  const { key } = (await fetch("/api/push/key").then((r) => r.json())) as { key: string | null };
  return key ? urlBase64ToUint8Array(key) : null;
}

/**
 * This browser's subscription for `key`: the one it has, or a new one when it has none or one made
 * with another key (the server's keys were changed). Needs the permission already granted.
 */
async function subscriptionFor(reg: ServiceWorkerRegistration, key: Key): Promise<PushSubscription> {
  let sub = await reg.pushManager.getSubscription();
  const had = sub?.options?.applicationServerKey;
  if (sub && had && !(had.byteLength === key.byteLength && new Uint8Array(had).every((b, i) => b === key[i]))) {
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  return sub ?? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/** Registers the subscription for the profile (again: the server forgets a device that keeps failing). */
function register(profileId: string, sub: PushSubscription) {
  return fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: profileId, subscription: sub.toJSON() }),
  });
}

export async function enablePush(profileId: string): Promise<PushResult> {
  if (isIos() && !isStandalone()) return "ios-install";
  if (!supported()) return "unsupported";
  try {
    const key = await serverKey();
    if (!key) return "unconfigured";
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return "denied";
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const res = await register(profileId, await subscriptionFor(reg, key));
    // 422: the browser's push service isn't one the server sends to
    return res.ok ? "granted" : res.status === 422 ? "unsupported" : "error";
  } catch {
    return "error";
  }
}

/**
 * Web: once per page load, while this browser's reminders are on, makes sure they can still arrive. With
 * the permission withdrawn (or web push off on the server), `push` turns off, so the page says so and
 * offers to turn it on. Otherwise the subscription is renewed if the browser dropped it or the server's
 * key changed, and registered again in case the server removed it. Nothing is asked of the user.
 */
/** Calls of disablePush() so far: a check that began before one must not register the device again. */
let turnedOff = 0;

export async function checkPush(): Promise<void> {
  if (IS_APP || typeof window === "undefined") return;
  const app = getAppState();
  if (!app.push) return;
  const offs = turnedOff;
  // push was turned off while this check waited: it must not subscribe or register again
  const stale = () => turnedOff !== offs || !getAppState().push;
  const off = () => update((s) => ({ ...s, push: false }));
  if (!supported() || Notification.permission !== "granted") return off();
  try {
    const key = await serverKey();
    if (!key) return off();
    const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
    await navigator.serviceWorker.ready;
    if (stale()) return;
    const sub = await subscriptionFor(reg, key);
    if (stale()) return;
    let res = await register(app.id, sub);
    if (res.status === 400) {
      // the server no longer has this profile (its database was reset): send the settings again
      await syncProfile(true);
      if (stale()) return;
      res = await register(app.id, sub);
    }
    if (res.status === 422) off();
  } catch {
    /* offline, or the browser refused: try again next time */
  }
}

export async function disablePush() {
  turnedOff++;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push/unsubscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      await sub.unsubscribe();
    }
  } catch {
    /* ignore */
  }
}

export const PUSH_MESSAGES: Record<Exclude<PushResult, "granted">, string> = {
  denied: "ব্রাউজারে নোটিফিকেশনের অনুমতি বন্ধ আছে। ব্রাউজারের সাইট সেটিংস থেকে অনুমতি দিন।",
  unsupported: "এই ব্রাউজারে পুশ নোটিফিকেশন সমর্থিত নয়। Chrome বা Firefox ব্যবহার করুন, অথবা ইমেইল চালু করুন।",
  unconfigured: "এই সার্ভারে পুশ নোটিফিকেশন এখনো চালু করা হয়নি। ইমেইল ব্যবহার করুন।",
  "ios-install": "আইফোনে নোটিফিকেশন পেতে আগে Safari-র Share বোতাম থেকে “Add to Home Screen” করুন, তারপর হোম স্ক্রিনের অ্যাপ থেকে চালু করুন।",
  error: "নোটিফিকেশন চালু করা যায়নি। একটু পরে আবার চেষ্টা করুন।",
};
