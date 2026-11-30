import nodemailer from "nodemailer";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config } from "./config";
import type { LibraryPassage } from "@/content/library-types";
import { GRADE_CLASS_BN } from "@/lib/grades";
import { TONE_LABEL } from "@/lib/tone";

type Transport = ReturnType<typeof nodemailer.createTransport>;
let transport: Transport | null = null;

function getTransport(): Transport {
  if (!transport) {
    transport = config.smtpUrl
      ? nodemailer.createTransport(config.smtpUrl)
      : nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
  }
  return transport;
}

export async function sendMail(msg: { to: string; subject: string; html: string; text: string; unsubscribeUrl?: string }) {
  const info = await getTransport().sendMail({
    from: config.mailFrom,
    to: msg.to,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
    headers: msg.unsubscribeUrl
      ? { "List-Unsubscribe": `<${msg.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
      : undefined,
  });
  if (!config.smtpUrl) {
    // Development: keep a copy to inspect instead of sending.
    const dir = path.join(process.cwd(), ".mail-outbox");
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    writeFileSync(path.join(dir, `${stamp}.eml`), (info as unknown as { message: Buffer }).message);
    writeFileSync(path.join(dir, `${stamp}.html`), msg.html);
  }
  return info;
}

// ───────────────────────────── templates ─────────────────────────────
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const C = { paper: "#f3ede2", leaf: "#fbf8f1", ink: "#1e1b15", ink2: "#4a4438", ink3: "#776e60", rule: "#ddd3c1", green: "#1d4f3e", madder: "#973224", gold: "#a8853f" };
const SERIF_BN = `'Noto Serif Bengali','Kalpurush','SolaimanLipi','Siyam Rupali',serif`;
const SANS_BN = `'Noto Sans Bengali','Hind Siliguri','SolaimanLipi',sans-serif`;
const ARABIC = `'Amiri Quran','Amiri','Traditional Arabic','Scheherazade New',serif`;

function shell(inner: string, footer: string) {
  return `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Amiri+Quran&family=Noto+Serif+Bengali:wght@400;600&family=Noto+Sans+Bengali:wght@400;600&display=swap" rel="stylesheet">
<title>তাযকিরাহ</title></head>
<body style="margin:0;padding:0;background:${C.paper};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper};"><tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td style="padding:0 6px 16px;font-family:${SANS_BN};font-size:15px;color:${C.green};font-weight:600;">◆ তাযকিরাহ</td></tr>
<tr><td style="background:${C.leaf};border:1px solid ${C.rule};border-radius:14px;padding:28px 26px;">${inner}</td></tr>
<tr><td style="padding:18px 8px;font-family:${SANS_BN};font-size:12.5px;line-height:1.7;color:${C.ink3};">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

export function reminderEmail(opts: {
  title: string;
  passage: LibraryPassage;
  bnText: string;
  url: string;
  unsubscribeUrl: string;
  deedTitle: string;
}) {
  const { passage: p, bnText } = opts;
  const toneLabel = TONE_LABEL[p.tone];
  const toneColor = p.tone === "warning" ? C.madder : p.tone === "virtue" ? C.green : C.ink2;
  const grade = p.grade ? ` · ${GRADE_CLASS_BN[p.grade.class]}` : "";
  const arabic =
    p.kind === "quran"
      ? `<p dir="rtl" lang="ar" style="margin:0 0 18px;font-family:${ARABIC};font-size:26px;line-height:2.1;color:${C.ink};text-align:right;">${esc(p.ar)}</p>`
      : "";
  const inner = `
<p style="margin:0 0 6px;font-family:${SANS_BN};font-size:12.5px;font-weight:600;color:${toneColor};">◆ ${toneLabel}</p>
<h1 style="margin:0 0 20px;font-family:${SERIF_BN};font-size:22px;line-height:1.5;font-weight:600;color:${C.ink};">${esc(opts.title)}</h1>
${arabic}
<p style="margin:0 0 18px;font-family:${SERIF_BN};font-size:17px;line-height:1.95;color:${C.ink};">“${esc(bnText)}”</p>
<p style="margin:0 0 24px;font-family:${SANS_BN};font-size:14px;color:${C.ink2};">— ${esc(p.citation)}${grade}</p>
<a href="${esc(opts.url)}" style="display:inline-block;background:${C.green};color:#f6f1e6;font-family:${SANS_BN};font-size:15px;font-weight:600;text-decoration:none;padding:11px 22px;border-radius:999px;">অ্যাপে মূল পাঠ দেখুন</a>`;
  const footer = `আপনি তাযকিরাহতে “${esc(opts.deedTitle)}” আমলের রিমাইন্ডার চালু করেছেন। প্রতিটি উদ্ধৃতি কুরআন ও হাদিসের মূল পাঠ থেকে হুবহু নেওয়া।<br>
<a href="${esc(opts.unsubscribeUrl)}" style="color:${C.ink3};">ইমেইল রিমাইন্ডার বন্ধ করুন</a>`;
  const text = `${opts.title}\n\n${toneLabel}\n${p.kind === "quran" ? p.ar + "\n\n" : ""}“${bnText}”\n— ${p.citation}${grade}\n\nঅ্যাপে দেখুন: ${opts.url}\n\nইমেইল বন্ধ করুন: ${opts.unsubscribeUrl}`;
  return { html: shell(inner, footer), text };
}

export function verificationEmail(opts: { verifyUrl: string }) {
  const inner = `
<h1 style="margin:0 0 14px;font-family:${SERIF_BN};font-size:22px;line-height:1.5;font-weight:600;color:${C.ink};">ইমেইল যাচাই করুন</h1>
<p style="margin:0 0 22px;font-family:${SANS_BN};font-size:15.5px;line-height:1.8;color:${C.ink2};">তাযকিরাহ থেকে আমলের রিমাইন্ডার এই ঠিকানায় পেতে নিচের বোতামে চাপুন। আপনি অনুরোধ না করে থাকলে এই ইমেইলটি উপেক্ষা করুন — কিছুই পাঠানো হবে না।</p>
<a href="${esc(opts.verifyUrl)}" style="display:inline-block;background:${C.green};color:#f6f1e6;font-family:${SANS_BN};font-size:15px;font-weight:600;text-decoration:none;padding:11px 22px;border-radius:999px;">যাচাই করুন</a>`;
  return {
    html: shell(inner, "এই লিংক শুধু আপনার জন্য; কাউকে ফরোয়ার্ড করবেন না।"),
    text: `তাযকিরাহ — ইমেইল যাচাই করুন:\n${opts.verifyUrl}\n\nআপনি অনুরোধ না করে থাকলে এই ইমেইলটি উপেক্ষা করুন।`,
  };
}
