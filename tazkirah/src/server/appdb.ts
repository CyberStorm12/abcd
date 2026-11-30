import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { sanitizeSettings, type Settings } from "@/lib/settings";

const APP_DB = process.env.APP_DB ?? path.join(process.cwd(), "data", "app.db");

let handle: Database.Database | null = null;
export function appdb(): Database.Database {
  if (handle) return handle;
  mkdirSync(path.dirname(APP_DB), { recursive: true });
  handle = new Database(APP_DB);
  handle.pragma("journal_mode = WAL");
  handle.pragma("busy_timeout = 5000");
  handle.exec(`
    CREATE TABLE IF NOT EXISTS profile (
      id TEXT PRIMARY KEY,
      settings TEXT NOT NULL,
      email TEXT,
      email_status TEXT NOT NULL DEFAULT 'none',
      email_token TEXT,
      email_sent_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS profile_email_token ON profile(email_token);
    CREATE TABLE IF NOT EXISTS push_sub (
      endpoint TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS push_sub_profile ON push_sub(profile_id);
    CREATE TABLE IF NOT EXISTS track (
      profile_id TEXT NOT NULL, day TEXT NOT NULL, item TEXT NOT NULL, at INTEGER NOT NULL,
      PRIMARY KEY (profile_id, day, item)
    );
    CREATE TABLE IF NOT EXISTS sent (
      profile_id TEXT NOT NULL, slot TEXT NOT NULL, at INTEGER NOT NULL,
      PRIMARY KEY (profile_id, slot)
    );
    CREATE TABLE IF NOT EXISTS rotation (
      profile_id TEXT NOT NULL, deed TEXT NOT NULL, idx INTEGER NOT NULL,
      PRIMARY KEY (profile_id, deed)
    );
    CREATE TABLE IF NOT EXISTS inbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id TEXT NOT NULL, at INTEGER NOT NULL, deed TEXT NOT NULL, ref TEXT NOT NULL,
      title TEXT NOT NULL, url TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS inbox_profile ON inbox(profile_id, at DESC);
  `);
  handle.pragma("foreign_keys = ON");
  return handle;
}

export const isProfileId = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

export type ProfileRow = {
  id: string;
  settings: Settings;
  email: string | null;
  email_status: "none" | "pending" | "verified";
  email_token: string | null;
  email_sent_at: number | null;
};

type RawProfile = Omit<ProfileRow, "settings"> & { settings: string };
const toProfile = (r: RawProfile): ProfileRow => ({ ...r, settings: sanitizeSettings(JSON.parse(r.settings)) });

export function upsertProfile(id: string, settings: Settings) {
  const now = Date.now();
  appdb()
    .prepare(
      `INSERT INTO profile (id, settings, created_at, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at`,
    )
    .run(id, JSON.stringify(settings), now, now);
}

export function getProfile(id: string): ProfileRow | null {
  const r = appdb().prepare(`SELECT id, settings, email, email_status, email_token, email_sent_at FROM profile WHERE id = ?`).get(id) as RawProfile | undefined;
  return r ? toProfile(r) : null;
}

export function deleteProfile(id: string) {
  const db = appdb();
  db.transaction(() => {
    for (const t of ["push_sub", "track", "sent", "rotation", "inbox"]) db.prepare(`DELETE FROM ${t} WHERE profile_id = ?`).run(id);
    db.prepare(`DELETE FROM profile WHERE id = ?`).run(id);
  })();
}

/** Profiles that can actually receive something. */
export function deliverableProfiles(): ProfileRow[] {
  const rows = appdb()
    .prepare(
      `SELECT p.id, p.settings, p.email, p.email_status, p.email_token, p.email_sent_at FROM profile p
       WHERE p.email_status = 'verified' OR EXISTS (SELECT 1 FROM push_sub s WHERE s.profile_id = p.id)`,
    )
    .all() as RawProfile[];
  return rows.map(toProfile);
}

