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
import { ReminderOverlay, overlayStatus, type OverlayReminder } from "./overlay";
import { TONE_LABEL } from "./tone";
import { recitationOf } from "./recitation";
import type { LibraryPassage } from "@/content/library-types";
import type { Occurrence } from "./schedule";

const CHANNEL = "reminders";
const DAYS_AHEAD = 30;
/** Full-screen reminders are handed to Android for this many days (the app refreshes them on every start). */
const OVERLAY_DAYS = 14;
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

/**
 * What Android does for a reminder besides its notification: cover the screen with the same verified
 * passage (full-screen setting), recite it if it is from the Quran (recitation setting), and read its
 * Bengali text aloud (Bengali-reading setting) — the same words the screen shows.
 */
function overlayOf(id: number, o: Pick<Occurrence, "deedId" | "prayer" | "kind">, at: Date, passage: LibraryPassage): OverlayReminder {
  const s = getAppState();
  const translation = s.settings.translation;
  const audio = s.recite && passage.kind === "quran" ? recitationOf(passage.ref) : [];
  return {
    id,
    at: at.getTime(),
    title: reminderTitle(o),
    deed: DEED_BY_ID[o.deedId]?.title ?? "তাযকিরাহ",
    text: fullQuote(passage, translation),
    citation: passage.citation,
    tone: passage.tone,
    toneLabel: TONE_LABEL[passage.tone],
    url: reminderUrl(o, passage.ref),
    screen: s.overlay,
    ...(audio.length ? { audio } : {}),
    ...(s.speak ? { speak: true } : {}),
  };
}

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
        extra: { url: reminderUrl(o, passage.ref), overlay: overlayOf(notificationId(o.slot), o, o.at, passage) },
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
      const list = await buildSchedule();
      if (display === "granted" && list.length) await LocalNotifications.schedule({ notifications: list });
      await syncOverlay(list);
      return display === "granted" ? list.length : 0;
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

/** Hands the coming reminders to Android, for the full-screen view and the audio — or clears them when all are off. */
async function syncOverlay(list: LocalNotificationSchema[]) {
  try {
    if (!(await overlayStatus()).available) return;
    const s = getAppState();
    if (!s.overlay && !s.recite && !s.speak) return void (await ReminderOverlay.clear());
    const until = Date.now() + OVERLAY_DAYS * 86_400_000;
    const reminders = list
      .map((n) => (n.extra as { overlay?: OverlayReminder } | undefined)?.overlay)
      .filter((r): r is OverlayReminder => Boolean(r) && r!.at <= until && (r!.screen || Boolean(r!.audio?.length) || Boolean(r!.speak)));
    await ReminderOverlay.schedule({ reminders });
  } catch {
    /* only available in the Android app */
  }
}

export async function upcoming(limit = 12) {
  const { notifications } = await LocalNotifications.getPending();
  return notifications
    .map((n) => ({ id: n.id, title: n.title, body: n.body, at: new Date(n.schedule?.at ?? 0), url: (n.extra as { url?: string } | undefined)?.url }))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, limit);
}

const TEST_SECONDS = 10;

/** An ayah or a hadith from the chosen deeds (in the chosen tone if there is one), for trying the audio. */
function sampleOf(lib: Library, deeds: string[], tone: string, kind: "quran" | "hadith") {
  for (const strict of [true, false]) {
    for (const deedId of [...deeds, ...Object.keys(lib.deeds)]) {
      const p = (lib.deeds[deedId] ?? []).find((x) => x.kind === kind && (!strict || tone === "both" || x.tone === tone));
      if (p) return { deedId, passage: p };
    }
  }
  return null;
}

/**
 * A real reminder for the first chosen deed, ten seconds from now — as a notification and, if on,
 * over the screen. `kind`: an ayah or a hadith, so its audio can be heard.
 */
export async function sendTest(opts: { kind?: "quran" | "hadith" } = {}): Promise<{ sent: boolean; overlay: boolean; recite: boolean }> {
  const s = getAppState();
  const lib = await loadLibrary();
  const sample = opts.kind ? sampleOf(lib, s.settings.deeds, s.settings.tone, opts.kind) : null;
  const deedId = sample?.deedId ?? s.settings.deeds[0];
  const passages = deedId ? lib.deeds[deedId] : undefined;
  if (!deedId || !passages?.length) return { sent: false, overlay: false, recite: false };
  const o = { deedId, prayer: deedId === "salah" ? ("asr" as const) : undefined, kind: "main" as const };
  const passage = sample?.passage ?? pickPassage(passages, s.settings.tone, o.prayer, dayNumber(new Date()));
  const quote = `“${shortQuote(passage, s.settings.translation)}” — ${passage.citation}`;
  const full = `“${fullQuote(passage, s.settings.translation)}” — ${passage.citation}`;
  const at = new Date(Date.now() + TEST_SECONDS * 1000);
  const native = overlayOf(7, o, at, passage);
  let overlay = false;
  let recite = false;
  if ((native.screen || native.audio || native.speak) && (await overlayStatus()).available) {
    await ReminderOverlay.test({ seconds: TEST_SECONDS, reminder: native });
    overlay = native.screen;
    recite = Boolean(native.audio || native.speak);
  }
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
        schedule: { at, allowWhileIdle: true },
        extra: { url: reminderUrl(o, passage.ref) },
      },
    ],
  });
  return { sent: true, overlay, recite };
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
  // "পুরো পাঠ দেখুন" on the full-screen reminder
  void ReminderOverlay.addListener("open", ({ url }) => url && navigate(url)).catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  setAppHook(() => {
    clearTimeout(timer);
    timer = setTimeout(() => void reschedule(), 600);
  });
  void ensureChannel().then(() => reschedule());
}
