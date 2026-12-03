import { test } from "node:test";
import assert from "node:assert/strict";
import type { Health } from "@/lib/phone-health";
import {
  CHECKING,
  allFine,
  phoneChecks,
  placeCheck,
  remindersCheck,
  statusText,
  webChecks,
  type Check,
  type PhoneFacts,
  type PhoneWants,
  type WebFacts,
} from "@/lib/status";

const health = (h: Partial<Health> = {}): Health => ({
  battery: true,
  exact: true,
  fullScreen: true,
  notifications: true,
  maker: "other",
  manufacturer: "Google",
  goPhone: false,
  recent: 0,
  late: 0,
  alarm: true,
  ...h,
});

const fine: PhoneFacts = {
  display: "granted",
  exact: true,
  screen: { fullScreen: true, overlay: true },
  health: health(),
  volumes: { music: 10, musicMax: 15, alarm: 6, alarmMax: 7, fixed: false },
  voice: { bengali: true, google: true },
};
const wantNothing: PhoneWants = { fullScreen: false, audio: false, alarms: false, voice: false, makerOpened: false };
const wantAll: PhoneWants = { fullScreen: true, audio: true, alarms: true, voice: true, makerOpened: false };

const ids = (c: Check[]) => c.map((x) => x.id);
const row = (c: Check[], id: Check["id"]) => {
  const r = c.find((x) => x.id === id);
  assert.ok(r, `a row for ${id}`);
  return r;
};

/** 15:30 on Thursday 3 December 2026 in Dhaka. */
const NOW = new Date("2026-12-03T09:30:00Z");

test("the app: each check of the phone, only those its choices need", () => {
  assert.deepEqual(ids(phoneChecks(fine, wantNothing)), ["notifications", "exact", "background"]);
  assert.deepEqual(ids(phoneChecks(fine, wantAll)), ["notifications", "exact", "fullScreen", "overlay", "background", "media", "alarm", "voice"]);
  const all = phoneChecks(fine, wantAll);
  assert.ok(allFine(all));
  assert.ok(all.every((c) => c.ok === true && !c.fix?.length), "nothing to set right");
});

test("the app: rows still being read say so; what the phone can't tell is left out", () => {
  const reading = phoneChecks({ display: undefined, exact: undefined, screen: undefined, health: undefined, volumes: undefined, voice: undefined }, wantAll);
  assert.deepEqual(ids(reading), ["notifications", "exact", "fullScreen", "overlay", "background", "media", "alarm", "voice"]);
  assert.ok(reading.every((c) => c.ok === null && c.line === CHECKING));
  assert.ok(allFine(reading), "nothing found wrong yet");
  const older = phoneChecks({ display: "granted", exact: null, screen: null, health: null, volumes: null, voice: null }, wantAll);
  assert.deepEqual(ids(older), ["notifications"]);
});

test("the app: notifications off, with the way to turn them on", () => {
  const ask = row(phoneChecks({ ...fine, display: "prompt" }, wantNothing), "notifications");
  assert.equal(ask.ok, false);
  assert.deepEqual(ask.fix, ["notifyAsk"]);
  assert.match(ask.line, /কোনো রিমাইন্ডার আসবে না/);
  const off = row(phoneChecks({ ...fine, display: "denied" }, wantNothing), "notifications");
  assert.deepEqual(off.fix, ["notifySettings"]);
  const late = row(phoneChecks({ ...fine, exact: false }, wantNothing), "exact");
  assert.equal(late.ok, false);
  assert.deepEqual(late.fix, ["exact"]);
});

test("the app: the full screen's two permissions, and a phone that can't show over other apps", () => {
  const c = phoneChecks({ ...fine, screen: { fullScreen: false, overlay: false } }, { ...wantNothing, fullScreen: true });
  assert.deepEqual(row(c, "fullScreen").fix, ["fullScreen"]);
  assert.deepEqual(row(c, "overlay").fix, ["overlay"]);
  const go = row(phoneChecks({ ...fine, screen: { fullScreen: true, overlay: false }, health: health({ goPhone: true }) }, { ...wantNothing, fullScreen: true }), "overlay");
  assert.equal(go.ok, null, "nothing to set right there");
  assert.equal(go.fix, undefined);
});