// ───────────── push ─────────────
export type PushSubRow = { endpoint: string; p256dh: string; auth: string };
export function addPushSub(profileId: string, sub: PushSubRow) {
  appdb()
    .prepare(
      `INSERT INTO push_sub (endpoint, profile_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    )
    .run(sub.endpoint, profileId, sub.p256dh, sub.auth, Date.now());
}
export const removePushSub = (endpoint: string) => appdb().prepare(`DELETE FROM push_sub WHERE endpoint = ?`).run(endpoint);
export const pushSubsFor = (profileId: string) =>
  appdb().prepare(`SELECT endpoint, p256dh, auth FROM push_sub WHERE profile_id = ?`).all(profileId) as PushSubRow[];

// ───────────── email ─────────────
export function setPendingEmail(profileId: string, email: string): string {
  const token = randomBytes(24).toString("base64url");
  appdb()
    .prepare(`UPDATE profile SET email = ?, email_status = 'pending', email_token = ?, email_sent_at = ? WHERE id = ?`)
    .run(email, token, Date.now(), profileId);
  return token;
}
export function verifyEmailToken(token: string): ProfileRow | null {
  const db = appdb();
  const row = db.prepare(`SELECT id FROM profile WHERE email_token = ? AND email_status IN ('pending','verified')`).get(token) as { id: string } | undefined;
  if (!row) return null;
  db.prepare(`UPDATE profile SET email_status = 'verified' WHERE id = ?`).run(row.id);
  return getProfile(row.id);
}
export function unsubscribeEmailToken(token: string): boolean {
  return appdb().prepare(`UPDATE profile SET email_status = 'none' WHERE email_token = ?`).run(token).changes > 0;
}
export function clearEmail(profileId: string) {
  appdb().prepare(`UPDATE profile SET email_status = 'none' WHERE id = ?`).run(profileId);
}

// ───────────── tracking / dedupe / rotation / inbox ─────────────
export function setTrack(profileId: string, day: string, item: string, done: boolean) {
  const db = appdb();
  if (done) db.prepare(`INSERT OR REPLACE INTO track VALUES (?, ?, ?, ?)`).run(profileId, day, item, Date.now());
  else db.prepare(`DELETE FROM track WHERE profile_id = ? AND day = ? AND item = ?`).run(profileId, day, item);
}
export const isTracked = (profileId: string, day: string, item: string) =>
  Boolean(appdb().prepare(`SELECT 1 FROM track WHERE profile_id = ? AND day = ? AND item = ?`).get(profileId, day, item));

/** Returns false if this slot was already sent (so each reminder goes out once). */
export function claimSlot(profileId: string, slot: string): boolean {
  return appdb().prepare(`INSERT OR IGNORE INTO sent VALUES (?, ?, ?)`).run(profileId, slot, Date.now()).changes > 0;
}

export function nextRotation(profileId: string, deed: string): number {
  const db = appdb();
  const row = db.prepare(`SELECT idx FROM rotation WHERE profile_id = ? AND deed = ?`).get(profileId, deed) as { idx: number } | undefined;
  const idx = row ? row.idx + 1 : Math.floor(Math.random() * 1000);
  db.prepare(`INSERT OR REPLACE INTO rotation VALUES (?, ?, ?)`).run(profileId, deed, idx);
  return idx;
}

export function addInbox(profileId: string, item: { deed: string; ref: string; title: string; url: string }) {
  appdb().prepare(`INSERT INTO inbox (profile_id, at, deed, ref, title, url) VALUES (?, ?, ?, ?, ?, ?)`).run(profileId, Date.now(), item.deed, item.ref, item.title, item.url);
}
export const inboxFor = (profileId: string, limit = 30) =>
  appdb().prepare(`SELECT at, deed, ref, title, url FROM inbox WHERE profile_id = ? ORDER BY at DESC LIMIT ?`).all(profileId, limit) as {
    at: number; deed: string; ref: string; title: string; url: string;
  }[];

/** Housekeeping: keep logs bounded. */
export function prune() {
  const cutoff = Date.now() - 40 * 86_400_000;
  const db = appdb();
  db.prepare(`DELETE FROM sent WHERE at < ?`).run(cutoff);
  db.prepare(`DELETE FROM inbox WHERE at < ?`).run(cutoff);
  db.prepare(`DELETE FROM track WHERE at < ?`).run(Date.now() - 120 * 86_400_000);
}
