import { NextResponse } from "next/server";
import { removePushSub } from "@/server/appdb";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint === "string") removePushSub(body.endpoint);
  return NextResponse.json({ ok: true });
}