test("the app: what may stop the app in the background, battery and the maker's own page in one row", () => {
  const stop = row(phoneChecks({ ...fine, health: health({ battery: false, maker: "xiaomi" }) }, wantNothing), "background");
  assert.equal(stop.ok, false);
  assert.deepEqual(stop.fix, ["keepRunning"]);
  assert.match(stop.line, /ব্যাটারি/);
  // the maker's page opened from the app: the app can't read it, and trusts it
  assert.equal(row(phoneChecks({ ...fine, health: health({ battery: false, maker: "xiaomi" }) }, { ...wantNothing, makerOpened: true }), "background").ok, true);
  // battery optimisation alone doesn't hold exact alarms back on other phones (phone-health.ts mayStop)
  assert.equal(row(phoneChecks({ ...fine, health: health({ battery: false }) }, wantNothing), "background").ok, true);
  const late = row(phoneChecks({ ...fine, health: health({ recent: 10, late: 4 }) }, wantNothing), "background");
  assert.equal(late.ok, false);
  assert.match(late.line, /১০টি রিমাইন্ডারের ৪টি/);
  assert.match(row(phoneChecks({ ...fine, health: health({ recent: 9 }) }, wantNothing), "background").line, /৯টি রিমাইন্ডার সময়মতো এসেছে/);
});

test("the app: volumes, the alarm's notification and the Bengali voice", () => {
  const quiet = phoneChecks({ ...fine, volumes: { music: 0, musicMax: 15, alarm: 1, alarmMax: 7, fixed: false } }, wantAll);
  assert.match(row(quiet, "media").line, /বন্ধ/);
  assert.deepEqual(row(quiet, "media").fix, ["media"]);
  assert.match(row(quiet, "alarm").line, /খুব কম/);
  assert.deepEqual(row(quiet, "alarm").fix, ["alarmVolume"]);
  // a phone whose volume can't be changed by an app: nothing to set right
  assert.equal(row(phoneChecks({ ...fine, volumes: { music: 0, musicMax: 15, alarm: 0, alarmMax: 7, fixed: true } }, wantAll), "media").ok, true);
  const silent = row(phoneChecks({ ...fine, health: health({ alarm: false }) }, wantAll), "alarm");
  assert.deepEqual(silent.fix, ["alarmSettings"]);
  const noVoice = row(phoneChecks({ ...fine, voice: { bengali: false, google: true } }, wantAll), "voice");
  assert.equal(noVoice.ok, false);
  assert.match(noVoice.line, /ডাউনলোড/);
  assert.match(row(phoneChecks({ ...fine, voice: { bengali: false, google: false } }, wantAll), "voice").line, /Speech Services/);
});

const web = (f: Partial<WebFacts> = {}): WebFacts => ({ push: true, permission: "granted", emailStatus: "none", onboarded: true, server: { exists: true, devices: 1 }, ...f });

test("the website: the browser's notifications, the email and the server's copy", () => {
  assert.deepEqual(ids(webChecks(web())), ["push", "email", "server"]);
  assert.ok(allFine(webChecks(web())), "notifications alone are enough");
  // email alone is enough too: then the notifications aren't to be set right
  const mail = webChecks(web({ push: false, emailStatus: "verified" }));
  assert.equal(row(mail, "push").ok, null);
  assert.ok(allFine(mail));
  // neither: both to be set right
  const none = webChecks(web({ push: false }));
  assert.equal(row(none, "push").ok, false);
  assert.equal(row(none, "email").ok, false);
  assert.deepEqual(row(none, "push").fix, ["push"]);
  assert.deepEqual(row(none, "email").fix, ["email"]);
  assert.equal(row(webChecks(web({ permission: "denied" })), "push").ok, false);
  assert.deepEqual(row(webChecks(web({ emailStatus: "pending", push: false })), "email").fix, ["email"]);
});

