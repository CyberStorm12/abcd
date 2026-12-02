import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

// a database as 1.0.9 left it: profiles saved with Umm al-Qura's date (hijriAdjust 0)
const tmp = mkdtempSync(path.join(os.tmpdir(), "tazkirah-migrate-"));
const file = path.join(tmp, "app.db");
Object.assign(process.env, { APP_DB: file, SCHEDULER: "off" });
{
  const old = new Database(file);
  old.exec(`CREATE TABLE profile (id TEXT PRIMARY KEY, settings TEXT NOT NULL, email TEXT, email_status TEXT NOT NULL DEFAULT 'none',
    email_token TEXT, email_sent_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
  const put = old.prepare(`INSERT INTO profile (id, settings, created_at, updated_at) VALUES (?, ?, 0, 0)`);
  const place = (tz: string) => ({ lat: 0, lng: 0, label: "x", tz });
  put.run("dhaka-0", JSON.stringify({ deeds: ["salah"], place: place("Asia/Dhaka"), hijriAdjust: 0 }));
  put.run("dhaka-1", JSON.stringify({ deeds: ["salah"], place: place("Asia/Dhaka"), hijriAdjust: 1 }));
  put.run("london-0", JSON.stringify({ deeds: ["salah"], place: place("Europe/London"), hijriAdjust: 0 }));
  put.run("broken", "not json");
  old.close();
}

test("profiles 1.0.9 saved in Bangladesh on Umm al-Qura's date move a day back, once", async () => {
  const { appdb } = await import("@/server/appdb");
  const db = appdb();
  const adjust = (id: string) => {
    const row = db.prepare(`SELECT settings FROM profile WHERE id = ?`).get(id) as { settings: string };
    try {
      return (JSON.parse(row.settings) as { hijriAdjust: number }).hijriAdjust;
    } catch {
      return null;
    }
  };
  assert.equal(adjust("dhaka-0"), -1);
  assert.equal(adjust("dhaka-1"), 1, "a value someone chose stays");
  assert.equal(adjust("london-0"), 0);
  assert.equal(adjust("broken"), null, "a row that can't be read is left alone");
  assert.equal(db.pragma("user_version", { simple: true }), 1);
  // done once: a 0 chosen later stays
  db.prepare(`UPDATE profile SET settings = json_set(settings, '$.hijriAdjust', 0) WHERE id = 'dhaka-0'`).run();
  const again = new Database(file);
  assert.equal(again.pragma("user_version", { simple: true }), 1);
  again.close();
  assert.equal(adjust("dhaka-0"), 0);
});
