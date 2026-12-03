import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEEDS, DEED_BY_ID } from "@/content/deeds";
import { PLACES } from "@/content/places";
import type { Library } from "@/content/library-types";
import { DEFAULT_SETTINGS, PRAYERS } from "@/lib/settings";
import { chosenPrayers, FOLLOW_UP_MIN, rotationOrder } from "@/lib/schedule";
import { DAYS_AHEAD, TEST_SECONDS } from "@/lib/notify-plan";
import { bn } from "@/lib/bn";
import { emptyNote, listenNote, notifyStatus, reasonNote, sampleNote, whenBn, type CardState } from "@/components/app-notify-ui";
import {
  clockBn,
  deedWhen,
  findPlaces,
  followUpWhen,
  latinOf,
  locateError,
  placeDefaults,
  TONE_NOTE,
} from "@/components/settings-parts";
import { hijriAdjustLabel, sentAt, WIPE_TEXT } from "@/components/amal";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const LATIN_DIGIT = /[0-9]/;
const AMPM = /\b(AM|PM)\b/i;

/* ───────────── the notification card ───────────── */
const card = (c: Partial<CardState> = {}): CardState => ({
  display: "granted",
  refused: false,
  gated: false,
  deeds: 2,
  place: true,
  held: { count: 328, until: new Date("2027-01-31T14:30:00Z") },
  waiting: false,
  ...c,
});

test("the card asks for the permission while Android may still show its dialog, and sends to the settings after", () => {
  assert.equal(notifyStatus(card({ display: null })).state, "loading");
  assert.equal(notifyStatus(card({ display: "prompt" })).state, "ask");
  assert.equal(notifyStatus(card({ display: "prompt-with-rationale" })).state, "ask");
  // refused twice (or off in the phone's settings, or the reminder channel off): only the settings help now
  assert.equal(notifyStatus(card({ display: "denied" })).state, "blocked");
  // a request that just came back without it
  assert.equal(notifyStatus(card({ display: "prompt-with-rationale", refused: true })).state, "blocked");
  assert.match(notifyStatus(card({ display: "denied" })).text, /সেটিংসে/);
});

test("the card says only that it is on while the phone holds reminders", () => {
  const on = notifyStatus(card(), "Asia/Dhaka");
  assert.equal(on.state, "on");
  assert.equal(on.text, "চালু আছে।");
  assert.equal(notifyStatus(card({ held: { count: 1, until: new Date("2027-01-31T17:30:00Z") } }), "America/Toronto").text, "চালু আছে।");
  // still being read
  assert.equal(notifyStatus(card({ held: null })).text, "চালু আছে।");
});

test("the card never tells the user to choose what they have chosen", () => {
  // the setup arranges nothing until it is done (C8)
  assert.match(notifyStatus(card({ gated: true, held: { count: 0, until: null } })).text, /সেটআপ শেষ হলেই/);
  assert.match(notifyStatus(card({ deeds: 0, held: { count: 0, until: null } })).text, /অন্তত একটি আমল বেছে নিলে/);
  assert.match(notifyStatus(card({ place: false, held: { count: 0, until: null } })).text, /এলাকা বেছে নিলে/);
  // deeds and a place, nothing held yet: being arranged, not "choose them"
  const arranging = notifyStatus(card({ held: { count: 0, until: null }, waiting: true })).text;
  assert.match(arranging, /সাজানো হচ্ছে/);
  assert.doesNotMatch(arranging, /বেছে নিলে/);
  // arranged, and still nothing in the window (only Ramadan chosen, months away)
  const none = notifyStatus(card({ held: { count: 0, until: null } })).text;
  assert.match(none, new RegExp(`সামনের ${bn(DAYS_AHEAD)} দিনে`));
});

