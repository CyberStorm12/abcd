import { NextResponse } from "next/server";
import { getProfile, isProfileId, setTrack } from "@/server/appdb";
import { allow, readJson } from "@/server/ratelimit";
import { isDoneKey } from "@/lib/schedule";

/**
 * A prayer marked as prayed ("salah:<prayer>"), or a deed marked "আজ করেছি" ("done:<key>", schedule.ts
 * doneKey). The server uses them only to skip that day's reminders still to come: a prayer's "time is
 * running out" one, the deed's own.
 */
export async function POST(req: Request) {
  const read = await readJson(req);
  const body = (read.ok ? read.value : null) as { id?: unknown; day?: unknown; item?: unknown; done?: unknown } | null;
  if (!body || !isProfileId(body.id) || !getProfile(body.id)) return NextResponse.json({ ok: false }, { status: 400 });
  const day = typeof body.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : null;
  const item = typeof body.item === "string" && isItem(body.item) ? body.item : null;
  if (!day || !item) return NextResponse.json({ ok: false }, { status: 400 });
  // today's or last night's prayers, in any time zone; other days don't matter here
  const [y, m, d] = day.split("-").map(Number);
  if (!(Math.abs(Date.UTC(y, m - 1, d) - Date.now()) <= 3 * 86_400_000)) return NextResponse.json({ ok: false }, { status: 400 });
  if (!allow(`track:${body.id}`, 120, 3600_000)) return NextResponse.json({ ok: false }, { status: 429 });
  setTrack(body.id, day, item, Boolean(body.done));
  return NextResponse.json({ ok: true });
}

function isItem(item: string): boolean {
  if (/^salah:(fajr|dhuhr|asr|maghrib|isha)$/.test(item)) return true;
  return item.startsWith("done:") && item.length <= 40 && isDoneKey(item.slice(5));
}
