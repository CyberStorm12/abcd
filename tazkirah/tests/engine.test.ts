import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

// isolate the app database and the dev mail outbox
const tmp = mkdtempSync(path.join(os.tmpdir(), "tazkirah-test-"));
process.env.APP_DB = path.join(tmp, "app.db");
process.env.SCHEDULER = "off";
process.env.SMTP_URL = "";
after(() => rmSync(tmp, { recursive: true, force: true }));
const outbox = path.join(process.cwd(), ".mail-outbox");
const mailsSince = (t: number) => {
  try {
    return readdirSync(outbox)
      .filter((f) => f.endsWith(".html"))
      .map((f) => path.join(outbox, f))
      .filter((f) => Number(readFileSync(f).length) > 0 && Date.parse(path.basename(f, ".html").replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z/, "T$1:$2:$3.$4Z")) >= t);
  } catch {
    return [];
  }
};

test("reminder engine: due reminders go out once, follow-ups respect the tracker", async () => {
  const { upsertProfile, setPendingEmail, verifyEmailToken, inboxFor, setTrack, getProfile, unsubscribeEmailToken } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { occurrencesOn, passagesForDay } = await import("@/lib/schedule");
  const { getLibrary } = await import("@/server/library");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");

  assert.ok(getLibrary().deeds.salah?.length, "library.json must be generated (npm run data:reminders)");

  const id = randomUUID();
  const settings = {
    ...DEFAULT_SETTINGS,
    deeds: ["salah"],
    prayers: { salah: ["asr" as const] },
    place: { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" },
  };
  upsertProfile(id, settings);
  const token = setPendingEmail(id, "test@example.com");
  assert.equal(verifyEmailToken(token)?.email_status, "verified");

  const day = { y: 2026, m: 12, d: 2 };
  const [asr, follow] = occurrencesOn(settings, day);
  assert.equal(asr.kind, "main");
  assert.equal(follow.kind, "followup");

  const started = Date.now();
  assert.equal(await tick(new Date(asr.at.getTime() + 60_000)), 1, "Asr reminder is sent");
  assert.equal(await tick(new Date(asr.at.getTime() + 120_000)), 0, "…exactly once");
  assert.equal(await tick(new Date(asr.at.getTime() + 30 * 60_000)), 0, "nothing else is due");

  const mails = mailsSince(started - 1000);
  assert.ok(mails.length >= 1, "an email was written to the dev outbox");
  const html = readFileSync(mails[mails.length - 1], "utf8");
  assert.ok(html.includes("আসরের সময় হয়েছে"), "email title");
  const inbox = inboxFor(id);
  assert.equal(inbox[0].deed, "salah");
  const passage = getLibrary().deeds.salah.find((p) => p.ref === inbox[0].ref)!;
  const planned = passagesForDay(occurrencesOn(settings, day), getLibrary().deeds, settings.tone, day)[0]!;
  assert.equal(passage.ref, planned.ref, "the server sends the rotation's passage (the same one the phone app schedules)");
  assert.ok(html.includes(passage.citation), "email carries the citation");
  assert.ok(!passage.prayers || passage.prayers.includes("asr"), "prayer-specific passages only at their prayer");

  // follow-up suppressed when the prayer is ticked as done
  setTrack(id, follow.day, "salah:asr", true);
  assert.equal(await tick(new Date(follow.at.getTime() + 60_000)), 0, "no follow-up after ticking");
  // …but sent on a day it isn't ticked
  const next = occurrencesOn(settings, { y: 2026, m: 12, d: 3 });
  const f2 = next.find((o) => o.kind === "followup")!;
  await tick(new Date(next[0].at.getTime() + 60_000));
  assert.equal(await tick(new Date(f2.at.getTime() + 60_000)), 1, "follow-up when not ticked");

  // unsubscribing stops email delivery entirely (no push devices either)
  assert.ok(unsubscribeEmailToken(getProfile(id)!.email_token!));
  const later = occurrencesOn(settings, { y: 2026, m: 12, d: 4 })[0];
  assert.equal(await tick(new Date(later.at.getTime() + 60_000)), 0, "nothing after unsubscribe");
});

test("tahajjud goes out when the night's last third begins before midnight", async () => {
  const { upsertProfile, setPendingEmail, verifyEmailToken, inboxFor, deleteProfile } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { occurrencesOn } = await import("@/lib/schedule");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");
  const { addDays, hhmmIn, parseYmd, ymdIn, ymdKey, zonedTime } = await import("@/lib/time");

  // Harbin in June: the last third of the night that belongs to the next day begins before midnight
  const tz = "Asia/Shanghai";
  const settings = { ...DEFAULT_SETTINGS, deeds: ["tahajjud"], place: { lat: 45.8, lng: 126.53, label: "Harbin", tz } };
  let o: ReturnType<typeof occurrencesOn>[number] | undefined;
  for (let d = { y: 2027, m: 6, d: 1 }; !o && d.m === 6; d = addDays(d, 1)) {
    const x = occurrencesOn(settings, d)[0];
    if (x && ymdKey(ymdIn(x.at, tz)) !== x.day && hhmmIn(x.at, tz) < "23:40") o = x;
  }
  assert.ok(o, "a June night in Harbin whose last third begins before 23:40");

  const id = randomUUID();
  upsertProfile(id, settings);
  verifyEmailToken(setPendingEmail(id, "night@example.com"));
  assert.equal(await tick(new Date(o.at.getTime() + 60_000)), 1, "sent a minute after it begins");
  assert.equal(await tick(zonedTime(parseYmd(o.day), "00:01", tz)), 0, "and not again after midnight");
  const inbox = inboxFor(id);
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].deed, "tahajjud");
  deleteProfile(id);
});