test("a test that didn't go says why, and never asks for a permission itself", () => {
  const no = (reason: "permission" | "no-deeds" | "error") => ({ sent: false, overlay: false, recite: false, reason });
  assert.match(reasonNote("no-deeds"), /আমল বেছে নিন/);
  assert.match(reasonNote("permission"), /নোটিফিকেশন চালু করুন/);
  assert.match(reasonNote("permission", true), /উপরে নোটিফিকেশন চালু করুন/);
  assert.match(reasonNote("error"), /আবার চেষ্টা/);
  assert.equal(sampleNote(no("permission"), { overlay: true, fullScreen: true }), reasonNote("permission"));
  assert.equal(listenNote(no("no-deeds"), true), reasonNote("no-deeds", true));
});

test("the sample's note follows how the phone will show it", () => {
  const sent = (overlay: boolean, recite = false) => ({ sent: true, overlay, recite });
  const secs = `${bn(TEST_SECONDS)} সেকেন্ড পরে`;
  assert.match(sampleNote(sent(true), { overlay: true, fullScreen: true }), /অন্য অ্যাপে যান/);
  assert.match(sampleNote(sent(true), { overlay: false, fullScreen: true }), /এখনই ফোন লক করুন/);
  // Android 14+ with full-screen notifications off and no "display over other apps": a notification only
  assert.match(sampleNote(sent(true), { overlay: false, fullScreen: false }), /নোটিফিকেশন আসবে/);
  // full screen off in the settings
  assert.match(sampleNote(sent(false), { overlay: true, fullScreen: true }), /নমুনা রিমাইন্ডার আসবে/);
  for (const n of [sampleNote(sent(true), { overlay: true, fullScreen: true }), listenNote(sent(true, true))]) {
    assert.ok(n.startsWith(secs), n);
    assert.doesNotMatch(n, LATIN_DIGIT);
  }
  assert.match(listenNote(sent(true, true)), /সাথে অডিও/);
});

test("upcoming and sent reminders show a Bengali day and time, never AM/PM", () => {
  const at = new Date("2026-12-02T14:30:00Z"); // 20:30 in Dhaka
  assert.equal(whenBn(at, "Asia/Dhaka"), "বুধ ২ ডিসে, রাত ৮:৩০");
  assert.equal(sentAt(at, "Asia/Dhaka"), "২ ডিসে, রাত ৮:৩০");
  for (const s of [whenBn(at, "Asia/Dhaka"), sentAt(at, "Asia/Dhaka"), whenBn(at, "Europe/London"), sentAt(at, "America/New_York")]) {
    assert.doesNotMatch(s, AMPM);
    assert.doesNotMatch(s, LATIN_DIGIT);
  }
  assert.equal(whenBn(at, "Europe/London"), "বুধ ২ ডিসে, দুপুর ২:৩০");
});

test("an empty list of upcoming reminders says why", () => {
  const app = (push: boolean, deeds: string[]) => ({ push, settings: { deeds, place: DEFAULT_SETTINGS.place ?? { lat: 0, lng: 0, label: "x", tz: "UTC" } } });
  assert.match(emptyNote(app(false, ["salah"])), /নোটিফিকেশন বন্ধ/);
  assert.match(emptyNote(app(true, [])), /আমল ও এলাকা বেছে নিলে/);
  assert.match(emptyNote(app(true, ["ramadan"])), new RegExp(`সামনের ${bn(DAYS_AHEAD)} দিনে`));
});

/* ───────────── deeds ───────────── */
test("clock times read as Bengali says them", () => {
  assert.equal(clockBn("00:30"), "রাত ১২:৩০");
  assert.equal(clockBn("05:15"), "ভোর ৫:১৫");
  assert.equal(clockBn("07:15"), "সকাল ৭:১৫");
  assert.equal(clockBn("12:30"), "দুপুর ১২:৩০");
  assert.equal(clockBn("16:30"), "বিকাল ৪:৩০");
  assert.equal(clockBn("18:00"), "সন্ধ্যা ৬:০০");
  assert.equal(clockBn("22:00"), "রাত ১০:০০");
});

