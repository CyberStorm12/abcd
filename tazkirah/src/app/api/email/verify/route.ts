import { NextResponse } from "next/server";
import { verifyEmailToken } from "@/server/appdb";
import { config } from "@/server/config";

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const ok = token.length > 10 && verifyEmailToken(token);
  return NextResponse.redirect(`${config.appUrl}/amal?email=${ok ? "verified" : "invalid"}`, 303);
}
