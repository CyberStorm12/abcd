import { NextResponse } from "next/server";
import { emailOfToken, verifyEmailToken } from "@/server/appdb";
import { config } from "@/server/config";
import { linkPage } from "@/server/mailer";

const tokenOf = (req: Request) => new URL(req.url).searchParams.get("token") ?? "";
const back = (ok: boolean) => NextResponse.redirect(`${config.appUrl}/amal?email=${ok ? "verified" : "invalid"}`, 303);

/** The link in the verification email. It only asks, so a mail scanner opening it verifies nothing. */
export async function GET(req: Request) {
  const token = tokenOf(req);
  const found = token.length > 10 ? emailOfToken(token) : null;
  if (!found || found.status === "none") return back(false);
  if (found.status === "verified") return back(true);
  return linkPage(`${found.email ?? ""} ঠিকানায় রিমাইন্ডার পেতে নিচের বোতামে চাপুন।`, {
    action: `/api/email/verify?token=${encodeURIComponent(token)}`,
    label: "যাচাই করুন",
  });
}

export async function POST(req: Request) {
  const token = tokenOf(req);
  return back(token.length > 10 && Boolean(verifyEmailToken(token)));
}
