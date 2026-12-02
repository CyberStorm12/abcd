import { NextResponse } from "next/server";
import { removePushSub } from "@/server/appdb";
import { readJson } from "@/server/ratelimit";

export async function POST(req: Request) {
  const read = await readJson(req);
  const body = (read.ok ? read.value : null) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint === "string") removePushSub(body.endpoint);
  return NextResponse.json({ ok: true });
}
