import { NextResponse } from "next/server";
import { clearEmail, getProfile, isProfileId, setPendingEmail } from "@/server/appdb";
import { config } from "@/server/config";
import { sendMail, verificationEmail } from "@/server/mailer";
import { allow, clientIp } from "@/server/ratelimit";

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown; email?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "অবৈধ অনুরোধ" }, { status: 400 });
  const profile = getProfile(body.id);
  if (!profile) return NextResponse.json({ error: "প্রোফাইল পাওয়া যায়নি" }, { status: 400 });
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email)) return NextResponse.json({ error: "সঠিক ইমেইল ঠিকানা দিন" }, { status: 400 });
  if (profile.email === email && profile.email_status === "verified") return NextResponse.json({ status: "verified" });
  if (profile.email_sent_at && Date.now() - profile.email_sent_at < 60_000) {
    return NextResponse.json({ error: "এক মিনিট পর আবার চেষ্টা করুন" }, { status: 429 });
  }
  // stop the verification form being used to flood someone else's inbox
  if (!allow(`ip:${clientIp(req)}`, 6, 3600_000) || !allow(`addr:${email}`, 3, 24 * 3600_000)) {
    return NextResponse.json({ error: "অনেকবার চেষ্টা করা হয়েছে — কিছুক্ষণ পর আবার চেষ্টা করুন" }, { status: 429 });
  }
  const token = setPendingEmail(body.id, email);
  const { html, text } = verificationEmail({ verifyUrl: `${config.appUrl}/api/email/verify?token=${encodeURIComponent(token)}` });
  try {
    await sendMail({ to: email, subject: "তাযকিরাহ — ইমেইল যাচাই করুন", html, text });
  } catch (err) {
    console.error("[mail]", (err as Error).message);
    return NextResponse.json({ error: "ইমেইল পাঠানো যায়নি" }, { status: 502 });
  }
  return NextResponse.json({ status: "pending" });
}

export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "invalid id" }, { status: 400 });
  clearEmail(body.id);
  return NextResponse.json({ ok: true });
}
