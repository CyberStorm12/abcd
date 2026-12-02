import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

/** The server's config as a fresh process with `env` reads it (config.ts reads the environment once, on import). */
function configWith(env: Record<string, string>) {
  const code = `Promise.all([import("@/server/config"), import("@/server/mailer")]).then(([{ config }, { mailFromProblem }]) =>
    console.log(JSON.stringify({ ...config, mailFromProblem: mailFromProblem() })))`;
  const r = spawnSync(process.execPath, ["--import", "tsx", "-e", code], { env: { PATH: process.env.PATH ?? "", ...env }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop()!);
}

test("values written in quotes, as `docker run --env-file` passes them, are read without the quotes", () => {
  const c = configWith({
    MAIL_FROM: '"তাযকিরাহ <reminders@example.com>"',
    SMTP_URL: "'smtp://user:pass@127.0.0.1:2525'",
    APP_URL: ' "https://example.org/" ',
    VAPID_SUBJECT: '"mailto:admin@example.org"',
    TRUSTED_PROXY_COUNT: '"1"',
    SCHEDULER: '"off"',
  });
  assert.equal(c.mailFrom, "তাযকিরাহ <reminders@example.com>");
  assert.equal(c.smtpUrl, "smtp://user:pass@127.0.0.1:2525");
  assert.equal(c.appUrl, "https://example.org");
  assert.equal(c.vapid.subject, "mailto:admin@example.org");
  assert.equal(c.trustedProxies, 1);
  assert.equal(c.schedulerEnabled, false);
  assert.equal(c.mailFromProblem, null);
});

test("a sender email servers would refuse is reported at start-up", () => {
  for (const from of ['"তাযকিরাহ  reminders"@example.com', "a@example.com, b@example.com", "team: a@example.com;", "তাযকিরাহ <reminders@localhost>"]) {
    const c = configWith({ SMTP_URL: "smtp://127.0.0.1:2525", MAIL_FROM: from });
    assert.match(c.mailFromProblem ?? "", /MAIL_FROM is invalid/, from);
  }
  assert.equal(configWith({ SMTP_URL: "smtp://127.0.0.1:2525", MAIL_FROM: "Tazkirah <no-reply@mail.example.com>" }).mailFromProblem, null);
});

test("without SMTP_URL, emails go to the outbox in development only", () => {
  assert.equal(configWith({}).mailOutbox, true);
  assert.equal(configWith({ NODE_ENV: "production" }).mailOutbox, false);
  assert.equal(configWith({ NODE_ENV: "production", SMTP_URL: "smtp://127.0.0.1:2525" }).mailOutbox, false);
});