test("the website: the server's copy, once the setup is done", () => {
  assert.deepEqual(ids(webChecks(web({ onboarded: false }))), ["push", "email"]);
  assert.equal(row(webChecks(web({ server: undefined })), "server").line, CHECKING);
  assert.deepEqual(row(webChecks(web({ server: null })), "server").fix, ["server"]);
  assert.equal(row(webChecks(web({ server: { exists: false, devices: 0 } })), "server").ok, false);
  const lost = row(webChecks(web({ server: { exists: true, devices: 0 } })), "server");
  assert.equal(lost.ok, false);
  assert.deepEqual(lost.fix, ["push"]);
});

test("the reminders: how many are set and the next, or why there are none", () => {
  const set = { deeds: 2, place: true };
  const held = remindersCheck({ held: { count: 42, next: NOW }, days: 14, notifications: true }, set, "Asia/Dhaka");
  assert.equal(held.ok, true);
  assert.match(held.line, /১৪ দিনে ৪২টি/);
  assert.match(held.line, /পরেরটি \S+ ৩ ডিসে, বিকাল ৩:৩০।$/, "its weekday as the phone writes it");
  assert.equal(remindersCheck({ held: undefined, days: 14, notifications: true }, set).line, CHECKING);
  assert.equal(remindersCheck({ held: { count: 42, next: NOW }, days: 14, notifications: undefined }, set).line, CHECKING, "the permission not read yet");
  assert.match(remindersCheck({ held: { count: 0, next: null }, days: 14, notifications: false }, set).line, /নোটিফিকেশন বন্ধ/);
  assert.equal(remindersCheck({ held: { count: 0, next: null }, days: 14, notifications: true }, set).ok, false);
  // the phone can't tell: what it holds is told
  assert.equal(remindersCheck({ held: { count: 42, next: NOW }, days: 14, notifications: null }, set).ok, true);
  // worked out (the setup, the website), with something to carry them
  const on = { delivery: "on" as const, app: false };
  const today = remindersCheck({ first: { offset: 0, items: [{ at: NOW }, { at: NOW }] }, ...on }, set, "Asia/Dhaka");
  assert.equal(today.ok, true);
  assert.match(today.line, /আজ আরও ২টি আসবে/);
  assert.match(remindersCheck({ first: { offset: 1, items: [{ at: NOW }] }, ...on }, set, "Asia/Dhaka").line, /আগামীকাল ১টি/);
  assert.match(remindersCheck({ first: { offset: 40, items: [{ at: NOW }] }, ...on }, set, "Asia/Dhaka").line, /প্রথমটি আসবে/);
  assert.equal(remindersCheck({ first: { offset: -1, items: [] }, ...on }, set).ok, false);
  // a choice missing: it says which, and leads to it
  assert.deepEqual(remindersCheck({ first: { offset: -1, items: [] }, ...on }, { deeds: 0, place: false }).fix, ["place", "deeds"]);
  assert.match(remindersCheck({ first: { offset: -1, items: [] }, ...on }, { deeds: 1, place: false }).line, /^এলাকা বেছে নিলে/);
});

