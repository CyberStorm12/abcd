import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { PrayerName } from "@/content/deeds";
import type { Library, LibraryPassage } from "@/content/library-types";
import { DEFAULT_SETTINGS, PRAYERS, type Settings } from "@/lib/settings";
import { occurrencesOn } from "@/lib/schedule";
import { reminderUrl } from "@/lib/message";
import { ymdIn, ymdKey } from "@/lib/time";
import { buildPlan, notificationId } from "@/lib/notify-plan";
import { dayParam, markDay, markDayWords, markState } from "@/components/client-bits";
import { excerptQuote, passageFor, pickAnother } from "@/components/reminder-view";
import { dailyQuote, deliveryState, followUpLine, prayerDayOf, todaysReminders } from "@/components/today";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const toronto = { lat: 43.6532, lng: -79.3832, label: "Toronto", tz: "America/Toronto" };
const seattle = { lat: 47.6062, lng: -122.3321, label: "Seattle", tz: "America/Los_Angeles" };
const settings = (s: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, place: dhaka, deeds: ["salah"], ...s });
const anyHadith = Object.values(lib.deeds).flat().find((p) => p.kind === "hadith")!;

/** 00:10 on 2 December 2026 in Dhaka: before Fajr, so last night's Isha is still the current one. */
const AFTER_MIDNIGHT = new Date("2026-12-01T18:10:00Z");
/** 10:00 on 2 December 2026 in Dhaka. */
const MORNING = new Date("2026-12-02T04:00:00Z");
/** 03:00 on 2 December 2026 in Dhaka: before Fajr, and long before Asr. */
const NIGHT = new Date("2026-12-01T21:00:00Z");

test("a reminder link's day must be a real date", () => {
  assert.equal(dayParam("2026-12-01"), "2026-12-01");
  assert.equal(dayParam("2028-02-29"), "2028-02-29");
  for (const bad of ["2027-02-29", "2026-13-01", "2026-12-32", "0000-01-01", "2026-1-01", "2026-12-01x", "", null, undefined]) {
    assert.equal(dayParam(bad), null, String(bad));
  }
});

test("'prayed' marks the reminder's own day (contract C1)", () => {
  const s = settings();
  // the link's day, after midnight: Isha and its follow-up belong to the day before
  assert.equal(markDay("isha", "2026-12-01", s, AFTER_MIDNIGHT), "2026-12-01");
  assert.equal(markDay("maghrib", "2026-12-01", s, MORNING), "2026-12-01");
  // a day still to come marks nothing
  assert.equal(markDay("isha", "2026-12-03", s, MORNING), null);
  assert.equal(markDay("fajr", "2026-12-02", s, AFTER_MIDNIGHT), "2026-12-02", "today is not in the future");
  // a link without a day (1.0.9): Isha before today's Fajr is last night's; anything else is today's
  assert.equal(markDay("isha", undefined, s, AFTER_MIDNIGHT), "2026-12-01");
  assert.equal(markDay("isha", null, s, MORNING), "2026-12-02");
  assert.equal(markDay("maghrib", undefined, s, AFTER_MIDNIGHT), "2026-12-02");
  // a day that is no date counts as none
  assert.equal(markDay("isha", "2026-02-30", s, AFTER_MIDNIGHT), "2026-12-01");
  // no place: no prayer times, so today in the phone's own zone
  const noPlace = settings({ place: null });
  assert.equal(markDay("isha", undefined, noPlace, MORNING), ymdKey(ymdIn(MORNING, Intl.DateTimeFormat().resolvedOptions().timeZone)));
});

test("the button names a day other than the prayer's current one", () => {
  const s = settings();
  assert.equal(markDayWords("isha", "2026-12-01", s, AFTER_MIDNIGHT), "", "last night's Isha is still the current Isha");
  assert.equal(markDayWords("isha", "2026-12-01", s, MORNING), "গতকালের ");
  assert.equal(markDayWords("maghrib", "2026-12-01", s, AFTER_MIDNIGHT), "গতকালের ");
  assert.equal(markDayWords("asr", "2026-12-02", s, MORNING), "");
  assert.equal(markDayWords("asr", "2026-11-28", s, MORNING), "২৮ নভেম্বর তারিখের ");
  // before Fajr, the Isha before last night's is not "yesterday's"
  assert.equal(markDayWords("isha", "2026-11-30", s, AFTER_MIDNIGHT), "৩০ নভেম্বর তারিখের ");
});

