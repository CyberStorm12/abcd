import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import https from "node:https";
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import * as webpush from "web-push";

const tmp = mkdtempSync(path.join(os.tmpdir(), "tazkirah-push-"));
const vapid = webpush.generateVAPIDKeys();
Object.assign(process.env, {
  APP_DB: path.join(tmp, "app.db"),
  SCHEDULER: "off",
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  VAPID_SUBJECT: "mailto:test@example.com",
});

// a push service on this machine: requests for fcm.googleapis.com are sent to it
const TLS = {
  key: "-----BEGIN PRIVATE KEY-----\nMIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgFT2Vw+4pxYcBBoR0\n2khjHUvANeux7DY3xYRBe80+G7ShRANCAAQ64w9iCeWC5GC4lQkcc0RJ32qztgsL\n04fJ788N75K1wg/tfyBzpO+mH4Qf2B8OP5Nu0G9jFU8RE0nmH0Z6ICaQ\n-----END PRIVATE KEY-----\n",
  cert: "-----BEGIN CERTIFICATE-----\nMIIBgDCCASWgAwIBAgIUFnRLJzLKNg/rqcXUOmHun79yfXkwCgYIKoZIzj0EAwIw\nFDESMBAGA1UEAwwJcHVzaC50ZXN0MCAXDTI2MTIwMjA0NDk1MloYDzIxMjYxMTA4\nMDQ0OTUyWjAUMRIwEAYDVQQDDAlwdXNoLnRlc3QwWTATBgcqhkjOPQIBBggqhkjO\nPQMBBwNCAAQ64w9iCeWC5GC4lQkcc0RJ32qztgsL04fJ788N75K1wg/tfyBzpO+m\nH4Qf2B8OP5Nu0G9jFU8RE0nmH0Z6ICaQo1MwUTAdBgNVHQ4EFgQUQ0bMevUIIUy7\n5SgT3ueVWSRy3twwHwYDVR0jBBgwFoAUQ0bMevUIIUy75SgT3ueVWSRy3twwDwYD\nVR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAgNJADBGAiEAhSHnWubzRigpo+dhC5nK\nYw7x2tE5jQmbWnLFzw8K/n8CIQCUDxN+oHiVTpkTslwujj3q/OIVq7sTcyoC1eRK\ne4f6Vg==\n-----END CERTIFICATE-----\n",
};
let mode: "ok" | "gone" | "busy" | "silent" | "trickle" = "ok";
let requests = 0;
let open = 0;
const server = https.createServer(TLS, (req, res) => {
  requests++;
  req.resume();
  req.on("end", () => {
    if (mode === "ok") res.writeHead(201).end();
    else if (mode === "gone") res.writeHead(410).end();
    else if (mode === "busy") res.writeHead(503).end();
    else if (mode === "trickle") {
      // a status line, then one header byte every 200 ms: never idle, never done
      const sock = req.socket;
      sock.write("HTTP/1.1 201 Created\r\nX-Slow: ");
      const iv = setInterval(() => (sock.destroyed ? clearInterval(iv) : sock.write("a")), 200);
    }
    // silent: no answer at all
  });
});
server.on("secureConnection", (s) => {
  open++;
  s.on("close", () => open--);
});
const realRequest = https.request;
(https as { request: typeof https.request }).request = ((opts: https.RequestOptions, cb?: (res: unknown) => void) =>
  realRequest(
    opts.hostname === "fcm.googleapis.com"
      ? { ...opts, hostname: "127.0.0.1", port: (server.address() as AddressInfo).port, rejectUnauthorized: false }
      : opts,
    cb as never,
  )) as typeof https.request;

before(() => new Promise<void>((r) => server.listen(0, "127.0.0.1", r)));
after(() => {
  server.closeAllConnections();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
});

function browserKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") };
}
const payload = { title: "আসরের সময় হয়েছে", body: "“…” — সহীহ বুখারী ৫৫৩", url: "/r?d=salah&ref=bukhari%3A553&p=asr", tag: "salah-asr-main" };
const waitFor = async (cond: () => boolean, ms = 2000) => {
  for (const end = Date.now() + ms; !cond() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 20));
  return cond();
};

test("only the browsers' push services are accepted as endpoints", async () => {
  const { isPushEndpoint } = await import("@/server/push");
  for (const ok of [
    "https://fcm.googleapis.com/fcm/send/abc:APA91b",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://web.push.apple.com/QGuQyavXutnMH",
    "https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB",
    "https://fcm.googleapis.com:443/fcm/send/abc",
    // Chrome Beta, Dev and Canary, and unbranded Chromium
    "https://jmt17.google.com/fcm/send/abc:APA91b",
  ]) assert.ok(isPushEndpoint(ok), ok);
  for (const bad of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://127.0.0.1/admin",
    "https://[::1]/x",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilfcm.googleapis.com/x",
    "https://x.jmt17.google.com/x",
    "https://jmt17.google.com.evil.example/x",
    "https://notify.windows.com.evil.example/x",
    "https://user:pw@fcm.googleapis.com/x",
    "https://example.com/push",
    "not a url",
    `https://fcm.googleapis.com/${"a".repeat(1000)}`,
  ]) assert.ok(!isPushEndpoint(bad), bad);
});

