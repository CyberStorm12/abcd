/**
 * "সব ঠিক আছে কি না" (components/status-page.tsx: the setup's last screen, and /status from আমল): each thing
 * the reminders depend on, in plain words, whether it is fine, and what can be fixed from the app. The app
 * checks the phone (notifications, exact alarms, the full screen when chosen, what may stop the app in the
 * background, the volumes and the Bengali voice when they are used); the website, the browser's
 * notifications, the email and its copy of the settings on the server. Both: the reminders set and the next
 * one, and the place with where its times come from. "পরিবারকে পাঠান" shares statusText: never the
 * coordinates, an email address, a deed or a reminder's text. Pure, so it can be tested off the phone.
 */
import type { PermissionState } from "@capacitor/core";
import type { Delivery } from "./delivery";
import { healthIssues, mayStop, volumeLow, type Health } from "./phone-health";
import { bn, bnClock } from "./bn";
import { zoneFormat } from "./time";

export type CheckId =
  | "notifications"
  | "exact"
  | "fullScreen"
  | "overlay"
  | "background"
  | "media"
  | "alarm"
  | "voice"
  | "push"
  | "email"
  | "server"
  | "reminders"
  | "place";

/** What the page can offer to set something right (components/status-page.tsx renders each as a button). */
export type Fix =
  /** Android's permission dialog */
  | "notifyAsk"
  /** the app's notification settings (the dialog no longer comes) */
  | "notifySettings"
  | "exact"
  | "fullScreen"
  | "overlay"
  /** the maker's own page and the battery optimisation list (phone-cards.tsx KeepRunning) */
  | "keepRunning"
  | "media"
  | "alarmSettings"
  | "alarmVolume"
  | "voice"
  /** the browser's notifications */
  | "push"
  /** where the email is set: the setup's delivery screen, or আমল */
  | "email"
  /** send the settings to the server again */
  | "server"
  /** where the place is chosen */
  | "place"
  /** where the deeds are chosen */
  | "deeds";

export type Check = {
  id: CheckId;
  /** true: fine; false: to be set right; null: being looked at, or nothing to set right (said in `line`) */
  ok: boolean | null;
  /** what it is, in a few words */
  label: string;
  /** how it is now, in a sentence */
  line: string;
  fix?: Fix[];
};

/** The line of something still being read. */
export const CHECKING = "দেখা হচ্ছে…";

/**
 * What the phone reports. `undefined`: not read yet (the row says CHECKING); `null`: the phone can't tell
 * (an older app, or a call that failed): the row is left out.
 */
export type PhoneFacts = {
  /** the notification permission, with the reminder channel turned off counting as "denied" */
  display: PermissionState | null | undefined;
  /** "Alarms & reminders" (Android 12+; always true before) */
  exact: boolean | null | undefined;
  /** the full-screen permissions (overlay.ts overlayStatus) */
  screen: { fullScreen: boolean; overlay: boolean } | null | undefined;
  health: Health | null | undefined;
  volumes: { music: number; musicMax: number; alarm: number; alarmMax: number; fixed: boolean } | null | undefined;
  voice: { bengali: boolean; google: boolean } | null | undefined;
};

/** What the user has chosen that the phone must allow. */
export type PhoneWants = {
  /** some reminders cover the whole screen (the prayers' or all) */
  fullScreen: boolean;
  /** a reminder's audio: its recitation, its Bengali read aloud, or the prayer's name said */
  audio: boolean;
  /** the Fajr or the sehri alarm */
  alarms: boolean;
  /** the phone's Bengali voice: the prayer's name, the reminders read aloud, the reader's meanings */
  voice: boolean;
  /** the maker's own page has been opened from the app (AppState.makerOpened; the app can't read that page) */
  makerOpened: boolean;
};

const checking = (id: CheckId, label: string): Check => ({ id, ok: null, label, line: CHECKING });