test("a clock-time deed's line follows the time the user set", () => {
  const anger = DEED_BY_ID.anger;
  assert.equal(deedWhen(anger, {}), "প্রতিদিন দুপুর ১২:৩০");
  assert.equal(deedWhen(anger, { anger: "22:00" }), "প্রতিদিন রাত ১০:০০");
  assert.equal(deedWhen(DEED_BY_ID.sadaqah, { sadaqah: "21:00" }), "প্রতি শুক্রবার রাত ৯:০০");
  assert.equal(deedWhen(DEED_BY_ID.riba, {}), "প্রতি রবিবার সকাল ১০:০০");
  assert.equal(deedWhen(DEED_BY_ID.zakat, { zakat: "20:00" }), "প্রতি বছর ১ রমজান, রাত ৮:০০");
  assert.equal(deedWhen(DEED_BY_ID["fasting-sunnah"], {}), "সোম ও বৃহস্পতিবার: রোজার আগে, রাত ৯:০০");
  // another deed's time is not this one's
  assert.equal(deedWhen(anger, { quran: "05:00" }), "প্রতিদিন দুপুর ১২:৩০");
  for (const d of DEEDS) {
    const line = deedWhen(d, { [d.id]: "03:15" });
    assert.doesNotMatch(line, LATIN_DIGIT, d.id);
    // a deed at the prayers or at night keeps its own line; a clock-time one says the time it has
    if (d.schedule.type === "time" || d.schedule.type === "monthly" || d.schedule.type === "hijri") assert.match(line, /রাত ৩:১৫$/, d.id);
    else assert.equal(line, d.blurb, d.id);
  }
});

test("the follow-up line says when it comes, and that Isha's is before half the night", () => {
  const min = bn(FOLLOW_UP_MIN);
  assert.equal(followUpWhen(PRAYERS), `ওয়াক্ত শেষ হওয়ার ${min} মিনিট আগে (এশায় রাতের অর্ধেক হওয়ার আগে)`);
  assert.equal(followUpWhen(["fajr", "asr"]), `ওয়াক্ত শেষ হওয়ার ${min} মিনিট আগে`);
  assert.equal(followUpWhen(["isha"]), `রাতের অর্ধেক হওয়ার ${min} মিনিট আগে`);
  assert.equal(followUpWhen(chosenPrayers({ ...DEFAULT_SETTINGS, prayers: { salah: ["isha"] } }, "salah")), `রাতের অর্ধেক হওয়ার ${min} মিনিট আগে`);
});

/* ───────────── tone ───────────── */
test("the tone notes say what the reminders really bring", () => {
  assert.equal(TONE_NOTE.both, null);
  // one line each: warnings are joined by virtues, virtues by guidance and never by warnings
  assert.match(TONE_NOTE.warning!, /ফজিলত/);
  assert.match(TONE_NOTE.virtue!, /নির্দেশনা/);
  assert.match(TONE_NOTE.virtue!, /সতর্কবাণী নয়/);
  for (const note of [TONE_NOTE.warning!, TONE_NOTE.virtue!]) assert.equal(note.split("।").filter((x) => x.trim()).length, 1, note);
  for (const d of DEEDS) {
    const all = lib.deeds[d.id] ?? [];
    const prayers = d.schedule.type === "prayer" ? chosenPrayers({ ...DEFAULT_SETTINGS, deeds: [d.id] }, d.id) : null;
    const warning = rotationOrder(d.id, all, "warning", prayers);
    const virtue = rotationOrder(d.id, all, "virtue", prayers);
    // warnings are joined by virtues only, and virtues by guidance only: never the other way
    assert.ok(warning.every((p) => p.tone !== "guidance"), `${d.id}: guidance among the warnings`);
    assert.ok(virtue.every((p) => p.tone !== "warning"), `${d.id}: warnings among the virtues`);
  }
  // the examples the notes name
  assert.ok(rotationOrder("tahajjud", lib.deeds.tahajjud, "warning", null).some((p) => p.tone === "virtue"));
  assert.ok(rotationOrder("neighbours", lib.deeds.neighbours, "virtue", null).some((p) => p.tone === "guidance"));
});