test("'prayed' waits for the prayer's time; a tick already made can be taken back (#79)", () => {
  const app = { settings: settings(), tracks: {} as Record<string, PrayerName[]> };
  // a sample or an early Asr page at 03:00 used to mark today's Asr before it began
  const early = markState("asr", undefined, app, NIGHT);
  assert.equal(early.day, "2026-12-02");
  assert.equal(early.early, true);
  assert.ok(early.start && early.start > NIGHT);
  assert.equal(markState("asr", "2026-12-02", app, new Date(early.start!.getTime() + 1000)).early, false, "open once Asr begins");
  // yesterday's Isha after midnight: its time has long come
  assert.deepEqual(
    { ...markState("isha", "2026-12-01", app, AFTER_MIDNIGHT), start: undefined },
    { day: "2026-12-01", start: undefined, done: false, early: false },
  );
  // tomorrow's reminder (from the upcoming list): nothing to mark yet
  assert.equal(markState("fajr", "2026-12-03", app, MORNING).early, true);
  assert.equal(markState("fajr", "2026-12-03", app, MORNING).day, null);
  // ticked early by 1.0.9: shown as done and can be unticked
  const ticked = markState("asr", undefined, { ...app, tracks: { "2026-12-02": ["asr"] } }, NIGHT);
  assert.equal(ticked.done, true);
  assert.equal(ticked.early, false);
});

test("the prayer card shows last night's prayers until Fajr", () => {
  const s = settings();
  assert.equal(ymdKey(prayerDayOf(s, AFTER_MIDNIGHT)), "2026-12-01");
  assert.equal(ymdKey(prayerDayOf(s, NIGHT)), "2026-12-01");
  assert.equal(ymdKey(prayerDayOf(s, MORNING)), "2026-12-02");
});

test("today's list is the day by the clock, with each reminder's own day in its link (#22, #82)", () => {
  const s = settings({ place: toronto, method: "isna", deeds: ["salah", "tahajjud", "quran", "anger"] });
  const day = { y: 2027, m: 3, d: 15 };
  const list = todaysReminders(s, {}, day, lib.deeds);
  assert.ok(list.length > 0);
  assert.ok(list.every(({ o }) => ymdKey(ymdIn(o.at, toronto.tz)) === "2027-03-15"), "every reminder falls on the 15th");
  assert.ok(list.every(({ o }, i) => i === 0 || list[i - 1].o.at <= o.at), "by time");
  const slots = list.map(({ o }) => o.slot);
  // the 14th's Isha follow-up comes at 00:27 on the 15th; the 15th's own comes on the 16th
  assert.ok(slots.includes("2027-03-14|salah|isha|followup"));
  assert.ok(!slots.includes("2027-03-15|salah|isha|followup"));
  assert.ok(slots.includes("2027-03-15|salah|fajr|main"));

  // each row opens exactly what the phone schedules for it, with the day "prayed" should mark
  const now = new Date("2027-03-15T04:05:00Z"); // 00:05 in Toronto
  const plan = buildPlan({ settings: s, tracks: {}, overlay: true, recite: false, speak: false }, lib, now);
  const byId = new Map(plan.reminders.map((r) => [r.id, r]));
  let checked = 0;
  for (const { o, passage: p } of list) {
    assert.ok(p, `${o.slot} has a passage`);
    if (o.at <= now) continue;
    assert.equal(byId.get(notificationId(o.slot))?.url, reminderUrl(o, p.ref), o.slot);
    checked++;
  }
  assert.ok(checked >= 10);
  const isha = list.find(({ o }) => o.slot === "2027-03-14|salah|isha|followup")!;
  assert.match(reminderUrl(isha.o, isha.passage!.ref), /&day=2027-03-14$/);

  // without the library (the web home) the rows are there, just not linked
  assert.deepEqual(
    todaysReminders(s, {}, day, null).map(({ o, passage: p }) => [o.slot, p]),
    list.map(({ o }) => [o.slot, null]),
  );
});

test("a ticked prayer's follow-up is not listed, as it is not sent (#57)", () => {
  const s = settings({ place: toronto, method: "isna" });
  const day = { y: 2027, m: 3, d: 15 };
  const slots = (tracks: Record<string, PrayerName[]>) => todaysReminders(s, tracks, day, null).map(({ o }) => o.slot);
  const all = slots({});
  assert.ok(all.includes("2027-03-15|salah|asr|followup"));
  assert.ok(!slots({ "2027-03-15": ["asr"] }).includes("2027-03-15|salah|asr|followup"));
  assert.ok(slots({ "2027-03-15": ["asr"] }).includes("2027-03-15|salah|asr|main"));
  // the follow-up after midnight goes by its own day's tick
  assert.ok(!slots({ "2027-03-14": ["isha"] }).includes("2027-03-14|salah|isha|followup"));
  assert.ok(slots({ "2027-03-15": ["isha"] }).includes("2027-03-14|salah|isha|followup"));
  // the phone leaves out the same one
  const now = new Date("2027-03-15T04:05:00Z");
  const base = { settings: s, overlay: true, recite: false, speak: false };
  const id = notificationId("2027-03-14|salah|isha|followup");
  assert.ok(buildPlan({ ...base, tracks: {} }, lib, now).reminders.some((r) => r.id === id));
  assert.ok(!buildPlan({ ...base, tracks: { "2027-03-14": ["isha"] } }, lib, now).reminders.some((r) => r.id === id));
});

