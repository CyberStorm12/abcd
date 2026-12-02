import { NextResponse } from "next/server";
import { config } from "@/server/config";
import { pushReady } from "@/server/push";

export const dynamic = "force-dynamic";

/** null while web push is off (no VAPID keys, or invalid ones): the page then says so instead of subscribing. */
export function GET() {
  return NextResponse.json({ key: pushReady() ? config.vapid.publicKey : null });
}
