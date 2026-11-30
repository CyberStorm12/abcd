import { NextResponse } from "next/server";
import { getProfile, isProfileId, setTrack } from "@/server/appdb";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown; day?: unknown; item?: unknown; done?: unknown } | null;
  if (!body || !isProfileId(body.id) || !getProfile(body.id)) return NextResponse.json({ ok: false }, { status: 400 });
  const day = typeof body.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : null;
  const item = typeof body.item === "string" && /^salah:(fajr|dhuhr|asr|maghrib|isha)$/.test(body.item) ? body.item : null;
  if (!day || !item) return NextResponse.json({ ok: false }, { status: 400 });
  setTrack(body.id, day, item, Boolean(body.done));
  return NextResponse.json({ ok: true });
}
