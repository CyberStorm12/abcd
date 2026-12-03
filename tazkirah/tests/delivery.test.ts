import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { deliveryState, firstReminders, firstRemindersHeading } from "@/lib/delivery";
import { reminderTitle } from "@/lib/message";
import { bnClock } from "@/lib/bn";
import { ymdIn, ymdKey } from "@/lib/time";
import { COUNTED, barPosition, openingStep, stepDone, type Step } from "@/components/onboarding";

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const madrid = { lat: 40.4168, lng: -3.7038, label: "Madrid", tz: "Europe/Madrid" };
const settings = (s: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, place: dhaka, deeds: ["salah"], ...s });
/** 15:00 on Wednesday 2 December 2026 in Dhaka. */
const AFTERNOON = new Date("2026-12-02T09:00:00Z");
const clocks = (r: ReturnType<typeof firstReminders>, tz = "Asia/Dhaka") => r.items.map((o) => bnClock(o.at, tz));

test("reminders reach the user: the app goes by the phone's permission", () => {
  assert.equal(deliveryState({ push: true, emailStatus: "none" }, true), "on");
  assert.equal(deliveryState({ push: false, emailStatus: "none" }, true), "off");
  // an email means nothing in the app
  assert.equal(deliveryState({ push: false, emailStatus: "verified" }, true), "off");
  // nor does a browser permission (a WebView's Notification API): app.push follows the phone's
  assert.equal(deliveryState({ push: true, emailStatus: "none" }, true, "default"), "on");
  assert.equal(deliveryState({ push: false, emailStatus: "none" }, true, "granted"), "off");
});

test("reminders reach the user: the web tells a pending email apart", () => {
  assert.equal(deliveryState({ push: true, emailStatus: "none" }, false, "granted"), "on");
  assert.equal(deliveryState({ push: true, emailStatus: "none" }, false), "on", "no Notification API: the subscription counts");
  assert.equal(deliveryState({ push: true, emailStatus: "none" }, false, "denied"), "off", "permission taken back in the browser");
  assert.equal(deliveryState({ push: false, emailStatus: "verified" }, false, "default"), "on");
  assert.equal(deliveryState({ push: false, emailStatus: "pending" }, false, "default"), "pending-email");
  assert.equal(deliveryState({ push: true, emailStatus: "pending" }, false, "denied"), "pending-email");
  assert.equal(deliveryState({ push: false, emailStatus: "none" }, false), "off");
});

test("the setup's list starts with what is still to come today", () => {
  const r = firstReminders(settings({ deeds: ["salah", "anger"] }), {}, AFTERNOON);
  assert.equal(r.offset, 0);
  // Fajr, Dhuhr and anger's 12:30 are past; the next two are Dhuhr's follow-up, 20 minutes before its time
  // ends (the exact Asr rounded down, 15:34), and Asr itself (rounded up, 15:35)
  assert.deepEqual(clocks(r).slice(0, 2), ["বিকাল ৩:১৪", "বিকাল ৩:৩৫"]);
  assert.ok(r.items.every((o) => o.at > AFTERNOON));
  assert.ok(!r.items.some((o) => o.deedId === "anger"));
  assert.ok(r.items.every((o, i) => i === 0 || r.items[i - 1].at <= o.at), "by time");
  assert.ok(r.items.every((o) => ymdKey(ymdIn(o.at, dhaka.tz)) === "2026-12-02"), "today's only");
  assert.equal(firstRemindersHeading(r, dhaka.tz), "আজকের বাকি রিমাইন্ডার:");
});

test("a ticked prayer's follow-up isn't listed", () => {
  const all = firstReminders(settings(), {}, AFTERNOON);
  const ticked = firstReminders(settings(), { "2026-12-02": ["asr"] }, AFTERNOON);
  const asrFollowUp = (r: typeof all) => r.items.some((o) => o.kind === "followup" && o.prayer === "asr");
  assert.ok(asrFollowUp(all));
  assert.ok(!asrFollowUp(ticked));
  assert.equal(ticked.items.length, all.items.length - 1);
  // follow-ups are off: none at all
  assert.ok(firstReminders(settings({ followUp: false }), {}, AFTERNOON).items.every((o) => o.kind === "main"));
});

test("after the day's last reminder, the list is tomorrow's", () => {
  // 23:30 in Dhaka
  const r = firstReminders(settings(), {}, new Date("2026-12-02T17:30:00Z"));
  assert.equal(r.offset, 1);
  assert.equal(reminderTitle(r.items[0]), "ফজরের সময় হয়েছে");
  assert.ok(r.items.every((o) => ymdKey(ymdIn(o.at, dhaka.tz)) === "2026-12-03"));
  assert.equal(firstRemindersHeading(r, dhaka.tz), "আগামীকালের রিমাইন্ডার:");
});

