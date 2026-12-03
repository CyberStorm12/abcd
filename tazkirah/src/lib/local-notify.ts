"use client";

/**
 * Reminders in the Android app: the same schedule and the same verified passages as the server,
 * worked out on the phone (notify-plan.ts) and handed to Android's own reminder chain
 * (android/.../ReminderStore.java), which delivers every one when it is due, offline and with the
 * app closed. LocalNotifications is left with the permission, the channel, and clearing what
 * version 1.0.9 scheduled through it.
 */
import { LocalNotifications } from "@capacitor/local-notifications";
import type { PermissionState } from "@capacitor/core";
import type { Library } from "@/content/library-types";
import { getAppState, needsSetup, setAppHook, update } from "./store";
import { getJson } from "./app-data";
import { ReminderOverlay, type OverlayReminder, type ScheduledReminder } from "./overlay";
import { buildPlan, placeDay, serialized, shouldRefresh, testReminder, TEST_SECONDS, type Arranged } from "./notify-plan";
import { handPhone } from "./phone-care";
import { handWidget } from "./widget-native";
import { PRAYER_DEEDS } from "./schedule";

export { notificationId } from "./notify-plan";

const CHANNEL = "reminders";
/** Set once what 1.0.9 scheduled through LocalNotifications has been cancelled. */
const LEGACY_CLEARED = "tazkirah:ln-cleared";

/** The verified passages. getJson keeps a good load for the session and forgets a failed one, so the next run tries again. */
export const loadLibrary = () => getJson<Library>("/data/library.json");

/** Whether the phone shows the app's reminders: the permission, with the reminder channel turned off counting as denied. */
async function liveDisplay(): Promise<PermissionState> {
  const { display } = await LocalNotifications.checkPermissions();
  if (display !== "granted") return display;
  try {
    return (await ReminderOverlay.status()).notifications === false ? "denied" : display;
  } catch {
    return display;
  }
}

/** `display`: "granted" only while the reminders can show (see liveDisplay); `exact`: "Alarms & reminders" (Android 12+). */
export async function permissionState(): Promise<{ display: PermissionState; exact: string }> {
  const display = await liveDisplay();
  let exact: string = "granted";
  try {
    exact = (await LocalNotifications.checkExactNotificationSetting()).exact_alarm;
  } catch {
    /* older Android: exact alarms always allowed */
  }
  return { display, exact };
}

/** Keeps app.push equal to whether the phone shows the reminders (home and the setup read it), and returns that state. */
export async function syncPermission(): Promise<PermissionState> {
  const display = await liveDisplay();
  const on = display === "granted";
  // no sync: a change of `push` itself arranges nothing
  if (getAppState().push !== on) update((s) => ({ ...s, push: on }));
  return display;
}

export async function ensureChannel() {
  await LocalNotifications.createChannel({
    id: CHANNEL,
    name: "আমলের রিমাইন্ডার",
    description: "নামাজের ওয়াক্তে ও বেছে নেওয়া সময়ে কুরআন-হাদিসের উদ্ধৃতি",
    importance: 4,
    visibility: 1,
    vibration: true,
    lights: true,
    lightColor: "#1d4f3e",
  }).catch(() => {
    /* channels exist only on Android 8+; elsewhere the default is used */
  });
}

/** Asks for the notification permission (Android shows its dialog only while it may), then arranges the reminders. */
export async function requestNotifications(): Promise<boolean> {
  try {
    await LocalNotifications.requestPermissions();
  } catch {
    /* the live state below tells what came of it */
  }
  await ensureChannel();
  if ((await syncPermission()) !== "granted") return false;
  await reschedule().catch(() => 0);
  return true;
}

export async function openExactAlarmSettings() {
  try {
    await LocalNotifications.changeExactNotificationSetting();
  } catch {
    /* not needed on this Android version */
  }
}

/** What the last arrangement went by (see shouldRefresh). */
let last: Arranged | null = null;
/** What was last handed to Android, for when it can't be asked. */
let handed: OverlayReminder[] = [];
const changeListeners = new Set<() => void>();

