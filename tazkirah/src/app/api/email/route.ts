import { NextResponse } from "next/server";
import { clearEmail, getProfile, isProfileId, setPendingEmail } from "@/server/appdb";
import { config } from "@/server/config";
import { isPlainAddress, mailbox, mailReady, sendMail, verificationEmail } from "@/server/mailer";
import { clientIp, GLOBAL, isSiteWide, readJson, refusedBy, warnFull, type Limit } from "@/server/ratelimit";

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export async function POST(req: Request) {
  const read = await readJson(req);
  if (!read.ok) return NextResponse.json({ error: "অবৈধ অনুরোধ" }, { status: read.status });
  const body = read.value as { id?: unknown; email?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "অবৈধ অনুরোধ" }, { status: 400 });
  const profile = getProfile(body.id);
  if (!profile) return NextResponse.json({ error: "প্রোফাইল পাওয়া যায়নি" }, { status: 400 });
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!isPlainAddress(email)) return NextResponse.json({ error: "সঠিক ইমেইল ঠিকানা দিন" }, { status: 400 });
  if (profile.email === email && profile.email_status === "verified") return NextResponse.json({ status: "verified" });
  if (!mailReady()) return NextResponse.json({ error: "এই সার্ভার থেকে এখন ইমেইল পাঠানো যায় না" }, { status: 503 });
  if (profile.email_sent_at && Date.now() - profile.email_sent_at < 60_000) {
    return NextResponse.json({ error: "এক মিনিট পর আবার চেষ্টা করুন" }, { status: 429 });
  }
  // keep the form from flooding someone's inbox, or using up the mail service's quota
  const limits: Limit[] = [[`addr:${mailbox(email)}`, 3, DAY]];
  const ip = clientIp(req);
  if (ip) limits.push([`ip:${ip}`, 6, HOUR]);
  limits.push([`${GLOBAL}verify:hour`, config.limits.verifyMailsPerHour, HOUR], [`${GLOBAL}verify:day`, config.limits.verifyMailsPerDay, DAY]);
  const full = refusedBy(...limits);
  if (full && isSiteWide(full)) {
    // not this user's doing: the site's mail allowance is used up for now
    warnFull(full);
    return NextResponse.json({ error: "এখন যাচাই ইমেইল পাঠানো যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।" }, { status: 503 });
  }
  if (full) return NextResponse.json({ error: "অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।" }, { status: 429 });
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
  const read = await readJson(req);
  const body = (read.ok ? read.value : null) as { id?: unknown } | null;
  if (!body || !isProfileId(body.id)) return NextResponse.json({ error: "invalid id" }, { status: 400 });
  clearEmail(body.id);
  return NextResponse.json({ ok: true });
}