/* ───────────── place ───────────── */
test("places are found by their Bengali name or a Latin spelling", () => {
  const labels = (q: string) => findPlaces(q).map((p) => p.label);
  assert.deepEqual(labels("Dhaka"), ["ঢাকা"]);
  assert.deepEqual(labels("dhaka"), ["ঢাকা"]);
  assert.deepEqual(labels("  DACCA "), ["ঢাকা"]);
  assert.deepEqual(labels("bogra"), labels("Bogura"));
  assert.deepEqual(labels("london"), ["লন্ডন"]);
  assert.deepEqual(labels("coxs bazar"), ["কক্সবাজার"]);
  assert.deepEqual(labels("কুয়েত সি"), ["কুয়েত সিটি"]);
  assert.deepEqual(labels(""), []);
  assert.deepEqual(labels("zzz"), []);
  // ড়, ঢ় and য় typed as one letter match the labels, which write them with a nukta
  assert.deepEqual(labels("বগুড়া"), ["বগুড়া"]);
  assert.deepEqual(labels("ময়মনসিংহ"), ["ময়মনসিংহ"]);
  // every place has a Latin spelling
  assert.deepEqual(
    PLACES.filter((p) => !latinOf(p.label).length).map((p) => p.label),
    [],
  );
  assert.ok(findPlaces("a").length <= 24);
});

test("a district in the same country keeps the user's method and moon-sighting; a new country brings its own", () => {
  const dhaka = { lat: 23.81, lng: 90.41, label: "ঢাকা", tz: "Asia/Dhaka" };
  const london = { lat: 51.51, lng: -0.13, label: "লন্ডন", tz: "Europe/London" };
  // the first place: Bangladesh's method, its months a day after Umm al-Qura
  assert.deepEqual(placeDefaults({ place: null, method: "karachi", hijriAdjust: 0 }, "Asia/Dhaka", { group: "bd" }), { method: "karachi", hijriAdjust: -1 });
  // another district: what the user picked stays
  assert.deepEqual(placeDefaults({ place: dhaka, method: "mwl", hijriAdjust: 0 }, "Asia/Dhaka", { group: "bd" }), { method: "mwl", hijriAdjust: 0 });
  assert.deepEqual(placeDefaults({ place: dhaka, method: "karachi", hijriAdjust: -2 }, "Asia/Dhaka"), { method: "karachi", hijriAdjust: -2 });
  // abroad and back
  assert.deepEqual(placeDefaults({ place: dhaka, method: "karachi", hijriAdjust: -1 }, "Europe/London", { group: "intl", method: "moonsighting" }), { method: "moonsighting", hijriAdjust: 0 });
  assert.deepEqual(placeDefaults({ place: london, method: "moonsighting", hijriAdjust: 0 }, "Asia/Dhaka", { group: "bd" }), { method: "karachi", hijriAdjust: -1 });
  // a place found by location that isn't on the list keeps the method
  assert.deepEqual(placeDefaults({ place: dhaka, method: "isna", hijriAdjust: -1 }, "America/Chicago"), { method: "isna", hijriAdjust: 0 });
  assert.match(hijriAdjustLabel(-1), /বাংলাদেশে সাধারণত/);
  assert.match(hijriAdjustLabel(0), /উম্মুল কুরা/);
  assert.equal(hijriAdjustLabel(2), "+২ দিন");
});

test("a location error says whether it was the permission", () => {
  assert.match(locateError(1), /অনুমতি পাওয়া যায়নি/);
  for (const code of [2, 3]) {
    assert.doesNotMatch(locateError(code), /অনুমতি/);
    assert.match(locateError(code), /GPS/);
  }
});

/* ───────────── deleting everything ───────────── */
test("the app's delete question mentions no server; the website's does", () => {
  assert.doesNotMatch(WIPE_TEXT.app, /সার্ভার/);
  assert.match(WIPE_TEXT.app, /রিমাইন্ডার/);
  // the wipe removes the whole app state, the khatm plan with it (store.ts AppState.khatm)
  assert.match(WIPE_TEXT.app, /খতমের পরিকল্পনা/);
  assert.match(WIPE_TEXT.web, /সার্ভার/);
});
