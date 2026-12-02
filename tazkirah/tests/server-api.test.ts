import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = mkdtempSync(path.join(os.tmpdir(), "tazkirah-api-"));
Object.assign(process.env, { APP_DB: path.join(tmp, "app.db"), SCHEDULER: "off", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "" });

// an SMTP server that takes everything, recording each message's recipient
const mails: string[] = [];
const smtp = net.createServer((s) => {
  s.on("error", () => {});
  s.write("220 sink\r\n");
  let buf = "";
  let data = false;
  let to = "";
  s.on("data", (d) => {
    buf += d.toString("latin1");
    for (let i; (i = buf.indexOf("\r\n")) >= 0; ) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (data) {
        if (line === ".") {
          data = false;
          mails.push(to);
          s.write("250 queued\r\n");
        }
      } else if (/^RCPT TO:/i.test(line)) {
        to = line.slice(8).replace(/[<>\s]/g, "");
        s.write("250 ok\r\n");
      } else if (/^DATA/i.test(line)) {
        data = true;
        s.write("354 go\r\n");
      } else if (/^QUIT/i.test(line)) s.end("221 bye\r\n");
      else s.write(/^EHLO/i.test(line) ? "250-sink\r\n250 8BITMIME\r\n" : "250 ok\r\n");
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

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const get = (url: string) => new Request(`http://localhost${url}`);

async function newProfile(deeds = ["salah"]) {
  const { upsertProfile } = await import("@/server/appdb");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const id = randomUUID();
  upsertProfile(id, { ...DEFAULT_SETTINGS, deeds, place: { lat: 23.81, lng: 90.41, label: "ঢাকা", tz: "Asia/Dhaka" } });
  return id;
}
function browserSub(endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { endpoint, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } };
}

test("JSON bodies are limited in size and must be JSON", async () => {
  const { POST } = await import("@/app/api/profile/route");
  const big = { id: randomUUID(), settings: { deeds: Array(4000).fill("salah") } };
  assert.equal((await POST(post("/api/profile", big))).status, 413, "over 16 kB");
  const chunk = new TextEncoder().encode(`{"id":"${randomUUID()}","pad":"${"x".repeat(20_000)}"}`);
  const stream = new ReadableStream({ start: (c) => (c.enqueue(chunk), c.close()) });
  const streamed = new Request("http://localhost/api/profile", { method: "POST", body: stream, duplex: "half" } as RequestInit);
  assert.equal(streamed.headers.get("content-length"), null);
  assert.equal((await POST(streamed)).status, 413, "over 16 kB without a Content-Length");
  assert.equal((await POST(post("/api/profile", "not json"))).status, 400);
  assert.equal((await POST(post("/api/profile", { id: randomUUID(), settings: {} }))).status, 200);
});

test("the client's address comes from X-Forwarded-For only behind trusted proxies", async () => {
  const { clientIp, take } = await import("@/server/ratelimit");
  const { config } = await import("@/server/config");
  const req = (xff: string) => new Request("http://localhost/", { headers: { "x-forwarded-for": xff } });
  assert.equal(clientIp(req("6.6.6.6")), null, "without a proxy the header is the client's own word");
  config.trustedProxies = 1;
  assert.equal(clientIp(req("6.6.6.6, 203.0.113.7")), "203.0.113.7", "what the proxy saw, not what the client wrote");
  config.trustedProxies = 2;
  assert.equal(clientIp(req("6.6.6.6, 203.0.113.7, 10.0.0.2")), "203.0.113.7");
  assert.equal(clientIp(req("203.0.113.7")), null, "fewer entries than proxies");
  config.trustedProxies = 0;

  const k = randomUUID();
  assert.equal(take([`a${k}`, 1, 60_000], [`b${k}`, 0, 60_000]), false);
  assert.equal(take([`a${k}`, 1, 60_000]), true, "a refused request used up nothing");
  assert.equal(take([`a${k}`, 1, 60_000]), false);
});

test("email addresses: only plain ones, and at most 3 mails a day to one inbox however it is written", async () => {
  const { POST } = await import("@/app/api/email/route");
  for (const bad of ["g1:victim@corp.com;", "x<victim@corp.com>", "victim@corp.com,", "(c)victim@corp.com", "a,victim@corp.com", '"v"victim@corp.com', "victim@corp", "vic tim@corp.com"]) {
    const res = await POST(post("/api/email", { id: await newProfile(), email: bad }));
    assert.equal(res.status, 400, bad);
  }
  const before = mails.length;
  const variants = ["Fatima.Rahman@gmail.com", "fatimarahman+1@gmail.com", "f.a.t.i.m.a.rahman@googlemail.com", "fatima.rahman+x@gmail.com"];
  const statuses: number[] = [];
  for (const [i, email] of variants.entries()) {
    const res = await POST(post("/api/email", { id: await newProfile(), email }, { "x-forwarded-for": `198.51.100.${i}` }));
    statuses.push(res.status);
  }
  assert.deepEqual(statuses, [200, 200, 200, 429]);
  assert.equal(mails.length - before, 3);
  assert.equal(mails.at(-1), "f.a.t.i.m.a.rahman@googlemail.com", "sent to the address as written");
});

test("verification mails stop at a site-wide hourly cap", async () => {
  const { POST } = await import("@/app/api/email/route");
  let ok = 0;
  let refused = 0;
  for (let i = 0; i < 40 && !refused; i++) {
    const res = await POST(post("/api/email", { id: await newProfile(), email: `person${i}@example.org` }, { "x-forwarded-for": `198.51.100.${i}` }));
    if (res.status === 200) ok++;
    else if (res.status === 503) {
      refused++;
      // the site's allowance, not this user's doing: the message must not blame them
      assert.match((await res.json()).error, /এখন যাচাই ইমেইল পাঠানো যাচ্ছে না/);
    }
  }
  assert.equal(refused, 1);
  assert.equal(ok + 3, 30, "30 an hour, counting the 3 sent in the test before");
});

test("the links in emails only ask; the change takes a POST", async () => {
  const verify = await import("@/app/api/email/verify/route");
  const unsub = await import("@/app/api/email/unsubscribe/route");
  const { getProfile, setPendingEmail } = await import("@/server/appdb");
  const id = await newProfile();
  const token = setPendingEmail(id, "reader@example.com");
  const q = `?token=${encodeURIComponent(token)}`;

  const page = await verify.GET(get(`/api/email/verify${q}`));
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<form method="post" action="\/api\/email\/verify\?token=/);
  assert.match(html, /reader@example\.com/);
  await verify.GET(get(`/api/email/verify${q}`));
  assert.equal(getProfile(id)!.email_status, "pending", "a scanner opening the link verifies nothing");
  const done = await verify.POST(post(`/api/email/verify${q}`, ""));
  assert.equal(done.status, 303);
  assert.match(done.headers.get("location")!, /\/amal\?email=verified$/);
  assert.equal(getProfile(id)!.email_status, "verified");
  assert.match((await verify.GET(get(`/api/email/verify${q}`))).headers.get("location")!, /email=verified$/);
  assert.match((await verify.GET(get("/api/email/verify?token=nope-nope-nope"))).headers.get("location")!, /email=invalid$/);

  const ask = await unsub.GET(get(`/api/email/unsubscribe${q}`));
  const askHtml = await ask.text();
  assert.match(askHtml, /<form method="post"/);
  assert.match(askHtml, /name="List-Unsubscribe" value="One-Click"/);
  assert.equal(getProfile(id)!.email_status, "verified", "opening the link unsubscribes nothing");
  const off = await unsub.POST(post(`/api/email/unsubscribe${q}`, "List-Unsubscribe=One-Click", { "content-type": "application/x-www-form-urlencoded" }));
  assert.equal(off.status, 200, "RFC 8058: a page, not a redirect");
  assert.match(await off.text(), /বন্ধ করা হয়েছে/);
  assert.equal(getProfile(id)!.email_status, "none");
  assert.match(await (await unsub.GET(get(`/api/email/unsubscribe${q}`))).text(), /বন্ধ আছে/);
  assert.match(await (await unsub.GET(get("/api/email/unsubscribe?token=unknown"))).text(), /আর কার্যকর নয়/);
});

test("push subscriptions: browsers' push services only, real keys, and a replaced one swapped by its old address", async () => {
  const { POST } = await import("@/app/api/push/subscribe/route");
  const { pushSubsFor } = await import("@/server/appdb");
  const id = await newProfile();
  assert.equal((await POST(post("/api/push/subscribe", { id, subscription: browserSub("https://127.0.0.1:8443/admin") }))).status, 422);
  assert.equal((await POST(post("/api/push/subscribe", { id, subscription: browserSub("http://fcm.googleapis.com/x") }))).status, 422);
  const garbage = { ...browserSub(), keys: { p256dh: "x", auth: "y" } };
  assert.equal((await POST(post("/api/push/subscribe", { id, subscription: garbage }))).status, 400);
  assert.equal((await POST(post("/api/push/subscribe", { id: randomUUID(), subscription: browserSub() }))).status, 400, "unknown profile");
  const first = browserSub();
  assert.equal((await POST(post("/api/push/subscribe", { id, subscription: first }))).status, 200);
  assert.deepEqual(pushSubsFor(id).map((s) => s.endpoint), [first.endpoint]);
  // the service worker's pushsubscriptionchange: no profile id, the old endpoint instead
  const next = browserSub();
  assert.equal((await POST(post("/api/push/subscribe", { oldEndpoint: first.endpoint, subscription: next }))).status, 200);
  assert.deepEqual(pushSubsFor(id).map((s) => s.endpoint), [next.endpoint]);
  assert.equal((await POST(post("/api/push/subscribe", { oldEndpoint: "https://fcm.googleapis.com/unknown", subscription: browserSub() }))).status, 400);
});

test("prayer marks are kept only for days around today", async () => {
  const { POST } = await import("@/app/api/track/route");
  const id = await newProfile();
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  assert.equal((await POST(post("/api/track", { id, day: day(0), item: "salah:isha", done: true }))).status, 200);
  assert.equal((await POST(post("/api/track", { id, day: day(-1), item: "salah:isha", done: true }))).status, 200);
  assert.equal((await POST(post("/api/track", { id, day: day(-30), item: "salah:isha", done: true }))).status, 400);
  assert.equal((await POST(post("/api/track", { id, day: "9999-01-01", item: "salah:isha", done: true }))).status, 400);
});

test("the test button says when there is nothing to send with, and a sample's link marks nothing", async () => {
  const { POST } = await import("@/app/api/test/route");
  const { inboxFor, setPendingEmail, verifyEmailToken } = await import("@/server/appdb");
  const id = await newProfile();
  const none = await POST(post("/api/test", { id }));
  assert.equal(none.status, 400);
  assert.match((await none.json()).error, /নোটিফিকেশন বা ইমেইল চালু করুন/);
  verifyEmailToken(setPendingEmail(id, "sample@example.com"));
  const sent = await POST(post("/api/test", { id }));
  assert.equal(sent.status, 200);
  assert.equal((await sent.json()).email, true);
  assert.match(inboxFor(id)[0].url, /[?&]test=1(&|$)/);
});

test("profile writes are limited per profile", async () => {
  const { POST } = await import("@/app/api/profile/route");
  const id = randomUUID();
  const statuses = [];
  for (let i = 0; i < 61; i++) statuses.push((await POST(post("/api/profile", { id, settings: {} }))).status);
  assert.deepEqual(statuses.slice(0, 60), Array(60).fill(200));
  assert.equal(statuses[60], 429);
});

test("profiles that never got a way to be reached are pruned after a month; others stay", async () => {
  const { appdb, addPushSub, getProfile, prune, setPendingEmail, verifyEmailToken } = await import("@/server/appdb");
  const idle = await newProfile();
  const withPush = await newProfile();
  const withEmail = await newProfile();
  const recent = await newProfile();
  const sub = browserSub();
  addPushSub(withPush, { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth });
  verifyEmailToken(setPendingEmail(withEmail, "kept@example.com"));
  const old = Date.now() - 31 * 86_400_000;
  for (const id of [idle, withPush, withEmail]) appdb().prepare(`UPDATE profile SET updated_at = ? WHERE id = ?`).run(old, id);
  prune();
  assert.equal(getProfile(idle), null);
  assert.ok(getProfile(withPush));
  assert.ok(getProfile(withEmail));
  assert.ok(getProfile(recent));
});
