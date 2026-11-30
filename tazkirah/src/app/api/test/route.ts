import { NextResponse } from "next/server";
import { getProfile, isProfileId } from "@/server/appdb";
import { deliver } from "@/server/scheduler";

/** Sends one real reminder immediately (first selected deed) so the user can see how it looks. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "অবৈধ অনুরোধ" }, { status: 400 });
  const profile = getProfile(body.id);
  const deedId = profile?.settings.deeds[0];
  if (!profile || !deedId) return NextResponse.json({ error: "আগে অন্তত একটি আমল বেছে নিন" }, { status: 400 });
  const r = await deliver(profile, { deedId, prayer: deedId === "salah" ? "asr" : undefined, kind: "main" });
  if (!r) return NextResponse.json({ error: "পাঠানো যায়নি" }, { status: 500 });
  return NextResponse.json(r);
}
