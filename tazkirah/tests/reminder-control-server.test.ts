import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// a database of its own, no web push, and a local SMTP server that takes everything
const tmp = mkdtempSync(path.join(os.tmpdir(), "tazkirah-control-"));
Object.assign(process.env, { APP_DB: path.join(tmp, "app.db"), SCHEDULER: "off", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "" });

const accepted: string[] = [];
const smtp = net.createServer((s) => {
  s.on("error", () => {});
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
        rcpt.push(line.slice(8).replace(/[<>\s]/g, ""));
        s.write("250 ok\r\n");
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
const post = (body: unknown) =>
  new Request("http://localhost/api/track", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function profile(email: string, extra: Record<string, unknown> = {}) {
  const { upsertProfile, setPendingEmail, verifyEmailToken } = await import("@/server/appdb");
  const { DEFAULT_SETTINGS, sanitizeSettings } = await import("@/lib/settings");
  const id = randomUUID();
  // as the API stores them
  const settings = sanitizeSettings({ ...DEFAULT_SETTINGS, deeds: ["quran", "adhkar", "salah"], prayers: { salah: ["asr"] }, followUp: false, place, ...extra });
  upsertProfile(id, settings);
  verifyEmailToken(setPendingEmail(id, email));
  return { id, settings };
}

async function on(settings: Parameters<typeof import("@/lib/schedule").occurrencesOn>[0], d: number, deedId: string, prayer?: string) {
  const { occurrencesOn } = await import("@/lib/schedule");
  return occurrencesOn(settings, { y: 2027, m: 1, d }).find((o) => o.deedId === deedId && (!prayer || o.prayer === prayer));
}
const at = (o: { at: Date }, sec: number) => new Date(o.at.getTime() + sec * 1000);

test("the track API takes a deed's 'আজ করেছি' for the deeds that have it, as it takes a prayer's tick", async () => {
  const { POST } = await import("@/app/api/track/route");
  const { isTracked } = await import("@/server/appdb");
  const { id } = await profile("api@example.com");
  const day = new Date().toISOString().slice(0, 10);
  for (const item of ["done:quran", "done:adhkar:fajr", "done:tahajjud", "salah:asr"]) {
    assert.equal((await POST(post({ id, day, item, done: true }))).status, 200, item);
  }
  assert.ok(isTracked(id, day, "done:quran"));
  for (const item of ["done:anger", "done:adhkar", "done:quran:fajr", "done:constructor", "done:", "quran", "salah:witr", `done:${"x".repeat(60)}`]) {
    assert.equal((await POST(post({ id, day, item, done: true }))).status, 400, item);
  }
  // taken back
  assert.equal((await POST(post({ id, day, item: "done:quran", done: false }))).status, 200);
  assert.ok(!isTracked(id, day, "done:quran"));
  const { deleteProfile } = await import("@/server/appdb");
  deleteProfile(id);
});

test("email and web push skip a deed marked done that day, and only that deed's", async () => {
  const { setTrack, deleteProfile } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { id, settings } = await profile("done@example.com");
  // 5 January 2027: Quran at 20:30, the evening dhikr after Asr
  const quran = (await on(settings, 5, "quran"))!;
  const evening = (await on(settings, 5, "adhkar", "asr"))!;
  setTrack(id, quran.day, "done:quran", true);
  setTrack(id, evening.day, "done:adhkar:fajr", true); // the morning's mark leaves the evening's reminder
  await tick(at(quran, 60));
  assert.equal(mailsTo("done@example.com"), 0, "Quran was marked");
  await tick(at(evening, 60));
  assert.equal(mailsTo("done@example.com"), 1, "the evening dhikr comes");
  // the next day's Quran comes
  await tick(at((await on(settings, 6, "quran"))!, 60));
  assert.equal(mailsTo("done@example.com"), 2);
  deleteProfile(id);
});

test("a pause stops email and web push through its last day; they come back the day after", async () => {
  const { deleteProfile } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { id, settings } = await profile("paused@example.com", { pause: { until: "2027-01-08", scope: "salah" } });
  assert.deepEqual(settings.pause, { until: "2027-01-08", scope: "salah" });
  const unpaused = { ...settings, pause: null };
  const asr8 = (await on(unpaused, 8, "salah", "asr"))!;
  assert.equal(await on(settings, 8, "salah", "asr"), undefined, "Asr is paused on the last day");
  await tick(at(asr8, 60));
  assert.equal(mailsTo("paused@example.com"), 0, "nothing at Asr's time");
  await tick(at((await on(settings, 8, "quran"))!, 60));
  assert.equal(mailsTo("paused@example.com"), 1, "the other deeds still come");
  await tick(at((await on(settings, 9, "salah", "asr"))!, 60));
  assert.equal(mailsTo("paused@example.com"), 2, "Asr is back on the 9th");
  deleteProfile(id);

  const all = await profile("all@example.com", { pause: { until: "2027-01-10", scope: "all" } });
  assert.equal(await on(all.settings, 10, "quran"), undefined);
  await tick(at((await on({ ...all.settings, pause: null }, 10, "quran"))!, 60));
  assert.equal(mailsTo("all@example.com"), 0, "everything paused on the 10th");
  await tick(at((await on(all.settings, 11, "quran"))!, 60));
  assert.equal(mailsTo("all@example.com"), 1);
  deleteProfile(all.id);
});