/** `cb` runs after every successful reschedule (the phone may hold other reminders now). Returns the unsubscribe. */
export function onScheduleChange(cb: () => void): () => void {
  changeListeners.add(cb);
  return () => {
    changeListeners.delete(cb);
  };
}

const arranging = serialized(arrange, () => {
  for (const cb of [...changeListeners]) {
    try {
      cb();
    } catch {
      /* one listener's error doesn't keep the others from hearing */
    }
  }
});

/**
 * Hands Android every reminder of the coming weeks (notify-plan.ts), replacing what it holds: on
 * every start of the app, on every change, and on coming back to it after a while (wake). Nothing
 * is armed while the setup is unfinished or the phone shows no notifications. The Fajr and sehri
 * alarms and the jamaat silence go with them (phone-care.ts handPhone). A call during a run
 * gets one more run after it, shared by every call meanwhile. Resolves how many reminders the phone
 * holds now; rejects when they couldn't be handed over, and the phone then keeps the ones it had.
 */
export function reschedule(): Promise<number> {
  return arranging.call();
}

async function arrange(): Promise<number> {
  const display = await syncPermission();
  const s = getAppState();
  const now = new Date();
  // the home-screen widget's days, from the state as it is now (widget-native.ts)
  void handWidget(s, now);
  const mark: Arranged = { at: now.getTime(), day: placeDay(s.settings, now), display };
  // the alarms only with notifications (an alarm is stopped from its screen or notification); the silence needs none
  await handPhone(s, now, { alarms: !needsSetup(s) && display === "granted", quiet: !needsSetup(s) });
  if (needsSetup(s) || display !== "granted") {
    await ReminderOverlay.clear();
    await clearLegacy().catch(() => {});
    return settled(mark, []);
  }
  const plan = buildPlan(s, await loadLibrary(), now);
  await ReminderOverlay.schedule({ reminders: plan.reminders, until: plan.until });
  // only now that the phone holds the new list: 1.0.9's alarms would double it
  await clearLegacy().catch(() => {});
  return settled(mark, plan.reminders);
}

function settled(mark: Arranged, list: OverlayReminder[]): number {
  last = mark;
  handed = list;
  return list.length;
}

/** Cancels what 1.0.9 scheduled through LocalNotifications: the phone's own chain delivers every reminder now. */
async function clearLegacy() {
  try {
    if (localStorage.getItem(LEGACY_CLEARED)) return;
  } catch {
    /* storage unavailable: look every time */
  }
  const { notifications } = await LocalNotifications.getPending();
  if (notifications.length) await LocalNotifications.cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
  try {
    localStorage.setItem(LEGACY_CLEARED, "1");
  } catch {
    /* as above */
  }
}

/**
 * The app is in front again: app.push follows the permission, and the reminders are arranged again
 * if it has been a while, the day has changed where the user lives, or the permission has.
 */
async function wake() {
  const pending = arranging.pending();
  if (pending) await pending.catch(() => 0);
  const display = await syncPermission();
  if (arranging.pending()) return; // started meanwhile, with the state as it is now
  const s = getAppState();
  const now = new Date();
  // the widget's days start from today: back after midnight, they move on with it (widget-native.ts)
  void handWidget(s, now);
  if (shouldRefresh(last, now.getTime(), placeDay(s.settings, now), display)) await reschedule();
}

/** What the phone holds of the reminders still to come: how many, the last one's time, and the first `limit`. */
async function held(limit: number): Promise<{ count: number; until: number | null; reminders: ScheduledReminder[] }> {
  const pending = arranging.pending();
  if (pending) await pending.catch(() => 0);
  try {
    return await ReminderOverlay.list({ limit });
  } catch {
    const now = Date.now();
    const future = handed.filter((r) => r.at > now);
    return { count: future.length, until: future.length ? future[future.length - 1].at : null, reminders: future.slice(0, limit) };
  }
}