/** The Android app's checks of the phone, in the order a person would set them right. */
export function phoneChecks(f: PhoneFacts, w: PhoneWants): Check[] {
  const out: Check[] = [];

  const n = "নোটিফিকেশন";
  if (f.display === undefined) out.push(checking("notifications", n));
  else if (f.display !== null) {
    out.push(
      f.display === "granted"
        ? { id: "notifications", ok: true, label: n, line: "চালু আছে।" }
        : f.display === "denied"
          ? { id: "notifications", ok: false, label: n, line: "বন্ধ আছে, তাই কোনো রিমাইন্ডার আসবে না।", fix: ["notifySettings"] }
          : { id: "notifications", ok: false, label: n, line: "এখনো চালু করা হয়নি, তাই কোনো রিমাইন্ডার আসবে না।", fix: ["notifyAsk"] },
    );
  }

  const e = "ঠিক সময়ে আসা";
  if (f.exact === undefined) out.push(checking("exact", e));
  else if (f.exact !== null) {
    out.push(
      f.exact
        ? { id: "exact", ok: true, label: e, line: "রিমাইন্ডার ঠিক মিনিটে আসবে।" }
        : { id: "exact", ok: false, label: e, line: "“Alarms & reminders” অনুমতি নেই, তাই রিমাইন্ডার কয়েক মিনিট দেরিতে আসতে পারে।", fix: ["exact"] },
    );
  }

  if (w.fullScreen) {
    const lock = "লক স্ক্রিনে পুরো স্ক্রিন";
    const over = "অন্য অ্যাপের উপরে পুরো স্ক্রিন";
    if (f.screen === undefined) out.push(checking("fullScreen", lock), checking("overlay", over));
    else if (f.screen !== null) {
      out.push(
        f.screen.fullScreen
          ? { id: "fullScreen", ok: true, label: lock, line: "চালু আছে।" }
          : { id: "fullScreen", ok: false, label: lock, line: "“Full screen notifications” বন্ধ, তাই ফোন লক থাকলে রিমাইন্ডার পুরো স্ক্রিনে আসবে না।", fix: ["fullScreen"] },
        f.screen.overlay
          ? { id: "overlay", ok: true, label: over, line: "চালু আছে।" }
          : f.health?.goPhone
            ? { id: "overlay", ok: null, label: over, line: "এই ফোনে সম্ভব নয়; লক স্ক্রিনে পুরো স্ক্রিনে আসবে।" }
            : { id: "overlay", ok: false, label: over, line: "বন্ধ, তাই ফোন ব্যবহারের সময় শুধু উপরে একটি পপ-আপ আসবে।", fix: ["overlay"] },
      );
    }
  }

  const b = "পেছনে চালু থাকা";
  if (f.health === undefined) out.push(checking("background", b));
  else if (f.health !== null) {
    const h = f.health;
    const issues = healthIssues(h, { all: false, fullScreenWanted: false, makerOpened: w.makerOpened });
    const lines: string[] = [];
    if (mayStop(h, w.makerOpened)) lines.push("ব্যাটারি বাঁচাতে ফোন তাযকিরাহকে থামিয়ে দিতে পারে; তখন রিমাইন্ডার দেরিতে আসে বা আসেই না।");
    if (issues.includes("late")) lines.push(`গত ৭ দিনে ${bn(h.recent)}টি রিমাইন্ডারের ${bn(h.late)}টি দেরিতে এসেছে বা আসেনি।`);
    out.push(
      lines.length
        ? { id: "background", ok: false, label: b, line: lines.join(" "), fix: ["keepRunning"] }
        : {
            id: "background",
            ok: true,
            label: b,
            line: `${h.battery ? "ব্যাটারির সীমা তুলে দেওয়া আছে।" : "রিমাইন্ডার থামানোর মতো কিছু পাওয়া যায়নি।"}${h.recent > 0 && h.late === 0 ? ` গত ৭ দিনের ${bn(h.recent)}টি রিমাইন্ডার সময়মতো এসেছে।` : ""}`,
          },
    );
  }

  if (w.audio) {
    const m = "মিডিয়া ভলিউম";
    if (f.volumes === undefined) out.push(checking("media", m));
    else if (f.volumes !== null) {
      const v = f.volumes;
      out.push(
        !v.fixed && volumeLow(v.music, v.musicMax)
          ? {
              id: "media",
              ok: false,
              label: m,
              line: v.music <= 0 ? "বন্ধ, তাই রিমাইন্ডারের অডিও শোনা যাবে না।" : "খুব কম, তাই রিমাইন্ডারের অডিও শোনা না-ও যেতে পারে।",
              fix: ["media"],
            }
          : { id: "media", ok: true, label: m, line: "রিমাইন্ডারের অডিও শোনা যাবে।" },
      );
    }
  }

  if (w.alarms) {
    const a = "ফজর ও সাহরির অ্যালার্ম";
    if (f.volumes === undefined || f.health === undefined) out.push(checking("alarm", a));
    else {
      const lines: string[] = [];
      const fix: Fix[] = [];
      if (f.health?.alarm === false) {
        lines.push("ফোনের সেটিংসে এর নোটিফিকেশন বন্ধ, তাই অ্যালার্ম বাজবে না।");
        fix.push("alarmSettings");
      }
      const v = f.volumes;
      if (v && !v.fixed && volumeLow(v.alarm, v.alarmMax)) {
        lines.push(v.alarm <= 0 ? "অ্যালার্মের ভলিউম বন্ধ, তাই অ্যালার্ম শোনা যাবে না।" : "অ্যালার্মের ভলিউম খুব কম, তাই ঘুম না-ও ভাঙতে পারে।");
        fix.push("alarmVolume");
      }
      if (lines.length) out.push({ id: "alarm", ok: false, label: a, line: lines.join(" "), fix });
      else if (v || f.health) out.push({ id: "alarm", ok: true, label: a, line: "বাজবে; ভলিউমও ঠিক আছে।" });
    }
  }

  if (w.voice) {
    const k = "বাংলা কণ্ঠ";
    if (f.voice === undefined) out.push(checking("voice", k));
    else if (f.voice !== null) {
      out.push(
        f.voice.bengali
          ? { id: "voice", ok: true, label: k, line: "ফোনে বাংলা কণ্ঠ আছে।" }
          : {
              id: "voice",
              ok: false,
              label: k,
              line: f.voice.google
                ? "এই ফোনে এখনো বাংলা কণ্ঠ নেই; Google-এর “Speech Services”-এ বাংলা (Bangladesh) ভয়েস ডাউনলোড করতে হবে।"
                : "বাংলায় পড়তে Google-এর “Speech Services” লাগবে।",
              fix: ["voice"],
            },
      );
    }
  }
  return out;
}