test("one profile's unusable settings don't stop the reminders of profiles after it", async () => {
  const { appdb, upsertProfile, setPendingEmail, verifyEmailToken, inboxFor, deleteProfile } = await import("@/server/appdb");
  const { tick } = await import("@/server/scheduler");
  const { occurrencesOn } = await import("@/lib/schedule");
  const { DEFAULT_SETTINGS } = await import("@/lib/settings");

  const place = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
  // rows as an older server could have stored them, written before the profile they must not hold up
  const bad = [
    JSON.stringify({ ...DEFAULT_SETTINGS, deeds: ["salah"], method: "constructor", place }),
    // as JSON text: in an object literal "__proto__" would set the prototype instead of a key
    `{"deeds":["constructor","__proto__","toString"],"prayers":{"__proto__":["fajr"],"constructor":["isha"]},"method":"__proto__","place":${JSON.stringify(place)}}`,
    "{not json",
  ];
  const badIds = bad.map((settings) => {
    const id = randomUUID();
    appdb()
      .prepare(`INSERT INTO profile (id, settings, email, email_status, email_token, created_at, updated_at) VALUES (?, ?, ?, 'verified', ?, 0, 0)`)
      .run(id, settings, `${id}@example.com`, randomUUID());
    return id;
  });
  const victim = randomUUID();
  const settings = { ...DEFAULT_SETTINGS, deeds: ["salah"], prayers: { salah: ["dhuhr" as const] }, place };
  upsertProfile(victim, settings);
  verifyEmailToken(setPendingEmail(victim, "victim@example.com"));

  const dhuhr = occurrencesOn(settings, { y: 2027, m: 9, d: 1 }).find((x) => x.prayer === "dhuhr" && x.kind === "main")!;
  assert.ok((await tick(new Date(dhuhr.at.getTime() + 60_000))) >= 1);
  assert.equal(inboxFor(victim).length, 1, "the victim's Dhuhr reminder went out");
  for (const id of [...badIds, victim]) deleteProfile(id);
});