test("a weekly, monthly or Ramadan-only deed: the first day it comes", () => {
  // riba is on Sundays at 10:00: from a Wednesday, 6 December
  const riba = firstReminders(settings({ deeds: ["riba"] }), {}, AFTERNOON);
  assert.equal(riba.offset, 4);
  assert.deepEqual(clocks(riba), ["সকাল ১০:০০"]);
  assert.equal(firstRemindersHeading(riba, dhaka.tz), "প্রথম রিমাইন্ডার রবিবার, ৬ ডিসেম্বর ২০২৬:");
  // zakat once a year, on 1 Ramadan unless the user picks another Hijri date
  const zakat = firstReminders(settings({ deeds: ["zakat"] }), {}, AFTERNOON);
  assert.equal(zakat.offset, 68);
  assert.equal(firstRemindersHeading(zakat, dhaka.tz), "প্রথম রিমাইন্ডার সোমবার, ৮ ফেব্রুয়ারি ২০২৭:");
  // Ramadan-only, months away, and still found
  const ramadan = firstReminders(settings({ deeds: ["ramadan"] }), {}, AFTERNOON);
  assert.ok(ramadan.offset > 60, String(ramadan.offset));
  assert.equal(ramadan.items.length, 1);
  assert.equal(reminderTitle(ramadan.items[0]), "সাহরির সময়");
});

test("a reminder of last night that falls after midnight counts as today's", () => {
  // 00:05 on 16 June 2027 in Madrid: Isha's follow-up of the 15th comes at 00:52 (20 minutes before the
  // middle of the night, rounded down)
  const now = new Date("2027-06-15T22:05:00Z");
  const r = firstReminders(settings({ place: madrid, method: "mwl" }), {}, now);
  assert.equal(r.offset, 0);
  const [o] = r.items;
  assert.equal(o.kind, "followup");
  assert.equal(o.prayer, "isha");
  assert.equal(o.day, "2027-06-15");
  assert.equal(bnClock(o.at, madrid.tz), "রাত ১২:৫২");
  assert.ok(r.items.every((x) => ymdKey(ymdIn(x.at, madrid.tz)) === "2027-06-16"));
  // ticked last night: not listed, and the day's own reminders remain
  const ticked = firstReminders(settings({ place: madrid, method: "mwl" }), { "2027-06-15": ["isha"] }, now);
  assert.equal(ticked.offset, 0);
  assert.equal(ticked.items[0].prayer, "fajr");
});

test("no place: nothing to list, and the line says so", () => {
  const r = firstReminders(settings({ place: null }), {}, AFTERNOON);
  assert.deepEqual(r, { offset: -1, items: [] });
  assert.match(firstRemindersHeading(r, "UTC"), /কোনো রিমাইন্ডার পাওয়া যায়নি/);
  // and none within a short horizon
  assert.deepEqual(firstReminders(settings({ deeds: ["zakat"] }), {}, AFTERNOON, 10), { offset: -1, items: [] });
});

/* ───────────── the setup's steps ───────────── */
const APP_STEPS: Pick<Step, "key" | "label">[] = [
  { key: "welcome" },
  { key: "deeds", label: "আমল" },
  { key: "tone", label: "রিমাইন্ডারের ধরন" },
  { key: "place", label: "এলাকা" },
  { key: "channels", label: "নোটিফিকেশন" },
  { key: "screen", label: "পুরো স্ক্রিন" },
  { key: "audio", label: "অডিও" },
  { key: "done" },
];

test("the step count leaves out the welcome and the closing summary", () => {
  // this runs as the web build: four steps, numbered 1/4 to 4/4
  assert.deepEqual(
    COUNTED.map((x) => x.key),
    ["deeds", "tone", "place", "channels"],
  );
  // the app: six, as the welcome says, and the summary fills the bar
  assert.equal(barPosition(APP_STEPS, "deeds"), 0);
  assert.equal(barPosition(APP_STEPS, "screen"), 4);
  assert.equal(barPosition(APP_STEPS, "audio"), 5);
  assert.equal(barPosition(APP_STEPS, "done"), 5);
  assert.equal(APP_STEPS.filter((x) => x.label).length, 6);
});

test("the setup opens where it was left, never past a missing choice", () => {
  const ready = settings();
  const noDeeds = settings({ deeds: [] });
  const noPlace = settings({ place: null });
  // a first run: the welcome, or the step kept for the session
  assert.equal(openingStep(APP_STEPS, null, 0, ready), 0);
  assert.equal(openingStep(APP_STEPS, "screen", 0, ready), 5);
  assert.equal(openingStep(APP_STEPS, "audio", 0, ready), 6);
  assert.equal(openingStep(APP_STEPS, "done", 0, ready), 7);
  // a step kept from another build, or nonsense: the start
  assert.equal(openingStep(APP_STEPS, "nonsense", 0, ready), 0);
  // a re-run starts after the welcome
  assert.equal(openingStep(APP_STEPS, null, 1, ready), 1);
  assert.equal(openingStep(APP_STEPS, "welcome", 1, ready), 1);
  // choices undone meanwhile: back to them
  assert.equal(openingStep(APP_STEPS, "done", 0, noDeeds), 1);
  assert.equal(openingStep(APP_STEPS, "channels", 0, noPlace), 3);
  assert.equal(openingStep(APP_STEPS, "deeds", 0, noPlace), 1);
  assert.equal(openingStep(APP_STEPS, null, 0, noDeeds), 0, "the welcome comes before the deeds");
  assert.ok(stepDone("tone", noDeeds) && !stepDone("deeds", noDeeds) && !stepDone("place", noPlace));
});
