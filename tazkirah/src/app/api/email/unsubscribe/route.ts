import { emailOfToken, unsubscribeEmailToken } from "@/server/appdb";
import { linkPage } from "@/server/mailer";

const tokenOf = (req: Request) => new URL(req.url).searchParams.get("token") ?? "";

/** The link in every reminder email. It only asks: mail scanners open links (HEAD comes here too). */
export async function GET(req: Request) {
  const token = tokenOf(req);
  const found = emailOfToken(token);
  if (!found) return linkPage("লিংকটি আর কার্যকর নয়।");
  if (found.status === "none") return linkPage("ইমেইল রিমাইন্ডার বন্ধ আছে।");
  return linkPage("ইমেইল রিমাইন্ডার বন্ধ করবেন?", {
    action: `/api/email/unsubscribe?token=${encodeURIComponent(token)}`,
    label: "হ্যাঁ, বন্ধ করুন",
    fields: { "List-Unsubscribe": "One-Click" },
  });
}

/** The button above, and RFC 8058 one-click unsubscribe from mail clients: a page, never a redirect. */
export async function POST(req: Request) {
  return linkPage(unsubscribeEmailToken(tokenOf(req)) ? "ইমেইল রিমাইন্ডার বন্ধ করা হয়েছে।" : "লিংকটি আর কার্যকর নয়।");
}