/** The next `limit` reminders the phone will deliver (none already past). */
export async function upcoming(limit = 12): Promise<{ id: number; title: string; body: string; at: Date; url?: string }[]> {
  const { reminders } = await held(Math.max(0, Math.floor(limit)));
  return reminders.map((r) => ({ id: r.id, title: r.title, body: r.body, at: new Date(r.at), url: r.url || undefined }));
}

/** How many reminders the phone will still deliver, and when the last of them is. */
export async function scheduleInfo(): Promise<{ count: number; until: Date | null }> {
  const { count, until } = await held(0);
  return { count, until: until ? new Date(until) : null };
}

export type TestResult = { sent: boolean; overlay: boolean; recite: boolean; reason?: "permission" | "no-deeds" | "error" };

/**
 * A sample reminder TEST_SECONDS from now (notify-plan.ts testReminder), which the phone delivers
 * just as it does a scheduled one: its notification and, per the settings, the full-screen view and
 * the audio. A reschedule meanwhile doesn't touch it. `kind`: an ayah or a hadith, so its audio can
 * be heard; `prayer`: one of the prayers' deeds if the user has one, so its title is said (AppState.sayTitle).
 * It never asks for a permission; without one it says so in `reason`.
 */
export async function sendTest(opts: { kind?: "quran" | "hadith"; prayer?: boolean } = {}): Promise<TestResult> {
  const no = (reason: NonNullable<TestResult["reason"]>): TestResult => ({ sent: false, overlay: false, recite: false, reason });
  try {
    if (!getAppState().settings.deeds.length) return no("no-deeds");
    if ((await syncPermission()) !== "granted") return no("permission");
    const s = getAppState();
    // the prayers' deeds first: the sample is then one of theirs
    const deeds = opts.prayer ? [...s.settings.deeds].sort((a, b) => Number(PRAYER_DEEDS.has(b)) - Number(PRAYER_DEEDS.has(a))) : s.settings.deeds;
    const reminder = testReminder({ ...s, settings: { ...s.settings, deeds } }, await loadLibrary(), new Date(), opts.kind);
    if (!reminder) return no("no-deeds");
    await ensureChannel();
    await ReminderOverlay.test({ seconds: TEST_SECONDS, reminder });
    const said = (s.sayTitle === "first" || s.sayTitle === "only") && PRAYER_DEEDS.has(new URLSearchParams(reminder.url.split("?")[1] ?? "").get("d") ?? "");
    return { sent: true, overlay: reminder.screen, recite: Boolean(reminder.audio?.length || reminder.speak || said) };
  } catch {
    return no("error");
  }
}

let started = false;
/** Called once by the app shell: taps on reminders, and the reminders arranged on start, on every change and on coming back. */
export function startLocalReminders(navigate: (url: string) => void) {
  if (started) return;
  started = true;
  // a failed run leaves the phone the reminders it had; the next start, change or return tries again
  const quiet = () => {};
  // first, so that a tap or a return that comes meanwhile waits for it rather than starting another
  void reschedule().catch(quiet);
  void ensureChannel();
  const open = (url: string | undefined) => {
    if (url) navigate(url);
    void wake().catch(quiet);
  };
  // a reminder's notification, or "পুরো পাঠ দেখুন" on the full-screen one
  void ReminderOverlay.addListener("open", ({ url }) => open(url)).catch(quiet);
  // a notification 1.0.9 left in the shade
  void LocalNotifications.addListener("localNotificationActionPerformed", (action) =>
    open((action.notification.extra as { url?: string } | undefined)?.url),
  ).catch(quiet);
  let timer: ReturnType<typeof setTimeout> | undefined;
  setAppHook(() => {
    clearTimeout(timer);
    timer = setTimeout(() => void reschedule().catch(quiet), 600);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void wake().catch(quiet);
  });
  void import("@capacitor/app")
    .then(({ App }) => App.addListener("resume", () => void wake().catch(quiet)))
    .catch(quiet);
}
