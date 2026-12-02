import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import * as webpush from "web-push";

// Valid VAPID keys with a subject web push rejects (no mailto:), and a local SMTP server.
const tmp = mkdtempSync(path.join(os.tmpdir(), "tazkirah-delivery-"));
const vapid = webpush.generateVAPIDKeys();
Object.assign(process.env, {
  APP_DB: path.join(tmp, "app.db"),
  SCHEDULER: "off",
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: "admin@example.com",
});

let smtpMode: "ok" | "greet421" | "rcpt550" = "ok";
let sessions = 0;
const accepted: string[] = [];
const smtp = net.createServer((s) => {
  sessions++;
  s.on("error", () => {});
  if (smtpMode === "greet421") return void s.end("421 4.7.0 Try again later\r\n");
  s.write("220 sink ESMTP\r\n");
  let buf = "";
  let data = false;
  let rcpt: string[] = [];
  s.on("data", (d) => {
    buf += d.toString("latin1");
    for (let i; (i = buf.indexOf("\r\n")) >= 0; ) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (data) {
        if (line === ".") {
          data = false;
          accepted.push(...rcpt);
          rcpt = [];
          s.write("250 2.0.0 queued\r\n");
        }
      } else if (/^(EHLO|HELO)/i.test(line)) s.write("250-sink\r\n250 8BITMIME\r\n");
      else if (/^RCPT TO:/i.test(line)) {
        if (smtpMode === "rcpt550") s.write("550 5.1.1 No such user\r\n");
        else {
          rcpt.push(line.slice(8).replace(/[<>\s]/g, ""));
          s.write("250 ok\r\n");
        }
      } else if (/^DATA/i.test(line)) {
        data = true;
        s.write("354 go\r\n");
      } else if (/^QUIT/i.test(line)) s.end("221 bye\r\n");
      else s.write("250 ok\r\n");
    }
  });
});

before(async () => {
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  process.env.SMTP_URL = `smtp://127.0.0.1:${(smtp.address() as net.AddressInfo).port}`;
});
after(() => {
  smtp.close();
  rmSync(tmp, { recursive: true, force: true });
});

const place = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const mailsTo = (email: string) => accepted.filter((a) => a === email).length;

/** A profile with a verified email, reminded at Asr only. */
async function asrProfile(email: string, followUp = false) {
  const { upsertProfile, setPendingEmail, verifyEmailToken } = await import("@/server/appdb");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const id = randomUUID();
  const settings = { ...DEFAULT_SETTINGS, deeds: ["salah"], prayers: { salah: ["asr" as const] }, followUp, place };
  upsertProfile(id, settings);
  verifyEmailToken(setPendingEmail(id, email));
  return { id, settings };
}
async function asrOn(settings: Parameters<typeof import("@/lib/schedule").occurrencesOn>[0], d: number, kind: "main" | "followup" = "main") {
  const { occurrencesOn } = await import("@/lib/schedule");
  return occurrencesOn(settings, { y: 2027, m: 1, d }).find((o) => o.prayer === "asr" && o.kind === kind)!;
}
const at = (o: { at: Date }, sec: number) => new Date(o.at.getTime() + sec * 1000);

test("a bad VAPID subject turns web push off, and email still goes out", async () => {
  const { pushReady } = await import("@/server/push");
  const { GET } = await import("@/app/api/push/key/route");
  const { addPushSub, deleteProfile, inboxFor } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  assert.equal(pushReady(), false);
  assert.deepEqual(await GET().json(), { key: null }, "the page is told push is off instead of subscribing");

  const { id, settings } = await asrProfile("both@example.com");
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  addPushSub(id, { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") });
  const asr = await asrOn(settings, 5);
  assert.equal(await tick(at(asr, 60)), 1);
  assert.equal(mailsTo("both@example.com"), 1, "the email went");
  assert.equal(inboxFor(id).length, 1);
  deleteProfile(id);
});

test("a mail server's 'try again later' is retried within the grace period, and the reminder counted once", async () => {
  const { deleteProfile, inboxFor } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { id, settings } = await asrProfile("later@example.com");
  const asr = await asrOn(settings, 7);

  smtpMode = "greet421";
  assert.equal(await tick(at(asr, 60)), 0, "not delivered yet");
  assert.equal(inboxFor(id).length, 0, "not in the sent list either");
  smtpMode = "ok";
  assert.equal(await tick(at(asr, 75)), 0, "the retry waits ~30 s");
  assert.equal(await tick(at(asr, 92)), 1, "delivered on the retry");
  assert.equal(await tick(at(asr, 300)), 0, "and only once");
  assert.equal(mailsTo("later@example.com"), 1);
  assert.equal(inboxFor(id).length, 1);
  deleteProfile(id);
});

test("a refused address (5xx) is not retried", async () => {
  const { deleteProfile, inboxFor } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { id, settings } = await asrProfile("nobody@example.com");
  const asr = await asrOn(settings, 9);
  smtpMode = "rcpt550";
  const before = sessions;
  assert.equal(await tick(at(asr, 60)), 0);
  assert.equal(await tick(at(asr, 120)), 0);
  assert.equal(await tick(at(asr, 400)), 0);
  assert.equal(sessions - before, 1, "one attempt only");
  assert.equal(inboxFor(id).length, 0);
  smtpMode = "ok";
  deleteProfile(id);
});

test("retries stop after five tries", async () => {
  const { deleteProfile, appdb } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { id, settings } = await asrProfile("down@example.com");
  const asr = await asrOn(settings, 11);
  smtpMode = "greet421";
  const before = sessions;
  for (const sec of [60, 92, 154, 276, 518, 760, 880]) await tick(at(asr, sec));
  assert.equal(sessions - before, 5, "tries at +60 s, +92 s, +154 s, +276 s and +518 s");
  assert.deepEqual(appdb().prepare(`SELECT COUNT(*) n FROM attempt WHERE profile_id = ?`).get(id), { n: 0 }, "nothing left pending");
  smtpMode = "ok";
  deleteProfile(id);
});

test("a follow-up waiting for a retry is dropped once the prayer is marked as prayed", async () => {
  const { deleteProfile, setTrack } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { id, settings } = await asrProfile("prayed@example.com", true);
  const follow = await asrOn(settings, 13, "followup");
  smtpMode = "greet421";
  assert.equal(await tick(at(follow, 60)), 0);
  setTrack(id, follow.day, "salah:asr", true);
  smtpMode = "ok";
  assert.equal(await tick(at(follow, 100)), 0);
  assert.equal(mailsTo("prayed@example.com"), 0);
  deleteProfile(id);
});

test("two passes at once still send a reminder once", async () => {
  const { deleteProfile } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { id, settings } = await asrProfile("twice@example.com");
  const asr = await asrOn(settings, 15);
  const [a, b] = await Promise.all([tick(at(asr, 60)), tick(at(asr, 60))]);
  assert.equal(a + b, 1);
  assert.equal(mailsTo("twice@example.com"), 1);
  deleteProfile(id);
});

test("a pass doesn't start while another is running", async () => {
  const { runTick } = await import("@/server/scheduler");
  const first = runTick();
  assert.equal(await runTick(), null, "the second waits its turn");
  assert.equal(typeof (await first), "number");
  assert.equal(typeof (await runTick()), "number", "and runs once the first is done");
});
