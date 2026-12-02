import { NextResponse } from "next/server";
import { getProfile, isProfileId } from "@/server/appdb";
import { deliver } from "@/server/scheduler";
import { allow, readJson } from "@/server/ratelimit";
import { testPrayer } from "@/lib/notify-plan";

/** Sends one real reminder immediately (first selected deed) so the user can see how it looks. */
export async function POST(req: Request) {
  const read = await readJson(req);
  const body = (read.ok ? read.value : null) as { id?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "অবৈধ অনুরোধ" }, { status: read.ok ? 400 : read.status });
  if (!allow(`test:${body.id}`, 3, 10 * 60_000)) return NextResponse.json({ error: "একটু পরে আবার চেষ্টা করুন" }, { status: 429 });
  const profile = getProfile(body.id);
  const deedId = profile?.settings.deeds[0];
  if (!profile || !deedId) return NextResponse.json({ error: "আগে অন্তত একটি আমল বেছে নিন" }, { status: 400 });
  // the prayer whose time it is, else the next: a sample never says "Asr" at any hour
  const r = await deliver(profile, { deedId, prayer: testPrayer(profile.settings, deedId, new Date()), kind: "main" }, null, { test: true });
  if (!r) return NextResponse.json({ error: "পাঠানো যায়নি" }, { status: 500 });
  if (!r.channels) return NextResponse.json({ error: "আগে নোটিফিকেশন বা ইমেইল চালু করুন" }, { status: 400 });
  if (!r.push && !r.email) return NextResponse.json({ error: "পাঠানো যায়নি। একটু পরে আবার চেষ্টা করুন।" }, { status: 502 });
  return NextResponse.json({ push: r.push, email: r.email, title: r.title, ref: r.ref });
}