test("a last third that begins before midnight is listed on the evening it comes", () => {
  // Seattle, Egyptian method: the night of 7–8 June 2027 reaches its last third at 23:55 on the 7th
  const s = settings({ place: seattle, method: "egyptian", deeds: ["tahajjud"] });
  const [o] = occurrencesOn(s, { y: 2027, m: 6, d: 8 });
  assert.equal(ymdKey(ymdIn(o.at, seattle.tz)), "2027-06-07");
  assert.ok(todaysReminders(s, {}, { y: 2027, m: 6, d: 7 }, null).some((r) => r.o.slot === "2027-06-08|tahajjud|-|main"));
  assert.ok(!todaysReminders(s, {}, { y: 2027, m: 6, d: 8 }, null).some((r) => r.o.slot === "2027-06-08|tahajjud|-|main"));
});

test("the prayer card's follow-up line names only the prayers that get one (#97, #92)", () => {
  assert.equal(followUpLine([]), "");
  assert.equal(followUpLine([...PRAYERS]), "টিক না থাকলে ওয়াক্ত শেষ হওয়ার (এশায় রাতের অর্ধেক হওয়ার) ২০ মিনিট আগে আবার মনে করানো হবে।");
  assert.equal(followUpLine(["fajr"]), "ফজরে টিক না থাকলে ওয়াক্ত শেষ হওয়ার ২০ মিনিট আগে আবার মনে করানো হবে।");
  assert.equal(followUpLine(["isha"]), "এশায় টিক না থাকলে রাতের অর্ধেক হওয়ার ২০ মিনিট আগে আবার মনে করানো হবে।");
  assert.equal(followUpLine(["isha", "fajr"]), "ফজর ও এশায় টিক না থাকলে ওয়াক্ত শেষ হওয়ার (এশায় রাতের অর্ধেক হওয়ার) ২০ মিনিট আগে আবার মনে করানো হবে।");
  assert.equal(
    followUpLine(["fajr", "dhuhr", "asr", "maghrib"]),
    "ফজর, যোহর, আসর ও মাগরিবে টিক না থাকলে ওয়াক্ত শেষ হওয়ার ২০ মিনিট আগে আবার মনে করানো হবে।",
  );
});

test("the home's warning tells off, unverified email and on apart (#13, #64, #120)", () => {
  // the app: app.push follows the phone's permission (C2)
  assert.equal(deliveryState({ push: true, emailStatus: "none" }, true), "on");
  assert.equal(deliveryState({ push: false, emailStatus: "none" }, true), "off");
  // the web
  assert.equal(deliveryState({ push: true, emailStatus: "none" }, false, "granted"), "on");
  assert.equal(deliveryState({ push: true, emailStatus: "none" }, false, undefined), "on");
  assert.equal(deliveryState({ push: true, emailStatus: "none" }, false, "denied"), "off", "permission taken back in the browser");
  assert.equal(deliveryState({ push: false, emailStatus: "verified" }, false, "default"), "on");
  assert.equal(deliveryState({ push: false, emailStatus: "pending" }, false, "default"), "pending-email");
  assert.equal(deliveryState({ push: true, emailStatus: "pending" }, false, "denied"), "pending-email");
  assert.equal(deliveryState({ push: false, emailStatus: "none" }, false), "off");
});

test("an excerpt is marked where the text goes on, and stays verbatim (#40, #123)", () => {
  const strip = (s: string) => s.replace(/^… /, "").replace(/ …$/, "");
  let cut = 0;
  for (const p of Object.values(lib.deeds).flat()) {
    const q = excerptQuote(p);
    if (!p.excerpt) {
      assert.equal(q, p.bn);
      continue;
    }
    assert.equal(strip(q), p.excerpt, p.ref);
    const at = p.bn.indexOf(p.excerpt);
    assert.equal(q.startsWith("… "), /[\p{L}\p{N}]/u.test(p.bn.slice(0, at)), p.ref);
    assert.equal(q.endsWith(" …"), /[\p{L}\p{N}]/u.test(p.bn.slice(at + p.excerpt.length)), p.ref);
    if (q !== p.excerpt) cut++;
  }
  assert.ok(cut > 100);
  const fake = (bn: string, excerpt: string | null) => ({ ...anyHadith, bn, excerpt }) as LibraryPassage;
  assert.equal(excerptQuote(fake("এক দুই তিন", "দুই")), "… দুই …");
  assert.equal(excerptQuote(fake("এক দুই তিন", "এক")), "এক …");
  // only a danda or a closing quote around it: nothing is left out there
  assert.equal(excerptQuote(fake("এক দুই তিন।", "দুই তিন")), "… দুই তিন");
  assert.equal(excerptQuote(fake("‘এক দুই’", "এক দুই")), "এক দুই");
  assert.equal(excerptQuote(fake("এক দুই", null)), "এক দুই");
  assert.equal(excerptQuote(fake("এক দুই", "নেই")), "নেই");
});

