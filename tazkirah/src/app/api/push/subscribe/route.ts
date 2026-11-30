import { NextResponse } from "next/server";
import { addPushSub, getProfile, isProfileId } from "@/server/appdb";

type Body = { id?: unknown; subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } };

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Body | null;
  const sub = body?.subscription;
  if (!body || !isProfileId(body.id) || !getProfile(body.id)) return NextResponse.json({ error: "unknown profile" }, { status: 400 });
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth) {
    return NextResponse.json({ error: "invalid subscription" }, { status: 400 });
  }
  addPushSub(body.id, { endpoint, p256dh, auth });
  return NextResponse.json({ ok: true });
}
