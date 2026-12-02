import nodemailer from "nodemailer";
import addressparser from "nodemailer/lib/addressparser";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config } from "./config";
import type { LibraryPassage } from "@/content/library-types";
import { GRADE_CLASS_BN } from "@/lib/grades";
import { TONE_LABEL } from "@/lib/tone";

type Transport = ReturnType<typeof nodemailer.createTransport>;
let transport: Transport | null = null;

/** The whole SMTP exchange; each step also has its own shorter timeout (getTransport). */
const MAIL_DEADLINE_MS = 60_000;

function getTransport(): Transport {
  if (!transport) {
    transport = config.smtpUrl
      ? nodemailer.createTransport({ url: config.smtpUrl, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 })
      : nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
  }
  return transport;
}

/** Email can go out: over SMTP, or into the development outbox. */
export const mailReady = () => Boolean(config.smtpUrl) || config.mailOutbox;

export async function sendMail(msg: { to: string; subject: string; html: string; text: string; unsubscribeUrl?: string }) {
  if (!mailReady()) throw new Error("SMTP_URL is not set");
  const info = await getTransport().sendMail({
    from: config.mailFrom,
    // an address object, so nothing in it is read as a display name or a group
    to: { name: "", address: msg.to },
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
    headers: msg.unsubscribeUrl
      ? { "List-Unsubscribe": `<${msg.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
      : undefined,
    signal: AbortSignal.timeout(MAIL_DEADLINE_MS),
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

/**
 * A plain, lowercase address: nothing that mail software could read as a display name, a group or a
 * second address (`:` `;` `<>` `,` `()` quotes). The domain may be punycode.
 */
export function isPlainAddress(email: string): boolean {
  return email.length <= 254 && /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})*\.([a-z]{2,24}|xn--[a-z0-9-]{1,59})$/.test(email);
}

/** One mailbox however it is written: without a +tag, and for Gmail without dots (for limits per inbox). */
export function mailbox(email: string): string {
  const at = email.lastIndexOf("@");
  let local = email.slice(0, at).split("+")[0];
  let domain = email.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

/** Worth trying again later: a 4xx reply, or a connection that failed, dropped or timed out. 5xx replies are final. */
export function isTransientMailError(err: unknown): boolean {
  const e = err as { responseCode?: unknown; code?: unknown };
  if (typeof e.responseCode === "number") return e.responseCode >= 400 && e.responseCode < 500;
  return typeof e.code === "string" && ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "EABORT"].includes(e.code);
}

/** Why MAIL_FROM can't be the sender (one plain ASCII address, a display name allowed), or null. */
export function mailFromProblem(): string | null {
  if (!config.smtpUrl) return null;
  const list = addressparser(config.mailFrom);
  const address = list.length === 1 && !list[0].group ? list[0].address : "";
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(address ?? "")
    ? null
    : `MAIL_FROM is invalid (write it as: Name <address@example.com>): ${config.mailFrom}`;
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

/**
 * The small page an email's link opens. A link only shows it: the change itself takes the button,
 * a POST, since mail scanners open (GET or HEAD) every link in a message.
 */
export function linkPage(message: string, button?: { action: string; label: string; fields?: Record<string, string> }): Response {
  const form = button
    ? `<form method="post" action="${esc(button.action)}" style="margin:24px 0">${Object.entries(button.fields ?? {})
        .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
        .join("")}<button type="submit" style="background:${C.green};color:#f6f1e6;font:inherit;font-size:16px;font-weight:600;border:0;padding:12px 26px;border-radius:999px;cursor:pointer">${esc(button.label)}</button></form>`
    : "";
  return new Response(
    `<!doctype html><html lang="bn"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>তাযকিরাহ</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:${C.paper};color:${C.ink};font-family:${SANS_BN}">
<main style="max-width:420px;padding:32px;text-align:center"><p style="color:${C.green};font-weight:600">◆ তাযকিরাহ</p><h1 style="font-size:22px;line-height:1.6">${esc(message)}</h1>
${form}<p><a href="/amal" style="color:#2b6a53">সেটিংসে যান</a></p></main></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}
