import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { sanitizeSettings, type Settings } from "@/lib/settings";
import { config } from "./config";

const APP_DB = config.appDb;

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
    CREATE TABLE IF NOT EXISTS attempt (
      profile_id TEXT NOT NULL, slot TEXT NOT NULL, channel TEXT NOT NULL,
      tries INTEGER NOT NULL, next_at INTEGER NOT NULL,
      PRIMARY KEY (profile_id, slot, channel)
    );
  `);
  // added after 1.0.9: failed sends in a row, and since when
  addColumn(handle, "push_sub", "fails", "INTEGER NOT NULL DEFAULT 0");
  addColumn(handle, "push_sub", "failing_since", "INTEGER");
  migrateHijri(handle);
  handle.pragma("foreign_keys = ON");
  return handle;
}

/**
 * Once, for profiles 1.0.9 saved: a place in Bangladesh still on Umm al-Qura's date gets −1, as the app's
 * own state does (store.ts migrate), since a web user may not open the site before Ramadan.
 */
function migrateHijri(db: Database.Database) {
  if ((db.pragma("user_version", { simple: true }) as number) >= 1) return;
  db.transaction(() => {
    if ((db.pragma("user_version", { simple: true }) as number) >= 1) return; // the web app or the worker got here first
    db.exec(`UPDATE profile SET settings = json_set(settings, '$.hijriAdjust', -1)
      WHERE json_valid(settings) AND json_extract(settings, '$.place.tz') IN ('Asia/Dhaka', 'Asia/Dacca')
        AND json_extract(settings, '$.hijriAdjust') = 0`);
    db.pragma("user_version = 1");
  }).immediate();
}

function addColumn(db: Database.Database, table: string, column: string, type: string) {
  const has = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
  if (has) return;
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  } catch (err) {
    // another process (the worker, or the web app) may have just added it
    if (!/duplicate column/i.test((err as Error).message)) throw err;
  }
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
function toProfile(r: RawProfile): ProfileRow {
  let raw: unknown = null;
  try {
    raw = JSON.parse(r.settings);
  } catch {
    console.error("[appdb] profile", r.id, "has unreadable settings");
  }
  return { ...r, settings: sanitizeSettings(raw) };
}

/** Settings as the API stores them are a few kB; anything larger was written before the size limit. */
const MAX_SETTINGS_JSON = 16 * 1024;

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
    for (const t of ["push_sub", "track", "sent", "rotation", "inbox", "attempt"]) db.prepare(`DELETE FROM ${t} WHERE profile_id = ?`).run(id);
    db.prepare(`DELETE FROM profile WHERE id = ?`).run(id);
  })();
}

/** Profiles that can actually receive something. A row that can't be read is logged and left out. */
export function deliverableProfiles(): ProfileRow[] {
  const rows = appdb()
    .prepare(
      `SELECT p.id, p.settings, p.email, p.email_status, p.email_token, p.email_sent_at FROM profile p
       WHERE p.email_status = 'verified' OR EXISTS (SELECT 1 FROM push_sub s WHERE s.profile_id = p.id)`,
    )
    .all() as RawProfile[];
  const out: ProfileRow[] = [];
  for (const r of rows) {
    try {
      out.push(toProfile(r));
    } catch (err) {
      console.error("[appdb] profile", r.id, (err as Error).message);
    }
  }
  return out;
}

// ───────────── push ─────────────
export type PushSubRow = { endpoint: string; p256dh: string; auth: string };
/** Devices a profile keeps; a new one beyond this replaces the one registered longest ago. */
export const MAX_PUSH_SUBS = 5;
/** Adds a device, or registers it again: a fresh row (the newest rowid), with no failures. */
export function addPushSub(profileId: string, sub: PushSubRow) {
  const db = appdb();
  db.transaction(() => {
    db.prepare(`INSERT OR REPLACE INTO push_sub (endpoint, profile_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)`).run(
      sub.endpoint,
      profileId,
      sub.p256dh,
      sub.auth,
      Date.now(),
    );
    db.prepare(
      `DELETE FROM push_sub WHERE profile_id = ? AND endpoint NOT IN
         (SELECT endpoint FROM push_sub WHERE profile_id = ? ORDER BY rowid DESC LIMIT ?)`,
    ).run(profileId, profileId, MAX_PUSH_SUBS);
  })();
}
export const removePushSub = (endpoint: string) => appdb().prepare(`DELETE FROM push_sub WHERE endpoint = ?`).run(endpoint);
export const pushSubsFor = (profileId: string) =>
  appdb().prepare(`SELECT endpoint, p256dh, auth FROM push_sub WHERE profile_id = ?`).all(profileId) as PushSubRow[];
export const pushSubOwner = (endpoint: string) =>
  (appdb().prepare(`SELECT profile_id FROM push_sub WHERE endpoint = ?`).get(endpoint) as { profile_id: string } | undefined)?.profile_id ?? null;
/** A delivered push: the device is fine again. */
export function pushSubOk(endpoint: string) {
  appdb().prepare(`UPDATE push_sub SET fails = 0, failing_since = NULL WHERE endpoint = ? AND fails > 0`).run(endpoint);
}
/** A failed push: how many in a row now, and since when (null if the device is gone). */
export function pushSubFailed(endpoint: string, now = Date.now()): { fails: number; since: number } | null {
  const r = appdb()
    .prepare(`UPDATE push_sub SET fails = fails + 1, failing_since = COALESCE(failing_since, ?) WHERE endpoint = ? RETURNING fails, failing_since`)
    .get(now, endpoint) as { fails: number; failing_since: number } | undefined;
  return r ? { fails: r.fails, since: r.failing_since } : null;
}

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
/** The address and status an email link's token belongs to, without changing anything. */
export function emailOfToken(token: string): { email: string | null; status: ProfileRow["email_status"] } | null {
  if (!token) return null;
  const r = appdb().prepare(`SELECT email, email_status FROM profile WHERE email_token = ?`).get(token) as
    | { email: string | null; email_status: ProfileRow["email_status"] }
    | undefined;
  return r ? { email: r.email, status: r.email_status } : null;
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
export const wasSent = (profileId: string, slot: string) =>
  Boolean(appdb().prepare(`SELECT 1 FROM sent WHERE profile_id = ? AND slot = ?`).get(profileId, slot));

// A reminder's channels still being tried ("email", "push:<endpoint hash>"): one row each, from the first
// attempt until it is delivered or given up. `next_at` is when it may be tried next; while a pass is sending,
// it is that pass's lease, so after a crash another pass picks the channel up once the lease runs out.

/** The first attempt at these channels, leased to the caller until `until`. */
export function startAttempts(profileId: string, slot: string, channels: string[], until: number) {
  const db = appdb();
  const add = db.prepare(`INSERT OR REPLACE INTO attempt (profile_id, slot, channel, tries, next_at) VALUES (?, ?, ?, 1, ?)`);
  db.transaction(() => channels.forEach((c) => add.run(profileId, slot, c, until)))();
}
/** Channels of a reminder that are due another try, taken (leased until `until`) so no other pass takes them too. */
export function takeAttempts(profileId: string, slot: string, now: number, until: number, maxTries: number): { channel: string; tries: number }[] {
  return appdb()
    .prepare(`UPDATE attempt SET tries = tries + 1, next_at = ? WHERE profile_id = ? AND slot = ? AND next_at <= ? AND tries < ? RETURNING channel, tries`)
    .all(until, profileId, slot, now, maxTries) as { channel: string; tries: number }[];
}
/** Try this channel again at `at`; false (and forgotten) once it has had `maxTries` tries. */
export function retryAttempt(profileId: string, slot: string, channel: string, at: number, maxTries: number): boolean {
  const db = appdb();
  if (db.prepare(`UPDATE attempt SET next_at = ? WHERE profile_id = ? AND slot = ? AND channel = ? AND tries < ?`).run(at, profileId, slot, channel, maxTries).changes) return true;
  endAttempt(profileId, slot, channel);
  return false;
}
/** Delivered, or failed for good. */
export function endAttempt(profileId: string, slot: string, channel: string) {
  appdb().prepare(`DELETE FROM attempt WHERE profile_id = ? AND slot = ? AND channel = ?`).run(profileId, slot, channel);
}
export function dropAttempts(profileId: string, slot: string) {
  appdb().prepare(`DELETE FROM attempt WHERE profile_id = ? AND slot = ?`).run(profileId, slot);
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

/** Housekeeping: keep logs bounded, and rewrite settings stored before the API checked them (too large, or not JSON). */
export function prune() {
  const now = Date.now();
  const cutoff = now - 40 * 86_400_000;
  const db = appdb();
  db.prepare(`DELETE FROM sent WHERE at < ?`).run(cutoff);
  db.prepare(`DELETE FROM inbox WHERE at < ?`).run(cutoff);
  db.prepare(`DELETE FROM track WHERE at < ?`).run(now - 120 * 86_400_000);
  db.prepare(`DELETE FROM attempt WHERE next_at < ?`).run(now - 86_400_000);
  const bad = db
    .prepare(`SELECT id, settings, email, email_status, email_token, email_sent_at FROM profile WHERE length(settings) > ? OR NOT json_valid(settings)`)
    .all(MAX_SETTINGS_JSON) as RawProfile[];
  const rewrite = db.prepare(`UPDATE profile SET settings = ? WHERE id = ?`);
  for (const r of bad) rewrite.run(JSON.stringify(toProfile(r).settings), r.id);
  // profiles that never got a way to be reached and haven't changed for a month: the device sends its
  // settings again whenever it needs its profile (turning on push or email, a test, checkPush)
  const idle = db
    .prepare(
      `SELECT id FROM profile p WHERE p.updated_at < ? AND p.email_status NOT IN ('verified', 'pending')
         AND NOT EXISTS (SELECT 1 FROM push_sub s WHERE s.profile_id = p.id) LIMIT 5000`,
    )
    .all(now - 30 * 86_400_000) as { id: string }[];
  for (const { id } of idle) deleteProfile(id);
}
