import { createHash } from "node:crypto";
import { DEED_BY_ID } from "@/content/deeds";
import { doneKey, occurrencesOn, passagesForDay, pickPassage, type Occurrence } from "@/lib/schedule";
import type { LibraryPassage } from "@/content/library-types";
import { fullQuote, passageBn, reminderTitle, reminderUrl, type ReminderOf } from "@/lib/message";
import { addDays, ymdIn } from "@/lib/time";
import { config, pushConfigured } from "./config";
import {
  addInbox,
  claimSlot,
  deliverableProfiles,
  dropAttempts,
  endAttempt,
  isTracked,
  nextRotation,
  prune,
  pushSubsFor,
  retryAttempt,
  startAttempts,
  takeAttempts,
  wasSent,
  type ProfileRow,
  type PushSubRow,
} from "./appdb";
import { getLibrary } from "./library";
import { pushReady, pushTo, type PushPayload } from "./push";
import { isTransientMailError, mailFromProblem, mailReady, reminderEmail, sendMail } from "./mailer";

/** Reminders up to this late are still sent (covers restarts, missed passes and retries). */
const GRACE_MS = 15 * 60_000;
/**
 * A pass also looks back to where the previous one began, but never further than GRACE_MS: a reminder
 * later than that would say something no longer true ("সাহরির সময়" after Fajr, "২০ মিনিট বাকি" after the
 * prayer's end). The watchdog starts a pass at least every few minutes, so a slow pass stays within it.
 */
const MAX_CATCHUP_MS = GRACE_MS;
/** Reminders being sent at the same time. */
const CONCURRENCY = 8;
/** Tries per channel of a reminder, and the wait before each next one: 30 s, 1, 2, 4 minutes (all within GRACE_MS). */
const MAX_TRIES = 5;
const retryDelay = (tries: number) => Math.min(30_000 * 2 ** (tries - 1), 4 * 60_000);
/** A pass's hold on the channels it is sending; after a crash, a later pass takes them up once it runs out. */
const LEASE_MS = 2 * 60_000;
/** A pass running longer than this is taken to be stuck, and the next one starts anyway (claims keep reminders from going twice). */
const WATCHDOG_MS = 5 * 60_000;

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

type Message = {
  title: string;
  url: string;
  ref: string;
  push: PushPayload;
  email: () => { subject: string; html: string; text: string; unsubscribeUrl: string };
};

/**
 * Everything one reminder says, for each channel; null when its deed or passages are missing. `o` is what
 * the reminder is for (`day`, Occurrence.day, goes into a prayer's link; an occasion into its own).
 */
function compose(profile: ProfileRow, o: ReminderOf, chosen?: LibraryPassage | null, test = false, titleOverride?: string): Message | null {
  const deed = own(DEED_BY_ID, o.deedId) ? DEED_BY_ID[o.deedId] : undefined;
  const lib = getLibrary().deeds;
  const list = own(lib, o.deedId) ? lib[o.deedId] : undefined;
  if (!deed || !list?.length) return null;
  const s = profile.settings;
  const passage = chosen ?? pickPassage(list, s.tone, o.prayer, nextRotation(profile.id, o.deedId), o.occasion);
  const title = titleOverride ?? reminderTitle(o);
  // a sample reminder's page marks nothing as prayed
  const url = `${reminderUrl(o, passage.ref)}${test ? "&test=1" : ""}`;
  // the whole excerpt (or ayah), as on the phone: a warning's consequence often comes at its end
  const body = `“${fullQuote(passage, s.translation)}” — ${passage.citation}`;
  return {
    title,
    url,
    ref: passage.ref,
    // one per moment: an odd night's reminder doesn't replace that evening's tarawih one in the tray, nor
    // one fast's another's (two white days reminded at once, schedule.ts)
    push: { title, body, url, tag: `${o.deedId}-${o.prayer ?? o.occasion ?? ""}${!o.prayer && o.occasion && o.hijri ? `-${o.hijri.day}` : ""}-${o.kind}` },
    email: () => {
      const unsubscribeUrl = `${config.appUrl}/api/email/unsubscribe?token=${encodeURIComponent(profile.email_token ?? "")}`;
      const { html, text } = reminderEmail({
        title,
        passage,
        bnText: passageBn(passage, s.translation),
        url: `${config.appUrl}${url}`,
        unsubscribeUrl,
        deedTitle: deed.title,
      });
      return { subject: `${title} · ${passage.citation}`, html, text, unsubscribeUrl };
    },
  };
}

// A reminder's channels: "email", and "push:<hash>" for each device.
const deviceChannel = (endpoint: string) => `push:${createHash("sha256").update(endpoint).digest("hex").slice(0, 16)}`;
const emailOn = (p: ProfileRow) => p.email_status === "verified" && Boolean(p.email && p.email_token) && mailReady();
const devicesOf = (profileId: string) => new Map(pushSubsFor(profileId).map((sub) => [deviceChannel(sub.endpoint), sub]));

function channelsOf(profile: ProfileRow): string[] {
  const out = pushReady() ? [...devicesOf(profile.id).keys()] : [];
  if (emailOn(profile)) out.push("email");
  return out;
}