test("the reminders: never a tick when nothing carries them", () => {
  const set = { deeds: 2, place: true };
  const first = { offset: 0, items: [{ at: NOW }, { at: NOW }] };
  // the app's setup with the notifications refused: the row above says none will come, and so does this one
  const app = remindersCheck({ first, delivery: "off", app: true }, set, "Asia/Dhaka");
  assert.equal(app.ok, false);
  assert.equal(app.line, "সময় সাজানো আছে, কিন্তু নোটিফিকেশন বন্ধ থাকায় কোনো রিমাইন্ডার আসবে না।");
  assert.ok(!/আসবে,|পরেরটি/.test(app.line), "no count or time promised");
  // the website with neither the browser's notifications nor the email
  const web = remindersCheck({ first, delivery: "off", app: false }, set, "Asia/Dhaka");
  assert.equal(web.ok, false);
  assert.match(web.line, /নোটিফিকেশন বা ইমেইল চালু না থাকায় কোনো রিমাইন্ডার আসবে না।$/);
  // only an email still waiting for its link
  const pending = remindersCheck({ first, delivery: "pending-email", app: false }, set, "Asia/Dhaka");
  assert.equal(pending.ok, false);
  assert.match(pending.line, /লিংকে ক্লিক না করা পর্যন্ত কোনো রিমাইন্ডার আসবে না।$/);
  // not read yet: being looked at, never a tick
  assert.equal(remindersCheck({ first, delivery: undefined, app: true }, set, "Asia/Dhaka").line, CHECKING);
  // the app after the setup: reminders still held while the notifications are off show none
  const held = remindersCheck({ held: { count: 42, next: NOW }, days: 14, notifications: false }, set, "Asia/Dhaka");
  assert.equal(held.ok, false);
  assert.equal(held.line, "নোটিফিকেশন বন্ধ থাকায় কোনো রিমাইন্ডার আসবে না।");
  // and পরিবারকে পাঠান carries the same: no "✓ রিমাইন্ডার" beside "✗ নোটিফিকেশন"
  const checks = [...phoneChecks({ ...fine, display: "denied" }, wantAll), app, placeCheck({ label: "ঢাকা" }, "হিসাব পদ্ধতি: Karachi")];
  const text = statusText(checks, NOW, "Asia/Dhaka");
  assert.ok(text.includes("✗ রিমাইন্ডার: সময় সাজানো আছে, কিন্তু নোটিফিকেশন বন্ধ থাকায় কোনো রিমাইন্ডার আসবে না।"));
  assert.ok(!text.includes("✓ রিমাইন্ডার"));
  assert.ok(!allFine(checks));
});

test("the place: its name and where its times come from, never its coordinates", () => {
  const p = placeCheck({ label: "ঢাকা" }, "হিসাব পদ্ধতি: Karachi");
  assert.equal(p.ok, true);
  assert.equal(p.line, "ঢাকা · হিসাব পদ্ধতি: Karachi");
  const none = placeCheck(null, "");
  assert.equal(none.ok, false);
  assert.deepEqual(none.fix, ["place"]);
});

test("পরিবারকে পাঠান: the page as plain text, rows still being read left out", () => {
  const checks = [
    ...phoneChecks({ ...fine, display: "denied", voice: undefined }, wantAll),
    remindersCheck({ held: { count: 3, next: NOW }, days: 14, notifications: false }, { deeds: 1, place: true }, "Asia/Dhaka"),
    placeCheck({ label: "ঢাকা" }, "হিসাব পদ্ধতি: Karachi"),
  ];
  const text = statusText(checks, NOW, "Asia/Dhaka");
  const lines = text.split("\n");
  assert.match(lines[0], /^তাযকিরাহ: সব ঠিক আছে কি না \(\S+ ৩ ডিসে, বিকাল ৩:৩০\)$/);
  assert.equal(lines[1], "");
  assert.ok(lines.includes("✗ নোটিফিকেশন: বন্ধ আছে, তাই কোনো রিমাইন্ডার আসবে না।"));
  assert.ok(lines.includes("✓ এলাকা ও নামাজের সময়: ঢাকা · হিসাব পদ্ধতি: Karachi"));
  assert.ok(!text.includes(CHECKING), "the voice, still being read, is left out");
  assert.equal(lines.length, 2 + checks.length - 1);
  // no coordinates, no address
  assert.ok(!/\d+\.\d{2,}/.test(text) && !text.includes("@"));
  assert.ok(!allFine(checks));
});
