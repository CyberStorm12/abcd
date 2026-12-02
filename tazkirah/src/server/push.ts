import https from "node:https";
import { ECDH } from "node:crypto";
import * as webpush from "web-push";
import { config, pushConfigured } from "./config";
import { pushSubFailed, pushSubOk, removePushSub, type PushSubRow } from "./appdb";

let vapid: "unchecked" | "ok" | "invalid" = "unchecked";

/**
 * Web push can go out: the VAPID keys are set and valid. Invalid ones (a subject without mailto:, a key
 * pasted wrong) turn push off with one error in the log, instead of failing every reminder, email included.
 */
export function pushReady(): boolean {
  if (!pushConfigured()) return false;
  if (vapid === "unchecked") {
    try {
      webpush.setVapidDetails(config.vapid.subject, config.vapid.publicKey, config.vapid.privateKey);
      vapid = "ok";
    } catch (err) {
      vapid = "invalid";
      console.error("[push] web push is off, the VAPID settings are invalid:", (err as Error).message);
    }
  }
  return vapid === "ok";
}

/**
 * The browsers' push services: FCM (Chrome and most others; jmt17.google.com is the FCM host of Chrome
 * Beta, Dev and Canary and of unbranded Chromium), Mozilla (Firefox), Apple (Safari) and WNS (Edge).
 * The server posts to whatever a subscription names, so nothing else is accepted.
 */
const PUSH_HOSTS = ["fcm.googleapis.com", "jmt17.google.com", "updates.push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

export function isPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 1000) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  return PUSH_HOSTS.some((h) => (h.startsWith(".") ? url.hostname.endsWith(h) : url.hostname === h));
}

/** A subscription's keys as browsers make them: a P-256 public key, uncompressed (65 bytes), and a 16-byte secret. */
export function validKeys(p256dh: string, auth: string): boolean {
  const b64 = /^[A-Za-z0-9_-]+={0,2}$/;
  if (!b64.test(p256dh) || !b64.test(auth) || Buffer.from(auth, "base64url").length !== 16) return false;
  const key = Buffer.from(p256dh, "base64url");
  if (key.length !== 65 || key[0] !== 4) return false;
  try {
    ECDH.convertKey(key, "prime256v1"); // throws unless the point is on the curve
    return true;
  } catch {
    return false;
  }
}

export type PushPayload = { title: string; body: string; url: string; tag: string };
export type PushOutcome = { ok: true } | { ok: false; transient: boolean; reason: string };

/** Idle limit of the connection, and the deadline for the whole request: a service that stops answering (or trickles) can't hold up the scheduler. */
const IDLE_MS = 10_000;
const PUSH_DEADLINE_MS = 15_000;
/** A device is removed after this many failed pushes in a row, spread over at least PRUNE_SPAN_MS. */
const PRUNE_FAILS = 5;
const PRUNE_SPAN_MS = 3 * 86_400_000;

async function send(sub: PushSubRow, payload: PushPayload, deadlineMs: number) {
  // an agent of its own, destroyed afterwards: that also closes a connection the deadline gave up on
  const agent = new https.Agent({ keepAlive: false });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), {
        TTL: 60 * 60,
        urgency: "high",
        topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(-32),
        timeout: IDLE_MS,
        agent,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${deadlineMs / 1000}s`)), deadlineMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    agent.destroy();
  }
}

/**
 * Sends to one device, and keeps the device list clean. A device the push service says is gone, or a
 * subscription that can't be used, is removed at once. One that keeps failing goes after PRUNE_FAILS
 * failures in a row over PRUNE_SPAN_MS, not sooner: a mistake in the server's own keys mustn't wipe every
 * device (and the web app registers its device again whenever it is opened).
 */
export async function pushTo(sub: PushSubRow, payload: PushPayload, deadlineMs = PUSH_DEADLINE_MS): Promise<PushOutcome> {
  if (!pushReady()) return { ok: false, transient: false, reason: "web push is off" };
  if (!isPushEndpoint(sub.endpoint) || !validKeys(sub.p256dh, sub.auth)) {
    removePushSub(sub.endpoint);
    return { ok: false, transient: false, reason: "not a browser push subscription; removed" };
  }
  try {
    await send(sub, payload, deadlineMs);
  } catch (err) {
    const status = (err as { statusCode?: unknown }).statusCode;
    const reason = `${typeof status === "number" ? `${status} ` : ""}${(err as Error).message}`;
    if (status === 404 || status === 410) {
      removePushSub(sub.endpoint);
      return { ok: false, transient: false, reason: `${reason}; removed` };
    }
    const streak = pushSubFailed(sub.endpoint);
    if (streak && streak.fails >= PRUNE_FAILS && Date.now() - streak.since >= PRUNE_SPAN_MS) {
      removePushSub(sub.endpoint);
      return { ok: false, transient: false, reason: `${reason}; removed after ${streak.fails} failures in a row` };
    }
    // no answer, a dropped connection, or the service busy (429, 5xx): worth another try
    return { ok: false, transient: typeof status !== "number" || status === 429 || status >= 500, reason };
  }
  try {
    pushSubOk(sub.endpoint);
  } catch {
    /* it was delivered; the failure count is reset next time */
  }
  return { ok: true };
}