/** What the website knows of its own delivery. */
export type WebFacts = {
  /** this browser's reminders are on (AppState.push) */
  push: boolean;
  /** the browser's notification permission; undefined where there is no Notification API */
  permission: NotificationPermission | undefined;
  emailStatus: "none" | "pending" | "verified";
  /** the setup is done (before it, nothing is on the server yet) */
  onboarded: boolean;
  /** the server's copy of this device's profile: undefined until read, null when it couldn't be reached */
  server: { exists: boolean; devices: number } | null | undefined;
};

/** The website's checks: the browser's notifications, the email, and the server's copy of the settings. */
export function webChecks(f: WebFacts): Check[] {
  const out: Check[] = [];
  const p = "এই ডিভাইসে নোটিফিকেশন";
  const emailOn = f.emailStatus === "verified";
  if (f.permission === "denied") {
    out.push({ id: "push", ok: emailOn ? null : false, label: p, line: "ব্রাউজারে নোটিফিকেশনের অনুমতি বন্ধ আছে। ব্রাউজারের সাইট সেটিংস থেকে অনুমতি দিন।" });
  } else if (f.push) out.push({ id: "push", ok: true, label: p, line: "চালু আছে।" });
  else out.push({ id: "push", ok: emailOn ? null : false, label: p, line: "চালু করা হয়নি।", fix: ["push"] });

  const m = "ইমেইল";
  if (emailOn) out.push({ id: "email", ok: true, label: m, line: "চালু আছে।" });
  else if (f.emailStatus === "pending") {
    out.push({ id: "email", ok: false, label: m, line: "যাচাই বাকি: ইমেইলে পাঠানো লিংকে ক্লিক না করা পর্যন্ত ইমেইলে রিমাইন্ডার আসবে না।", fix: ["email"] });
  } else out.push({ id: "email", ok: f.push ? null : false, label: m, line: "চালু করা হয়নি।", fix: ["email"] });

  if (f.onboarded) {
    const s = "সার্ভারে আপনার সেটিংস";
    if (f.server === undefined) out.push(checking("server", s));
    else if (f.server === null) out.push({ id: "server", ok: null, label: s, line: "সার্ভারে পৌঁছানো যায়নি।", fix: ["server"] });
    else if (!f.server.exists) out.push({ id: "server", ok: false, label: s, line: "নেই, তাই রিমাইন্ডার পাঠানো হবে না।", fix: ["server"] });
    else if (f.push && f.permission !== "denied" && f.server.devices === 0) {
      out.push({ id: "server", ok: false, label: s, line: "আছে, তবে এই ডিভাইসের নোটিফিকেশন সেখানে নেই। নোটিফিকেশন আবার চালু করুন।", fix: ["push"] });
    } else out.push({ id: "server", ok: true, label: s, line: "আছে।" });
  }
  return out;
}

/** "বুধ ২ ডিসে, বিকাল ৩:৩৫": a day and time where the user lives (no AM/PM). */
export function dayTimeBn(at: Date, tz?: string): string {
  return `${bn(zoneFormat("bn-BD", tz, { weekday: "short", day: "numeric", month: "short" }).format(at))}, ${bnClock(at, tz)}`;
}

