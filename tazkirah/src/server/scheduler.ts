import { DEED_BY_ID } from "@/content/deeds";
import { occurrencesOn, passagesForDay, pickPassage, type Occurrence } from "@/lib/schedule";
import type { LibraryPassage } from "@/content/library-types";
import { fullQuote, passageBn, reminderTitle, reminderUrl } from "@/lib/message";
import { addDays, ymdIn } from "@/lib/time";
import { config } from "./config";
import { addInbox, claimSlot, deliverableProfiles, isTracked, nextRotation, prune, type ProfileRow } from "./appdb";
import { getLibrary } from "./library";
import { pushToProfile } from "./push";
import { reminderEmail, sendMail } from "./mailer";

/** Reminders up to this late are still sent (covers restarts / missed ticks). */
const GRACE_MS = 15 * 60_000;

export type DeliveryResult = { push: number; email: boolean; title: string; ref: string };

/** Builds and sends one reminder for one occurrence through every active channel. */
export async function deliver(
  profile: ProfileRow,
  o: Pick<Occurrence, "deedId" | "prayer" | "kind">,
  chosen?: LibraryPassage | null,
): Promise<DeliveryResult | null> {
  const deed = DEED_BY_ID[o.deedId];
  const lib = getLibrary().deeds[o.deedId];
  if (!deed || !lib?.length) return null;
  const s = profile.settings;
  const passage = chosen ?? pickPassage(lib, s.tone, o.prayer, nextRotation(profile.id, o.deedId));
  const title = reminderTitle(o);
  const url = reminderUrl(o, passage.ref);
  // long enough that a warning's consequence isn't cut off where the system shows expanded text
  const body = `“${fullQuote(passage, s.translation, 420)}” — ${passage.citation}`;

  const push = await pushToProfile(profile.id, { title, body, url, tag: `${o.deedId}-${o.prayer ?? ""}-${o.kind}` });

  let email = false;
  if (profile.email_status === "verified" && profile.email && profile.email_token) {
    const unsubscribeUrl = `${config.appUrl}/api/email/unsubscribe?token=${encodeURIComponent(profile.email_token)}`;
    const { html, text } = reminderEmail({
      title,
      passage,
      bnText: passageBn(passage, s.translation),
      url: `${config.appUrl}${url}`,
      unsubscribeUrl,
      deedTitle: deed.title,
    });
    try {
      await sendMail({ to: profile.email, subject: `${title} · ${passage.citation}`, html, text, unsubscribeUrl });
      email = true;
    } catch (err) {
      console.error("[mail]", (err as Error).message);
    }
  }
  addInbox(profile.id, { deed: o.deedId, ref: passage.ref, title, url });
  return { push, email, title, ref: passage.ref };
}

/** One scheduler pass: send everything that became due since the last pass. */
export async function tick(now = new Date()) {
  let sent = 0;
  for (const profile of deliverableProfiles()) {
    const s = profile.settings;
    if (!s.place || !s.deeds.length) continue;
    const today = ymdIn(now, s.place.tz);
    const lib = getLibrary().deeds;
    // same rotation as the phone app
    const due = [addDays(today, -1), today].flatMap((day) => {
      const occ = occurrencesOn(s, day);
      const chosen = passagesForDay(occ, lib, s.tone, day);
      return occ.map((o, k) => ({ ...o, passage: chosen[k] }));
    }).filter((o) => o.at.getTime() <= now.getTime() && now.getTime() - o.at.getTime() < GRACE_MS);
    for (const o of due) {
      if (o.kind === "followup" && o.prayer && isTracked(profile.id, o.day, `salah:${o.prayer}`)) continue;
      if (!claimSlot(profile.id, o.slot)) continue;
      try {
        if (await deliver(profile, o, o.passage)) sent++;
      } catch (err) {
        console.error("[scheduler]", o.slot, (err as Error).message);
      }
    }
  }
  return sent;
}

declare global {
  var __tazkirahScheduler: ReturnType<typeof setInterval> | undefined;
}

export function startScheduler() {
  if (!config.schedulerEnabled || globalThis.__tazkirahScheduler) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const n = await tick();
      if (n) console.log(`[scheduler] sent ${n} reminder(s)`);
    } catch (err) {
      console.error("[scheduler]", err);
    } finally {
      running = false;
    }
  };
  globalThis.__tazkirahScheduler = setInterval(run, 30_000);
  setInterval(() => prune(), 6 * 3600_000);
  void run();
  console.log("[scheduler] started (every 30s)");
}
