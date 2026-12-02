import path from "node:path";

/**
 * An environment variable, trimmed, with one pair of surrounding quotes removed: `docker run --env-file`
 * keeps the quotes an .env file may have (`MAIL_FROM="…"`), unlike Next's own loader. Empty is unset.
 */
function env(name: string): string | undefined {
  let v = process.env[name]?.trim();
  if (v && v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0])) v = v.slice(1, -1).trim();
  return v || undefined;
}

const smtpUrl = env("SMTP_URL") ?? "";

/** A whole number above 0 from the environment, else `fallback`. */
function count(name: string, fallback: number): number {
  const n = Number.parseInt(env(name) ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const config = {
  /** The app's own database: profiles, devices, sent reminders. */
  appDb: env("APP_DB") ?? path.join(process.cwd(), "data", "app.db"),
  /** Public base URL, used in notification click targets and email links. */
  appUrl: (env("APP_URL") ?? "http://localhost:3000").replace(/\/+$/, ""),
  vapid: {
    publicKey: env("VAPID_PUBLIC_KEY") ?? "",
    privateKey: env("VAPID_PRIVATE_KEY") ?? "",
    subject: env("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  },
  /** e.g. smtps://user:pass@smtp.example.com:465 */
  smtpUrl,
  mailFrom: env("MAIL_FROM") ?? "তাযকিরাহ <no-reply@localhost>",
  /** Development only: with no SMTP_URL, emails are written to .mail-outbox/ instead of being sent. */
  mailOutbox: !smtpUrl && process.env.NODE_ENV !== "production",
  /** Protects /api/cron for external schedulers. */
  cronSecret: env("CRON_SECRET") ?? "",
  /** In-process minute scheduler (set SCHEDULER=off when using /api/cron or `npm run worker` instead). */
  schedulerEnabled: !/^(off|false|0|no)$/i.test(env("SCHEDULER") ?? ""),
  /**
   * Reverse proxies in front of the app, each adding the address it was connected from to X-Forwarded-For
   * (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`). With 0 the header is whatever
   * the client sent, so there are no per-address limits, only site-wide ones (ratelimit.ts clientIp).
   */
  trustedProxies: Math.min(10, Math.max(0, Number.parseInt(env("TRUSTED_PROXY_COUNT") ?? "0", 10) || 0)),
  /**
   * Caps for everyone together: new profiles an hour, and verification mails an hour and a day (size these
   * to the mail service's plan). Behind TRUSTED_PROXY_COUNT each client also has limits of its own.
   */
  limits: {
    newProfilesPerHour: count("NEW_PROFILES_PER_HOUR", 5000),
    verifyMailsPerHour: count("VERIFY_MAILS_PER_HOUR", 30),
    verifyMailsPerDay: count("VERIFY_MAILS_PER_DAY", 200),
  },
};

/** VAPID keys are present (push.ts pushReady() also checks that they are valid). */
export const pushConfigured = () => Boolean(config.vapid.publicKey && config.vapid.privateKey);
