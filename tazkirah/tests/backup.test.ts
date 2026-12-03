import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, sanitizeSettings } from "@/lib/settings";
import type { AppState } from "@/lib/store";
import { alarmPrefs } from "@/lib/wake-plan";
import { quietPrefs } from "@/lib/quiet-plan";
import { qadaOf } from "@/lib/qada";
import { listenPrefs } from "@/lib/listen-plan";
import { BACKUP_APP, BACKUP_ERRORS, BACKUP_FORMAT, BACKUP_MAX_BYTES, backupName, backupPreview, makeBackup, readBackup, restoredState } from "@/lib/backup";

// store.ts (filled, migrate) comes in with backup.ts: a map stands in for localStorage
const saved = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, String(v)),
    removeItem: (k: string) => void saved.delete(k),
  },
});

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
/** 15:30 on Thursday 3 December 2026 in Dhaka. */
const NOW = new Date("2026-12-03T09:30:00Z");

/** When the automatic qada count began, in the state backed up. */
const SINCE = Date.UTC(2026, 10, 1);

/** A state with something in every field a backup keeps, each as the store reads it. */
function full(): AppState {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    onboarded: true,
    setup: 2,
    settings: sanitizeSettings({
      ...DEFAULT_SETTINGS,
      place: dhaka,
      deeds: ["salah", "quran", "tahajjud"],
      tone: "virtue",
      bnScale: 1.3,
      arScale: 1.2,
      hijriAdjust: -1,
      times: { quran: "21:30" },
      jamaat: { dhuhr: "13:30" },
    }),
    email: "someone@example.com",
    emailStatus: "verified",
    push: true,
    tracks: { "2026-12-02": ["fajr", "dhuhr", "asr"], "2026-12-03": ["fajr"] },
    bookmarks: ["q:2:255", "q:18:10"],
    lastRead: { surah: 18, ayah: 10 },
    theme: "light",
    overlay: true,
    recite: true,
    speak: true,
    screen: "salah",
    done: { "2026-12-03": ["quran"] },
    pauses: [{ from: "2026-11-01", until: "2026-11-03" }],
    // its automatic count running since 1 November, with a day it added
    qada: qadaOf({
      on: true,
      left: { fajr: 120, asr: 3, fast: 10 },
      log: { "2026-12-02": { salah: 2 } },
      estimate: true,
      since: SINCE,
      settled: "2026-12-02",
      added: { "2026-12-01": ["asr"] },
    }),
    alarm: alarmPrefs({ fajr: { on: true, base: "fajr", offset: 10 }, sehri: { on: true } }),
    quiet: quietPrefs({ on: { dhuhr: true, jumuah: true }, minutes: { prayer: 20, jumuah: 60 }, dnd: false }),
    sayTitle: "first",
    loud: true,
    makerOpened: true,
    reciter: "husary_muallim",
    listen: listenPrefs({ repeat: 3, after: "next", meaning: true, rate: 0.8 }),
    forWhom: "parent",
    presetWas: { bnScale: 1, arScale: 1, tone: "warning", theme: "system", screen: "all", overlay: true, sayTitle: null, recite: false },
    migrated: 1,
  };
}

/** Another device: a fresh phone, its own key, notifications on, not yet set up. */
function other(): AppState {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    onboarded: false,
    setup: 0,
    settings: { ...DEFAULT_SETTINGS, deeds: ["salah", "jumuah", "ramadan"] },
    email: null,
    emailStatus: "none",
    push: true,
    tracks: {},
    bookmarks: [],
    lastRead: null,
    theme: "system",
    overlay: true,
    recite: false,
    speak: false,
    migrated: 1,
  };
}

/** The device's own fields, which a backup never holds. */
const OWN = ["id", "onboarded", "setup", "email", "emailStatus", "push", "makerOpened"] as const;

const file = (state: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ app: BACKUP_APP, format: BACKUP_FORMAT, date: NOW.toISOString(), state, ...extra });

test("a backup read back holds the same state, without the device's own", () => {
  const s = full();
  const text = makeBackup(s, NOW);
  const data = JSON.parse(text);
  assert.equal(data.app, "tazkirah");
  assert.equal(data.format, BACKUP_FORMAT);
  assert.equal(data.date, NOW.toISOString());
  for (const k of OWN) assert.ok(!(k in data.state), `${k} is the device's own`);
  // nothing that would tell the device or the person: its key, the email
  assert.ok(!text.includes(s.id) && !text.includes("someone@example.com"));

  const r = readBackup(text);
  assert.ok(r.ok);
  assert.equal(r.backup.date.getTime(), NOW.getTime());
  const expected: Record<string, unknown> = { ...s };
  for (const k of OWN) delete expected[k];
  assert.deepEqual(r.backup.state, expected);
});