test("the home quotes an ayah's whole meaning in the chosen translation (#40)", () => {
  // like q:5:6, whose 219-character excerpt used to stand alone under the whole Arabic
  const ayah = Object.values(lib.deeds)
    .flat()
    .find((p) => p.kind === "quran" && p.excerpt && p.excerpt.length < p.bn.length && p.bnAyahs?.length)!;
  assert.equal(dailyQuote(ayah, "zakaria"), ayah.bn);
  assert.equal(dailyQuote(ayah, "taisirul"), ayah.bnAyahs!.map((a) => a.bnTaisirul).join(" "));
  const hadith = Object.values(lib.deeds).flat().find((p) => p.kind === "hadith" && p.excerpt)!;
  assert.equal(dailyQuote(hadith, "taisirul"), excerptQuote(hadith));
});

test("'more on this deed' never brings another prayer's narration (#44)", () => {
  const prayers: (PrayerName | undefined)[] = [...PRAYERS, undefined];
  let pages = 0;
  for (const list of Object.values(lib.deeds)) {
    for (const current of list) {
      for (const prayer of prayers) {
        for (let seed = 0; seed < Math.min(list.length, 60); seed++) {
          const other = pickAnother(list, current, seed, prayer);
          if (!other) continue;
          assert.notEqual(other.ref, current.ref);
          assert.equal(other.tone, current.tone);
          assert.ok(!other.prayers?.length || (prayer !== undefined && other.prayers.includes(prayer)), `${current.ref} at ${prayer}: ${other.ref}`);
        }
        pages++;
      }
    }
  }
  assert.ok(pages > 1000);
  // the morning dhikr's page doesn't offer the evening one, which the Asr page still does
  const adhkar = lib.deeds.adhkar;
  const evening = adhkar.find((p) => p.prayers?.length === 1 && p.prayers[0] === "asr")!;
  const morning = adhkar.find((p) => !p.prayers?.length && p.tone === evening.tone)!;
  const offered = (prayer: PrayerName) => Array.from({ length: adhkar.length }, (_, seed) => pickAnother(adhkar, morning, seed, prayer)?.ref);
  assert.ok(!offered("fajr").includes(evening.ref));
  assert.ok(offered("asr").includes(evening.ref));
});

test("an old reminder link finds the passage that holds its ayahs now, or another of the deed's", () => {
  const salah = lib.deeds.salah;
  const tahajjud = lib.deeds.tahajjud;
  // as named
  const any = salah[3];
  assert.equal(passageFor(salah, any.ref), any);
  // widened since: the passage that now holds those ayahs
  assert.equal(passageFor(salah, "q:70:22-23")?.ref, "q:70:19-23");
  assert.equal(passageFor(tahajjud, "q:32:16")?.ref, "q:32:16-17");
  assert.equal(passageFor(tahajjud, "q:51:17-18")?.ref, "q:51:15-18");
  assert.equal(passageFor(lib.deeds.backbiting, "q:24:15-16")?.ref, "q:24:14-16");
  // taken out: one of the deed's own, fit for the prayer
  const asr = passageFor(salah, "tirmidhi:2653", "asr");
  assert.ok(asr && salah.includes(asr) && (!asr.prayers?.length || asr.prayers.includes("asr")));
  const removed = passageFor(tahajjud, "q:3:113");
  assert.ok(removed && tahajjud.includes(removed));
  // renumbered: the same narration under its new number
  assert.equal(passageFor(lib.deeds.truth, "bukhari:2356")?.ref, "bukhari:2357");
  // taken out, for a reader whose tone the link can't tell: not a warning while the deed has anything else
  assert.equal(passageFor(lib.deeds.istighfar, "bukhari:6306")?.tone, "virtue");
  assert.equal(passageFor(tahajjud, "q:3:113")?.tone, "virtue");
  // nothing named, or no passages: nothing
  assert.equal(passageFor(salah, null), undefined);
  assert.equal(passageFor(salah, ""), undefined);
  assert.equal(passageFor([], "q:70:22-23"), undefined);
});
