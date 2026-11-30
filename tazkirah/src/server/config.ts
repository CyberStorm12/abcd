export const config = {
  /** Public base URL, used in notification click targets and email links. */
  appUrl: (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  vapid: {
    publicKey: process.env.VAPID_PUBLIC_KEY ?? "",
    privateKey: process.env.VAPID_PRIVATE_KEY ?? "",
    subject: process.env.VAPID_SUBJECT ?? "mailto:admin@example.com",
  },
  /** e.g. smtps://user:pass@smtp.example.com:465 — when empty, emails are written to .mail-outbox/ */
  smtpUrl: process.env.SMTP_URL ?? "",
  mailFrom: process.env.MAIL_FROM ?? "তাযকিরাহ <no-reply@localhost>",
  /** Protects /api/cron for external schedulers. */
  cronSecret: process.env.CRON_SECRET ?? "",
  /** In-process minute scheduler (set SCHEDULER=off when using /api/cron instead). */
  schedulerEnabled: process.env.SCHEDULER !== "off",
};

export const pushConfigured = () => Boolean(config.vapid.publicKey && config.vapid.privateKey);
