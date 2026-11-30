import * as webpush from "web-push";
import { config, pushConfigured } from "./config";
import { pushSubsFor, removePushSub } from "./appdb";

let configured = false;
function ensure() {
  if (configured || !pushConfigured()) return pushConfigured();
  webpush.setVapidDetails(config.vapid.subject, config.vapid.publicKey, config.vapid.privateKey);
  configured = true;
  return true;
}

export type PushPayload = { title: string; body: string; url: string; tag: string };

/** Sends to every device of a profile; prunes subscriptions the push service says are gone. */
export async function pushToProfile(profileId: string, payload: PushPayload): Promise<number> {
  if (!ensure()) return 0;
  let delivered = 0;
  for (const sub of pushSubsFor(profileId)) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60, urgency: "high", topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(-32) },
      );
      delivered++;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) removePushSub(sub.endpoint);
      else console.error("[push]", status ?? "", (err as Error).message);
    }
  }
  return delivered;
}
