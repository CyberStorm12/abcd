import { NextResponse } from "next/server";
import { sanitizeSettings } from "@/lib/settings";
import { deleteProfile, getProfile, isProfileId, pushSubsFor, upsertProfile } from "@/server/appdb";
import { config } from "@/server/config";
import { clientIp, GLOBAL, isSiteWide, readJson, refusedBy, warnFull, type Limit } from "@/server/ratelimit";

const HOUR = 3600_000;

export async function POST(req: Request) {
  const read = await readJson(req);
  if (!read.ok) return NextResponse.json({ error: "invalid body" }, { status: read.status });
  const body = read.value as { id?: unknown; settings?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "invalid id" }, { status: 400 });
  const limits: Limit[] = [[`profile:${body.id}`, 60, 60_000]];
  if (!getProfile(body.id)) {
    // anyone can make a profile: new ones are limited per client and site-wide
    const ip = clientIp(req);
    if (ip) limits.push([`profile-new:${ip}`, 30, HOUR]);
    limits.push([`${GLOBAL}profile-new`, config.limits.newProfilesPerHour, HOUR]);
  }
  const full = refusedBy(...limits);
  if (full && isSiteWide(full)) {
    warnFull(full);
    return NextResponse.json({ error: "busy" }, { status: 503 });
  }
  if (full) return NextResponse.json({ error: "too many requests" }, { status: 429 });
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
  const read = await readJson(req);
  const body = (read.ok ? read.value : null) as { id?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "invalid id" }, { status: 400 });
  deleteProfile(body.id);
  return NextResponse.json({ ok: true });
}
