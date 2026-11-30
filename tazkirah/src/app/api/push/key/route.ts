import { NextResponse } from "next/server";
import { config, pushConfigured } from "@/server/config";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ key: pushConfigured() ? config.vapid.publicKey : null });
}