type Sent = { channel: string; ok: boolean; transient: boolean; reason: string };

async function sendTo(profile: ProfileRow, channel: string, msg: Message, devices: Map<string, PushSubRow>): Promise<Sent> {
  if (channel === "email") {
    if (!emailOn(profile)) return { channel, ok: false, transient: false, reason: "email is off" };
    try {
      await sendMail({ to: profile.email!, ...msg.email() });
      return { channel, ok: true, transient: false, reason: "" };
    } catch (err) {
      return { channel, ok: false, transient: isTransientMailError(err), reason: `email: ${(err as Error).message}` };
    }
  }
  const sub = devices.get(channel);
  if (!sub) return { channel, ok: false, transient: false, reason: "push: the device is no longer registered" };
  try {
    const r = await pushTo(sub, msg.push);
    return r.ok ? { channel, ok: true, transient: false, reason: "" } : { channel, ok: false, transient: r.transient, reason: `push: ${r.reason}` };
  } catch (err) {
    return { channel, ok: false, transient: true, reason: `push: ${(err as Error).message}` };
  }
}

export type DeliveryResult = { push: number; email: boolean; title: string; ref: string; channels: number };

/**
 * Sends one reminder right away through every channel the profile has (the test button): no claim, no
 * retries. `channels` is how many there were to try. null when the deed has no passages.
 */
export async function deliver(
  profile: ProfileRow,
  o: ReminderOf,
  chosen?: LibraryPassage | null,
  opts: { test?: boolean; title?: string } = {},
): Promise<DeliveryResult | null> {
  const msg = compose(profile, o, chosen, opts.test, opts.title);
  if (!msg) return null;
  const channels = channelsOf(profile);
  const devices = devicesOf(profile.id);
  const results = await Promise.all(channels.map((c) => sendTo(profile, c, msg, devices)));
  for (const r of results) if (!r.ok) console.error("[scheduler]", profile.id, r.reason);
  const push = results.filter((r) => r.ok && r.channel !== "email").length;
  const email = results.some((r) => r.ok && r.channel === "email");
  if (push || email) addInbox(profile.id, { deed: o.deedId, ref: msg.ref, title: msg.title, url: msg.url });
  return { push, email, title: msg.title, ref: msg.ref, channels: channels.length };
}

type Due = Occurrence & { passage: LibraryPassage | null };

/** Whether the user has said this reminder is no longer needed: its prayer ticked (a follow-up), its deed marked "আজ করেছি" that day. */
function markedDone(profileId: string, o: Due): boolean {
  if (o.kind === "followup") return Boolean(o.prayer) && isTracked(profileId, o.day, `salah:${o.prayer}`);
  const key = doneKey(o);
  return key !== null && isTracked(profileId, o.day, `done:${key}`);
}

/**
 * One due reminder of one profile. The first pass to claim its slot sends it through every channel;
 * a channel that fails for now (a 4xx from SMTP, a busy push service, no answer) is tried again by later
 * passes within GRACE_MS, up to MAX_TRIES times. True the first time any channel delivers it: then it is
 * counted, and goes into the profile's list of sent reminders.
 */
async function remind(profile: ProfileRow, o: Due, clock: () => number): Promise<boolean> {
  const { id } = profile;
  if (markedDone(id, o)) {
    dropAttempts(id, o.slot);
    return false;
  }
  let todo: { channel: string; tries: number }[];
  if (claimSlot(id, o.slot)) {
    todo = channelsOf(profile).map((channel) => ({ channel, tries: 1 }));
    startAttempts(id, o.slot, todo.map((t) => t.channel), clock() + LEASE_MS);
  } else {
    todo = takeAttempts(id, o.slot, clock(), clock() + LEASE_MS, MAX_TRIES);
  }
  if (!todo.length) return false;
  const msg = compose(profile, o, o.passage);
  if (!msg) {
    dropAttempts(id, o.slot);
    return false;
  }
  const devices = devicesOf(id);
  const results = await Promise.all(todo.map((t) => sendTo(profile, t.channel, msg, devices)));
  let delivered = false;
  let pending = false;
  results.forEach((r, i) => {
    if (r.ok) {
      delivered = true;
      endAttempt(id, o.slot, r.channel);
    } else if (r.transient && retryAttempt(id, o.slot, r.channel, clock() + retryDelay(todo[i].tries), MAX_TRIES)) {
      pending = true;
      console.warn("[scheduler]", id, o.slot, r.reason, "(will try again)");
    } else {
      endAttempt(id, o.slot, r.channel);
      console.error("[scheduler]", id, o.slot, r.reason, r.transient ? `(gave up after ${todo[i].tries} tries)` : "");
    }
  });
  if (delivered && claimSlot(id, `${o.slot}|inbox`)) {
    addInbox(id, { deed: o.deedId, ref: msg.ref, title: msg.title, url: msg.url });
    return true;
  }
  if (!delivered && !pending && !wasSent(id, `${o.slot}|inbox`)) console.error("[scheduler]", id, o.slot, "was not delivered");
  return false;
}

