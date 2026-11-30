"use client";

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

export async function enablePush(profileId: string): Promise<PushResult> {
  if (isIos() && !isStandalone()) return "ios-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  try {
    const { key } = (await fetch("/api/push/key").then((r) => r.json())) as { key: string | null };
    if (!key) return "unconfigured";
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return "denied";
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
    const res = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: profileId, subscription: sub.toJSON() }),
    });
    return res.ok ? "granted" : "error";
  } catch {
    return "error";
  }
}

export async function disablePush() {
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
  unconfigured: "সার্ভারে পুশ নোটিফিকেশন এখনো কনফিগার করা হয়নি (VAPID কী নেই)। ইমেইল ব্যবহার করুন।",
  "ios-install": "আইফোনে নোটিফিকেশন পেতে আগে Safari-র Share বোতাম থেকে “Add to Home Screen” করুন, তারপর হোম স্ক্রিনের অ্যাপ থেকে চালু করুন।",
  error: "নোটিফিকেশন চালু করা যায়নি। একটু পরে আবার চেষ্টা করুন।",
};