test("subscription keys must be what a browser makes", async () => {
  const { validKeys } = await import("@/server/push");
  const k = browserKeys();
  assert.ok(validKeys(k.p256dh, k.auth));
  const point = Buffer.from(k.p256dh, "base64url");
  assert.ok(!validKeys("x", "y"), "garbage");
  assert.ok(!validKeys(k.p256dh, randomBytes(15).toString("base64url")), "short auth");
  assert.ok(!validKeys(point.subarray(0, 64).toString("base64url"), k.auth), "64 bytes");
  assert.ok(!validKeys(Buffer.concat([Buffer.from([2]), point.subarray(1)]).toString("base64url"), k.auth), "not uncompressed");
  const off = Buffer.alloc(65, 7);
  off[0] = 4;
  assert.ok(!validKeys(off.toString("base64url"), k.auth), "not a point on the curve");
});

test("a push service that never answers, or trickles, is given up at the deadline and its connection closed", async () => {
  const { addPushSub, upsertProfile } = await import("@/server/appdb");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const { pushTo } = await import("@/server/push");
  const id = randomUUID();
  upsertProfile(id, DEFAULT_SETTINGS);
  const sub = { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, ...browserKeys() };
  addPushSub(id, sub);

  mode = "ok";
  assert.deepEqual(await pushTo(sub, payload, 1500), { ok: true });

  for (const m of ["silent", "trickle"] as const) {
    mode = m;
    const t0 = Date.now();
    const r = await pushTo(sub, payload, 1500);
    const took = Date.now() - t0;
    assert.equal(r.ok, false, m);
    assert.ok(!r.ok && r.transient, `${m}: worth another try`);
    assert.ok(took >= 1400 && took < 4000, `${m}: gave up after ${took} ms`);
    assert.ok(await waitFor(() => open === 0), `${m}: connection closed`);
  }
});

test("devices: gone ones are removed at once, failing ones only after a streak over days", async () => {
  const { addPushSub, appdb, pushSubsFor, upsertProfile } = await import("@/server/appdb");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const { pushTo } = await import("@/server/push");
  const id = randomUUID();
  upsertProfile(id, DEFAULT_SETTINGS);
  const has = (endpoint: string) => pushSubsFor(id).some((s) => s.endpoint === endpoint);

  // the push service says it's gone
  const gone = { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, ...browserKeys() };
  addPushSub(id, gone);
  mode = "gone";
  const r = await pushTo(gone, payload);
  assert.ok(!r.ok && !r.transient);
  assert.ok(!has(gone.endpoint), "410: removed");

  // stored before the server checked them: removed without a request being made
  const before = requests;
  for (const bad of [
    { endpoint: "https://127.0.0.1:9/admin", ...browserKeys() },
    { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, p256dh: "x", auth: "y" },
  ]) {
    addPushSub(id, bad);
    const out = await pushTo(bad, payload);
    assert.ok(!out.ok && !out.transient);
    assert.ok(!has(bad.endpoint), bad.endpoint);
  }
  assert.equal(requests, before, "nothing was sent to them");

  // busy: kept, and retried; removed only after 5 failures in a row spanning 3 days
  const busy = { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, ...browserKeys() };
  addPushSub(id, busy);
  mode = "busy";
  for (let i = 0; i < 6; i++) {
    const out = await pushTo(busy, payload);
    assert.ok(!out.ok && out.transient, "503 is worth another try");
  }
  assert.ok(has(busy.endpoint), "six failures within minutes: kept");
  mode = "ok";
  assert.ok((await pushTo(busy, payload)).ok);
  const row = () => appdb().prepare(`SELECT fails, failing_since FROM push_sub WHERE endpoint = ?`).get(busy.endpoint) as { fails: number; failing_since: number | null };
  assert.deepEqual(row(), { fails: 0, failing_since: null }, "a delivery resets the streak");
  mode = "busy";
  for (let i = 0; i < 4; i++) await pushTo(busy, payload);
  appdb().prepare(`UPDATE push_sub SET failing_since = ? WHERE endpoint = ?`).run(Date.now() - 4 * 86_400_000, busy.endpoint);
  const last = await pushTo(busy, payload);
  assert.ok(!last.ok && !last.transient);
  assert.ok(!has(busy.endpoint), "the fifth failure, four days into the streak: removed");
});

test("a profile keeps at most five devices; a new one replaces the one registered longest ago", async () => {
  const { addPushSub, pushSubsFor, upsertProfile } = await import("@/server/appdb");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const id = randomUUID();
  upsertProfile(id, DEFAULT_SETTINGS);
  const subs = Array.from({ length: 6 }, (_, i) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/d${i}-${randomUUID()}`, ...browserKeys() }));
  for (const s of subs.slice(0, 5)) addPushSub(id, s);
  addPushSub(id, subs[0]); // registered again: now the newest
  addPushSub(id, subs[5]);
  const kept = new Set(pushSubsFor(id).map((s) => s.endpoint));
  assert.equal(kept.size, 5);
  assert.ok(kept.has(subs[0].endpoint) && kept.has(subs[5].endpoint));
  assert.ok(!kept.has(subs[1].endpoint), "the oldest registration went");
});
