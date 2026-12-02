import { test } from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";
import * as webpush from "web-push";

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

/** Decrypts an aes128gcm Web Push body the way a browser does (RFC 8291 / RFC 8188). */
function decrypt(body: Buffer, client: ReturnType<typeof createECDH>, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const serverPublic = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);
  const ecdh = client.computeSecret(serverPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), client.getPublicKey(), serverPublic, Buffer.from([1])]);
  const ikm = hmac(hmac(auth, ecdh), keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const padded = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  return padded.subarray(0, padded.lastIndexOf(2)).toString("utf8");
}

test("push payloads are encrypted for the device and signed with VAPID", () => {
  const vapid = webpush.generateVAPIDKeys();
  const client = createECDH("prime256v1");
  client.generateKeys();
  const auth = randomBytes(16);
  const subscription = {
    endpoint: "https://push.example.test/send/abc",
    keys: { p256dh: client.getPublicKey().toString("base64url"), auth: auth.toString("base64url") },
  };
  const payload = JSON.stringify({ title: "আসরের সময় হয়েছে", body: "“…” — সহীহ বুখারী ৫৫৩", url: "/r?d=salah&ref=bukhari%3A553&p=asr", tag: "salah-asr-main" });
  const req = webpush.generateRequestDetails(subscription, payload, {
    vapidDetails: { subject: "mailto:test@example.com", publicKey: vapid.publicKey, privateKey: vapid.privateKey },
    TTL: 3600,
    urgency: "high",
  });
  const headers = req.headers as Record<string, string>;
  assert.equal(headers["Content-Encoding"], "aes128gcm");
  assert.match(headers.Authorization, new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${vapid.publicKey}$`));
  assert.equal(String(headers.TTL), "3600");
  assert.equal(decrypt(Buffer.from(req.body as Buffer), client, auth), payload);
});

test("a web push carries every passage whole, in each translation, well inside the 4 kB push limit", async () => {
  const { getLibrary } = await import("@/server/library");
  const { fullQuote, reminderTitle, reminderUrl } = await import("@/lib/message");
  const { DEED_BY_ID } = await import("@/content/deeds");
  const lib = getLibrary().deeds;
  assert.ok(Object.keys(lib).length, "library.json must be generated (npm run data:reminders)");

  const titles = Object.keys(DEED_BY_ID).flatMap((deedId) =>
    ([undefined, "fajr", "dhuhr", "asr", "maghrib", "isha"] as const).flatMap((prayer) =>
      (["main", "followup"] as const).map((kind) => reminderTitle({ deedId, prayer, kind })),
    ),
  );
  const title = titles.reduce((a, b) => (Buffer.byteLength(b) > Buffer.byteLength(a) ? b : a));
  for (const [deedId, passages] of Object.entries(lib)) {
    for (const p of passages) {
      for (const tr of ["zakaria", "taisirul", "muhiuddin"] as const) {
        const quote = fullQuote(p, tr);
        assert.ok(!quote.endsWith(" …"), `${p.ref} (${tr}) is cut short in a push`);
        // as the scheduler builds it (scheduler.ts compose), with the longest title and link
        const body = `“${quote}” — ${p.citation}`;
        const url = `${reminderUrl({ deedId, prayer: "isha", kind: "followup", day: "2026-12-02" }, p.ref)}&test=1`;
        const bytes = Buffer.byteLength(JSON.stringify({ title, body, url, tag: `${deedId}-isha-followup` }));
        assert.ok(bytes < 3900, `${p.ref} (${tr}): ${bytes} bytes`);
      }
    }
  }
});