test("restoring puts the backup in place of this device's, keeping the device's own", () => {
  const backup = readBackup(makeBackup(full(), NOW));
  assert.ok(backup.ok);
  const here = other();
  const s = restoredState(here, backup.backup, NOW);
  // the device's own stay: its key, notifications, email, and how far its setup went
  assert.equal(s.id, here.id);
  assert.equal(s.push, true);
  assert.equal(s.email, null);
  assert.equal(s.emailStatus, "none");
  assert.equal(s.onboarded, false);
  assert.equal(s.setup, 0);
  assert.equal(s.makerOpened, undefined, "the maker's page wasn't opened on this phone");
  // everything else is the backup's
  const was = full();
  assert.deepEqual(s.settings, was.settings);
  assert.deepEqual(s.bookmarks, was.bookmarks);
  assert.deepEqual(s.tracks, was.tracks);
  // the automatic qada count begins again at the restore: no day before it is counted from the file's ticks
  assert.deepEqual(s.qada, { ...was.qada, since: NOW.getTime() });
  assert.deepEqual(s.alarm, was.alarm);
  assert.deepEqual(s.presetWas, was.presetWas);
  assert.equal(s.forWhom, "parent");
  assert.equal(s.theme, "light");
  assert.equal(s.screen, "salah");
  assert.equal(s.reciter, "husary_muallim");
  // and the same again from that state: nothing is lost on a second round
  const again = readBackup(makeBackup(s, NOW));
  assert.ok(again.ok);
  assert.deepEqual(restoredState(here, again.backup, NOW), s);
});

test("what a backup lacks comes back as a new state has it", () => {
  const r = readBackup(file({ settings: { deeds: ["salah"], place: dhaka } }));
  assert.ok(r.ok);
  const here = { ...other(), theme: "dark" as const, bookmarks: ["q:1:1"], recite: true, screen: "all" as const, forWhom: "parent" as const };
  const s = restoredState(here, r.backup, NOW);
  assert.deepEqual(s.settings, { ...DEFAULT_SETTINGS, deeds: ["salah"], place: dhaka, hijriAdjust: -1 }, "Bangladesh's Hijri day, as for an older state");
  assert.equal(s.theme, "system");
  assert.deepEqual(s.bookmarks, []);
  assert.deepEqual(s.tracks, {});
  assert.equal(s.lastRead, null);
  assert.equal(s.overlay, true);
  assert.equal(s.recite, false);
  assert.equal(s.screen, undefined);
  assert.equal(s.forWhom, undefined);
  assert.equal(s.migrated, 2);
  assert.equal(s.id, here.id);
});

test("a value a backup can't hold is read as the store reads it, never taken as it is", () => {
  const r = readBackup(
    file({
      settings: { deeds: ["salah", "nonsense"], place: { ...dhaka, tz: "Mars/Olympus" }, bnScale: 1.2 },
      bookmarks: ["q:2:255", "q:2:255", "<script>", 7, "x".repeat(80)],
      lastRead: { surah: 200, ayah: 1 },
      tracks: { "2026-12-02": ["fajr", "lunch"], yesterday: ["fajr"] },
      done: { "2026-12-03": ["quran", "salah", "quran:fajr"] },
      pauses: [{ from: "2026-11-05", until: "2026-11-01" }, { from: "2026-11-01", until: "2026-11-02" }, "never"],
      theme: "purple",
      overlay: "no",
      recite: "yes",
      screen: "half",
      sayTitle: "loud",
      loud: "on",
      reciter: "someone",
      alarm: { fajr: { on: "true", offset: 9999 } },
      forWhom: "boss",
      presetWas: { bnScale: 9, tone: "angry" },
      migrated: -4,
      // never read from a file: the device's own
      id: "33333333-3333-4333-8333-333333333333",
      email: "x@example.com",
      emailStatus: "verified",
      push: true,
      onboarded: true,
    }),
  );
  assert.ok(r.ok);
  const st = r.backup.state;
  assert.deepEqual(st.settings?.deeds, ["salah"]);
  assert.equal(st.settings?.place, null, "a time zone that doesn't exist");
  assert.equal(st.settings?.bnScale, 1.2);
  assert.deepEqual(st.bookmarks, ["q:2:255"]);
  assert.equal(st.lastRead, null);
  assert.deepEqual(st.tracks, { "2026-12-02": ["fajr"] });
  assert.deepEqual(st.done, { "2026-12-03": ["quran"] });
  assert.deepEqual(st.pauses, [{ from: "2026-11-01", until: "2026-11-02" }]);
  assert.equal(st.theme, "system");
  assert.equal(st.overlay, true);
  assert.equal(st.recite, false);
  assert.equal("screen" in st, false);
  assert.equal("sayTitle" in st, false);
  assert.equal("loud" in st, false);
  assert.equal(st.reciter, "alafasy");
  assert.equal(st.alarm?.fajr?.on, false, "off unless really on");
  assert.deepEqual(st.alarm, alarmPrefs({ fajr: { offset: 9999 } }), "its time within the choices");
  assert.equal(st.forWhom, "self");
  assert.deepEqual(st.presetWas, { bnScale: 1.6 });
  assert.equal(st.migrated, 0);
  for (const k of OWN) assert.equal(k in st, false, k);
  const s = restoredState(other(), r.backup);
  assert.equal(s.id, other().id);
  assert.equal(s.email, null);
  assert.equal(s.onboarded, false);
});

