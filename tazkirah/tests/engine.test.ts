import { test } from "node:test";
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

  rmSync(tmp, { recursive: true, force: true });
});
