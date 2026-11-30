"use client";

/**
 * On-device reminders for the Android app: the same schedule and the same
 * verified passages as the server, delivered as local notifications so they
 * work offline and need no server.
 */
import { LocalNotifications, type LocalNotificationSchema } from "@capacitor/local-notifications";
import type { Library } from "@/content/library-types";
import { DEED_BY_ID } from "@/content/deeds";
import { getAppState, setAppHook, update } from "./store";
import { occurrencesOn, passagesForDay, pickPassage } from "./schedule";
import { fullQuote, reminderTitle, reminderUrl, shortQuote } from "./message";
import { addDays, ymdIn } from "./time";
import { getJson } from "./app-data";

const CHANNEL = "reminders";
const DAYS_AHEAD = 30;
const MAX_SCHEDULED = 450; // Android allows at most 500 alarms per app

let library: Promise<Library> | null = null;
export const loadLibrary = () => (library ??= getJson<Library>("/data/library.json"));

/** Stable positive 31-bit id per reminder slot, so rescheduling replaces rather than duplicates. */
export function notificationId(slot: string): number {
  let h = 2166136261;
  for (let i = 0; i < slot.length; i++) h = Math.imul(h ^ slot.charCodeAt(i), 16777619);
  return (h >>> 1) || 1;
}

/** Day number, so each day of the week gets a different passage. */
const dayNumber = (d: Date) => Math.floor(d.getTime() / 86_400_000);

export async function permissionState() {
  const p = await LocalNotifications.checkPermissions();
  let exact: string = "granted";
  try {
    exact = (await LocalNotifications.checkExactNotificationSetting()).exact_alarm;
  } catch {
    /* older Android: exact alarms always allowed */
  }
  return { display: p.display, exact };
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

export async function requestNotifications(): Promise<boolean> {
  const p = await LocalNotifications.requestPermissions();
  if (p.display !== "granted") return false;
  await ensureChannel();
  update((s) => ({ ...s, push: true }));
  await reschedule();
  return true;
}

export async function openExactAlarmSettings() {
  try {
    await LocalNotifications.changeExactNotificationSetting();
  } catch {
    /* not needed on this Android version */
  }
}

/** The notifications that the current settings produce for the next 30 days (or until the alarm cap). */
export async function buildSchedule(now = new Date()): Promise<LocalNotificationSchema[]> {
  const s = getAppState();
  if (!s.settings.place || !s.settings.deeds.length) return []; // deeds + place are chosen before the notification step
  const lib = await loadLibrary();
  const today = ymdIn(now, s.settings.place.tz);
  const out: LocalNotificationSchema[] = [];
  for (let i = 0; i < DAYS_AHEAD && out.length < MAX_SCHEDULED; i++) {
    const day = addDays(today, i);
    const occ = occurrencesOn(s.settings, day);
    const chosen = passagesForDay(occ, lib.deeds, s.settings.tone, day);
    for (const [k, o] of occ.entries()) {
      if (o.at <= now) continue;
      if (o.kind === "followup" && o.prayer && (s.tracks[o.day] ?? []).includes(o.prayer)) continue;
      const passage = chosen[k];
      if (!passage) continue;
      const quote = `“${shortQuote(passage, s.settings.translation)}” — ${passage.citation}`;
      out.push({
        id: notificationId(o.slot),
        channelId: CHANNEL,
        title: reminderTitle(o),
        body: quote,
        largeBody: `“${fullQuote(passage, s.settings.translation)}” — ${passage.citation}`,
        summaryText: DEED_BY_ID[o.deedId]?.title,
        smallIcon: "ic_stat_tazkirah",
        iconColor: "#1d4f3e",
        schedule: { at: o.at, allowWhileIdle: true },
        extra: { url: reminderUrl(o, passage.ref) },
      });
      if (out.length >= MAX_SCHEDULED) break;
    }
  }
  return out;
}

let running: Promise<number> | null = null;
let again = false;

/** Cancels everything pending and schedules the coming weeks afresh (on every app start and change). */
export async function reschedule(): Promise<number> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      const { display } = await LocalNotifications.checkPermissions();
      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length) {
        await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
      }
      if (display !== "granted") return 0;
      const list = await buildSchedule();
      if (list.length) await LocalNotifications.schedule({ notifications: list });
      return list.length;
    } finally {
      running = null;
    }
  })();
  const n = await running;
  if (again) {
    again = false;
    return reschedule();
  }
  return n;
}

export async function upcoming(limit = 12) {
  const { notifications } = await LocalNotifications.getPending();
  return notifications
    .map((n) => ({ id: n.id, title: n.title, body: n.body, at: new Date(n.schedule?.at ?? 0), url: (n.extra as { url?: string } | undefined)?.url }))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, limit);
}

/** A real reminder for the first chosen deed, five seconds from now. */
export async function sendTest() {
  const s = getAppState();
  const deedId = s.settings.deeds[0];
  const lib = await loadLibrary();
  const passages = deedId ? lib.deeds[deedId] : undefined;
  if (!deedId || !passages?.length) return false;
  const o = { deedId, prayer: deedId === "salah" ? ("asr" as const) : undefined, kind: "main" as const };
  const passage = pickPassage(passages, s.settings.tone, o.prayer, dayNumber(new Date()));
  const quote = `“${shortQuote(passage, s.settings.translation)}” — ${passage.citation}`;
  const full = `“${fullQuote(passage, s.settings.translation)}” — ${passage.citation}`;
  await ensureChannel();
  await LocalNotifications.schedule({
    notifications: [
      {
        id: 7,
        channelId: CHANNEL,
        title: reminderTitle(o),
        body: quote,
        largeBody: full,
        smallIcon: "ic_stat_tazkirah",
        iconColor: "#1d4f3e",
        schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
        extra: { url: reminderUrl(o, passage.ref) },
      },
    ],
  });
  return true;
}

let started = false;
/** Called once by the app shell: tap handling, rescheduling on change and on start. */
export function startLocalReminders(navigate: (url: string) => void) {
  if (started) return;
  started = true;
  void LocalNotifications.addListener("localNotificationActionPerformed", (action) => {
    const url = (action.notification.extra as { url?: string } | undefined)?.url;
    if (url) navigate(url);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  setAppHook(() => {
    clearTimeout(timer);
    timer = setTimeout(() => void reschedule(), 600);
  });
  void ensureChannel().then(() => reschedule());
}
