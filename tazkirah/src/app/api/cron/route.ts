import { NextResponse } from "next/server";
import { config } from "@/server/config";
import { tick } from "@/server/scheduler";

export const dynamic = "force-dynamic";

/** For hosts without a long-running process: call every minute with ?key=CRON_SECRET. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const auth = req.headers.get("authorization");
  const key = url.searchParams.get("key") ?? (auth?.startsWith("Bearer ") ? auth.slice(7) : "");
  if (!config.cronSecret || key !== config.cronSecret) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const sent = await tick();
  return NextResponse.json({ sent });
}
