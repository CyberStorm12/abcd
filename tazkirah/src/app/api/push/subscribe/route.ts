import { NextResponse } from "next/server";
import { addPushSub, getProfile, isProfileId, pushSubOwner, removePushSub } from "@/server/appdb";
import { isPushEndpoint, validKeys } from "@/server/push";
import { allow, readJson } from "@/server/ratelimit";

type Body = { id?: unknown; oldEndpoint?: unknown; subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } };

/**
 * Registers a browser's push subscription for a profile (`id`), or refreshes it. The service worker,
 * which doesn't know the profile, sends `oldEndpoint` instead when the browser has replaced a subscription.
 */
export async function POST(req: Request) {
  const read = await readJson(req);
  if (!read.ok) return NextResponse.json({ error: "invalid body" }, { status: read.status });
  const body = (read.value && typeof read.value === "object" ? read.value : {}) as Body;
  const old = typeof body.oldEndpoint === "string" ? body.oldEndpoint : null;
  const id = isProfileId(body.id) ? (getProfile(body.id) ? body.id : null) : old ? pushSubOwner(old) : null;
  if (!id) return NextResponse.json({ error: "unknown profile" }, { status: 400 });
  const sub = body.subscription;
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  // only the browsers' own push services: the server sends to whatever address is stored here
  if (!isPushEndpoint(endpoint)) return NextResponse.json({ error: "unsupported push service" }, { status: 422 });
  if (!validKeys(p256dh, auth)) return NextResponse.json({ error: "invalid subscription" }, { status: 400 });
  if (!allow(`subscribe:${id}`, 30, 3600_000)) return NextResponse.json({ error: "too many requests" }, { status: 429 });
  addPushSub(id, { endpoint, p256dh, auth });
  if (old && old !== endpoint && pushSubOwner(old) === id) removePushSub(old);
  return NextResponse.json({ ok: true });
}