/** Runs `jobs` with at most `size` at a time. */
async function inParallel<T>(jobs: (() => Promise<T>)[], size: number): Promise<T[]> {
  const out: T[] = [];
  let next = 0;
  const lane = async () => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await jobs[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, lane));
  return out;
}

declare global {
  var __tazkirahScheduler: ReturnType<typeof setInterval> | undefined;
  var __tazkirahChecked: boolean | undefined;
  /** When the last pass began, when the running one began (0: none), when housekeeping last ran. */
  var __tazkirahPasses: { last: number; running: number; pruned: number } | undefined;
}
// on globalThis: Next.js may load this module once for the scheduler and again for /api/cron
const passes = (globalThis.__tazkirahPasses ??= { last: 0, running: 0, pruned: 0 });

/** Where a pass at `t` starts looking: GRACE_MS back (MAX_CATCHUP_MS, see there). */
function windowStart(t: number): number {
  const from = passes.last && passes.last < t ? Math.min(passes.last, t - GRACE_MS) : t - GRACE_MS;
  return Math.max(from, t - MAX_CATCHUP_MS);
}

/** One scheduler pass: send everything that became due since the last pass. Returns how many reminders went out. */
export async function tick(now = new Date()): Promise<number> {
  const t = now.getTime();
  const from = windowStart(t);
  passes.last = Math.max(passes.last, t);
  // the pass's time as it goes on (`now` may be given, as in tests)
  const started = Date.now();
  const clock = () => t + (Date.now() - started);
  const lib = getLibrary().deeds;
  const jobs: (() => Promise<boolean>)[] = [];
  for (const profile of deliverableProfiles()) {
    // one profile's bad data must not stop everyone else's reminders
    try {
      const s = profile.settings;
      if (!s.place || !s.deeds.length) continue;
      const today = ymdIn(now, s.place.tz);
      // yesterday's late reminders, and tomorrow's early ones: far north in summer, the last third of the
      // night that belongs to tomorrow begins before midnight. Same rotation as the phone app.
      const due = [addDays(today, -1), today, addDays(today, 1)].flatMap((day) => {
        const occ = occurrencesOn(s, day);
        const chosen = passagesForDay(occ, lib, s.tone, day);
        return occ.map((o, k): Due => ({ ...o, passage: chosen[k] }));
      });
      for (const o of due) {
        if (o.at.getTime() <= from || o.at.getTime() > t) continue;
        jobs.push(() =>
          remind(profile, o, clock).catch((err) => {
            console.error("[scheduler]", profile.id, o.slot, (err as Error).message);
            return false;
          }),
        );
      }
    } catch (err) {
      console.error("[scheduler] profile", profile.id, (err as Error).message);
    }
  }
  return (await inParallel(jobs, CONCURRENCY)).filter(Boolean).length;
}

/**
 * A pass for the in-process scheduler, the worker and /api/cron: null when another is still running,
 * unless that one has been at it for WATCHDOG_MS. Also does the housekeeping every 6 hours.
 */
export async function runTick(): Promise<number | null> {
  const started = Date.now();
  if (passes.running && started - passes.running < WATCHDOG_MS) return null;
  if (passes.running) console.error(`[scheduler] the previous pass has run for ${Math.round((started - passes.running) / 1000)}s; starting another`);
  passes.running = started;
  try {
    if (started - passes.pruned > 6 * 3600_000) {
      passes.pruned = started;
      try {
        prune();
      } catch (err) {
        console.error("[scheduler] prune", (err as Error).message);
      }
    }
    return await tick(new Date(started));
  } finally {
    if (passes.running === started) passes.running = 0;
  }
}

/**
 * Logs where reminders can go, and an error for each setting that keeps them from going. Push and email
 * are checked on their own: a mistake in one leaves the other working.
 */
export function checkConfig(): { push: boolean; email: "smtp" | "outbox" | "off" } {
  const push = pushReady();
  const email = config.smtpUrl ? "smtp" : config.mailOutbox ? "outbox" : "off";
  const from = mailFromProblem();
  if (from) console.error("[config]", from);
  console.log(
    `[config] ${config.appUrl} · web push: ${push ? "on" : pushConfigured() ? "off (invalid VAPID settings)" : "off (no VAPID keys)"}` +
      ` · email: ${email === "smtp" ? "SMTP" : email === "outbox" ? "written to .mail-outbox/ (no SMTP_URL)" : "off (no SMTP_URL)"}`,
  );
  return { push, email };
}

/** Called once when the server starts (instrumentation.ts). */
export function startScheduler() {
  if (!globalThis.__tazkirahChecked) {
    globalThis.__tazkirahChecked = true;
    checkConfig();
  }
  if (!config.schedulerEnabled || globalThis.__tazkirahScheduler) return;
  const run = async () => {
    try {
      const n = await runTick();
      if (n) console.log(`[scheduler] sent ${n} reminder(s)`);
    } catch (err) {
      console.error("[scheduler]", err);
    }
  };
  globalThis.__tazkirahScheduler = setInterval(run, 30_000);
  void run();
  console.log("[scheduler] started (every 30s)");
}
