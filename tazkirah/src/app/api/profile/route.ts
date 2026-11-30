import { NextResponse } from "next/server";
import { sanitizeSettings } from "@/lib/settings";
import { deleteProfile, getProfile, isProfileId, pushSubsFor, upsertProfile } from "@/server/appdb";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown; settings?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "invalid id" }, { status: 400 });
  upsertProfile(body.id, sanitizeSettings(body.settings));
  return NextResponse.json({ ok: true });
}

/** Status the device can't know by itself (email verified elsewhere, devices registered). */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!isProfileId(id)) return NextResponse.json({ error: "invalid id" }, { status: 400 });
  const p = getProfile(id);
  if (!p) return NextResponse.json({ exists: false });
  return NextResponse.json({ exists: true, email: p.email, emailStatus: p.email_status, devices: pushSubsFor(id).length });
}

export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "invalid id" }, { status: 400 });
  deleteProfile(body.id);
  return NextResponse.json({ ok: true });
}