test("a file that isn't a backup of this app, or is damaged, is refused whole", () => {
  const bad: [string, string][] = [
    ["", "broken"],
    ["   \n", "broken"],
    ["{ not json", "broken"],
    [makeBackup(full(), NOW).slice(0, 200), "broken"],
    ["[]", "foreign"],
    ["null", "foreign"],
    ['"tazkirah"', "foreign"],
    [JSON.stringify({ format: 1, date: NOW.toISOString(), state: { settings: {} } }), "foreign"],
    [JSON.stringify({ app: "other-app", format: 1, date: NOW.toISOString(), state: { settings: {} } }), "foreign"],
    [file({ settings: {} }, { format: 0 }), "broken"],
    [file({ settings: {} }, { format: "1" }), "broken"],
    [file({ settings: {} }, { format: 1.5 }), "broken"],
    [file({ settings: {} }, { format: BACKUP_FORMAT + 1 }), "newer"],
    [file({ settings: {} }, { date: "yesterday" }), "broken"],
    [file({ settings: {} }, { date: 5 }), "broken"],
    [file(null), "broken"],
    [file([]), "broken"],
    [file({ bookmarks: ["q:1:1"] }), "broken"],
    [file({ settings: "salah" }), "broken"],
    ["x".repeat(BACKUP_MAX_BYTES + 1), "large"],
  ];
  for (const [text, error] of bad) {
    const r = readBackup(text);
    assert.equal(r.ok, false, text.slice(0, 40));
    if (!r.ok) {
      assert.equal(r.error, error, text.slice(0, 40));
      assert.match(BACKUP_ERRORS[r.error], /কিছুই বদলানো হয়নি/);
    }
  }
  assert.match(BACKUP_ERRORS.unreadable, /কিছুই বদলানো হয়নি/);
});

test("a byte-order mark, as some editors save a file, is no part of it", () => {
  const r = readBackup(`﻿${makeBackup(full(), NOW)}`);
  assert.ok(r.ok);
});

test("before asking, the backup's date, place and counts are shown", () => {
  const r = readBackup(makeBackup(full(), NOW));
  assert.ok(r.ok);
  assert.deepEqual(backupPreview(r.backup), { date: NOW, place: "ঢাকা", deeds: 3, bookmarks: 2 });
  const bare = readBackup(file({ settings: {} }));
  assert.ok(bare.ok);
  assert.deepEqual(backupPreview(bare.backup), { date: NOW, place: null, deeds: 0, bookmarks: 0 });
});

test("the file is named for the day where the user lives", () => {
  assert.equal(backupName(NOW, "Asia/Dhaka"), "tazkirah-backup-2026-12-03.json");
  // 01:30 on the 4th in Dhaka is still the 3rd in UTC
  const late = new Date("2026-12-03T19:30:00Z");
  assert.equal(backupName(late, "Asia/Dhaka"), "tazkirah-backup-2026-12-04.json");
  assert.equal(backupName(late, "UTC"), "tazkirah-backup-2026-12-03.json");
  assert.match(backupName(late, "Not/AZone"), /^tazkirah-backup-\d{4}-\d{2}-\d{2}\.json$/);
});