/** What the reminders row is told. */
export type ReminderFacts =
  /**
   * The app after the setup: what the phone holds (local-notify.ts scheduleInfo and upcoming), over `days` days.
   * `notifications`: whether the phone shows them; undefined until read, null when the phone can't tell.
   */
  | { held: { count: number; next: Date | null } | undefined; days: number; notifications: boolean | null | undefined }
  /**
   * The setup, and the website: the first day's, worked out (delivery.ts firstReminders). `delivery`: whether
   * they reach the user (delivery.ts deliveryState; in the app the phone's permission), undefined until read.
   * `app`: the Android app, whose only way to the user is the phone's notifications.
   */
  | { first: { offset: number; items: { at: Date }[] }; delivery: Delivery | undefined; app: boolean };

/**
 * How many reminders are set and when the next one comes. Never a tick for reminders that can't reach the
 * user: with the notifications off (and on the website no email either), it says that none will come.
 */
export function remindersCheck(r: ReminderFacts, s: { deeds: number; place: boolean }, tz?: string): Check {
  const label = "রিমাইন্ডার";
  const choose: Fix[] = [...(s.place ? [] : (["place"] as Fix[])), ...(s.deeds ? [] : (["deeds"] as Fix[]))];
  if (!s.deeds || !s.place) {
    const what = !s.deeds && !s.place ? "আমল ও এলাকা" : !s.deeds ? "অন্তত একটি আমল" : "এলাকা";
    return { id: "reminders", ok: false, label, line: `${what} বেছে নিলে রিমাইন্ডার সাজানো হবে।`, fix: choose };
  }
  if ("held" in r) {
    if (r.held === undefined || r.notifications === undefined) return checking("reminders", label);
    // the row above has the button that turns them on
    if (r.notifications === false) return { id: "reminders", ok: false, label, line: "নোটিফিকেশন বন্ধ থাকায় কোনো রিমাইন্ডার আসবে না।" };
    const { count, next } = r.held;
    if (count > 0) {
      return { id: "reminders", ok: true, label, line: `সামনের ${bn(r.days)} দিনে ${bn(count)}টি সাজানো আছে।${next ? ` পরেরটি ${dayTimeBn(next, tz)}।` : ""}` };
    }
    return { id: "reminders", ok: false, label, line: `সামনের ${bn(r.days)} দিনে বেছে নেওয়া আমলের কোনো রিমাইন্ডার নেই।` };
  }
  const { offset, items } = r.first;
  if (offset < 0 || !items.length) return { id: "reminders", ok: false, label, line: "সামনে কোনো রিমাইন্ডার পাওয়া যায়নি। আমল ও এলাকা আবার দেখে নিন।", fix: ["deeds"] };
  if (r.delivery === undefined) return checking("reminders", label);
  if (r.delivery !== "on") {
    // the times are worked out, but nothing carries them: the rows above have the buttons
    const why =
      r.delivery === "pending-email"
        ? "ইমেইলে পাঠানো লিংকে ক্লিক না করা পর্যন্ত"
        : r.app
          ? "নোটিফিকেশন বন্ধ থাকায়"
          : "নোটিফিকেশন বা ইমেইল চালু না থাকায়";
    return { id: "reminders", ok: false, label, line: `সময় সাজানো আছে, কিন্তু ${why} কোনো রিমাইন্ডার আসবে না।` };
  }
  const first = items[0].at;
  const line =
    offset === 0
      ? `আজ আরও ${bn(items.length)}টি আসবে, পরেরটি ${bnClock(first, tz)}।`
      : offset === 1
        ? `আগামীকাল ${bn(items.length)}টি আসবে, প্রথমটি ${bnClock(first, tz)}।`
        : `প্রথমটি আসবে ${dayTimeBn(first, tz)}।`;
  return { id: "reminders", ok: true, label, line };
}

/** The place, and where its times come from (area-settings.tsx sourceLine): its name only, never its coordinates. */
export function placeCheck(place: { label: string } | null, source: string): Check {
  const label = "এলাকা ও নামাজের সময়";
  return place
    ? { id: "place", ok: true, label, line: `${place.label} · ${source}` }
    : { id: "place", ok: false, label, line: "এলাকা বেছে নেওয়া হয়নি।", fix: ["place"] };
}

/** Whether everything is fine: no row to set right (rows being read, or with nothing to set right, aside). */
export function allFine(checks: Check[]): boolean {
  return checks.every((c) => c.ok !== false);
}

/**
 * "পরিবারকে পাঠান": the page as plain text, for IMO or WhatsApp. Each row with ✓ (fine), ✗ (to set right)
 * or • (nothing to set right), as the page says it; rows still being read are left out.
 */
export function statusText(checks: Check[], now: Date, tz?: string): string {
  const rows = checks.filter((c) => c.line !== CHECKING).map((c) => `${c.ok === true ? "✓" : c.ok === false ? "✗" : "•"} ${c.label}: ${c.line}`);
  return [`তাযকিরাহ: সব ঠিক আছে কি না (${dayTimeBn(now, tz)})`, "", ...rows].join("\n");
}
