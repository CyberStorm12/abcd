import { unsubscribeEmailToken } from "@/server/appdb";

function page(message: string) {
  return new Response(
    `<!doctype html><html lang="bn"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>তাযকিরাহ</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f3ede2;color:#1e1b15;font-family:'Noto Sans Bengali',sans-serif">
<main style="max-width:420px;padding:32px;text-align:center"><p style="color:#1d4f3e;font-weight:600">◆ তাযকিরাহ</p><h1 style="font-size:22px;line-height:1.6">${message}</h1>
<p><a href="/amal" style="color:#2b6a53">সেটিংসে যান</a></p></main></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  return page(unsubscribeEmailToken(token) ? "ইমেইল রিমাইন্ডার বন্ধ করা হয়েছে।" : "লিংকটি আর কার্যকর নয়।");
}

/** RFC 8058 one-click unsubscribe from mail clients. */
export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  unsubscribeEmailToken(token);
  return new Response(null, { status: 204 });
}
