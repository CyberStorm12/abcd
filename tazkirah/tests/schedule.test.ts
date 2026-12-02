import { test } from "node:test";
import assert from "node:assert/strict";
import { occurrencesOn, isRamadan, eligiblePassages, pickPassage } from "@/lib/schedule";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { dayTimes, prayerEnds } from "@/lib/prayer";
import type { LibraryPassage } from "@/content/library-types";

const dhaka: Settings = {
  ...DEFAULT_SETTINGS,
  place: { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" },
};
const fmt = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

test("Dhaka prayer times are sane (Karachi method, Hanafi Asr)", () => {
  const t = dayTimes({ method: "karachi", madhab: "hanafi", place: dhaka.place! }, { y: 2026, m: 11, d: 30 });
  const mins = (d: Date) => Number(fmt(d).slice(0, 2)) * 60 + Number(fmt(d).slice(3));
  assert.ok(mins(t.fajr) > 4 * 60 + 50 && mins(t.fajr) < 5 * 60 + 15, `fajr ${fmt(t.fajr)}`);
  assert.ok(mins(t.dhuhr) > 11 * 60 + 40 && mins(t.dhuhr) < 12 * 60, `dhuhr ${fmt(t.dhuhr)}`);
  assert.ok(mins(t.asr) > 15 * 60 + 25 && mins(t.asr) < 15 * 60 + 45, `asr ${fmt(t.asr)}`);
  assert.ok(mins(t.maghrib) > 17 * 60 + 5 && mins(t.maghrib) < 17 * 60 + 20, `maghrib ${fmt(t.maghrib)}`);
  assert.ok(t.lastThird > t.middleOfNight, "last third after middle of night");
});

test("salah: chosen prayers only, plus follow-ups 20 min before each window ends", () => {
  const s: Settings = { ...dhaka, deeds: ["salah"], prayers: { salah: ["fajr", "asr"] } };
  const ymd = { y: 2026, m: 11, d: 30 };
  const occ = occurrencesOn(s, ymd);
  assert.deepEqual(occ.map((o) => `${o.prayer}:${o.kind}`), ["fajr:main", "fajr:followup", "asr:main", "asr:followup"]);
  const ends = prayerEnds({ method: s.method, madhab: s.madhab, place: s.place! }, ymd);
  assert.equal(occ[1].at.getTime(), ends.fajr.getTime() - 20 * 60_000);
  assert.equal(new Set(occ.map((o) => o.slot)).size, occ.length, "slots are unique");
  const noFollow = occurrencesOn({ ...s, followUp: false }, ymd);
  assert.equal(noFollow.length, 2);
});

test("jumuah only on Friday, two hours before Dhuhr", () => {
  const s: Settings = { ...dhaka, deeds: ["jumuah"] };
  assert.equal(occurrencesOn(s, { y: 2026, m: 12, d: 3 }).length, 0); // Thursday
  const fri = occurrencesOn(s, { y: 2026, m: 12, d: 4 });
  assert.equal(fri.length, 1);
  const dhuhr = dayTimes({ method: s.method, madhab: s.madhab, place: s.place! }, { y: 2026, m: 12, d: 4 }).dhuhr;
  assert.equal(fri[0].at.getTime(), dhuhr.getTime() - 120 * 60_000);
});

test("clock-time, weekly and yearly schedules respect the user's zone and overrides", () => {
  const s: Settings = { ...dhaka, deeds: ["quran", "fasting-sunnah", "zakat"], times: { quran: "06:15" } };
  const sunday = occurrencesOn(s, { y: 2026, m: 11, d: 29 });
  assert.deepEqual(sunday.map((o) => [o.deedId, fmt(o.at)]), [["quran", "06:15"], ["fasting-sunnah", "21:00"]]);
  // zakat: once a year, on 1 Ramadan unless the user picks another date (8 February 2027 here)
  assert.ok(!occurrencesOn(s, { y: 2026, m: 12, d: 1 }).some((o) => o.deedId === "zakat"));
  const first = occurrencesOn(s, { y: 2027, m: 2, d: 8 });
  assert.ok(first.some((o) => o.deedId === "zakat" && fmt(o.at) === "10:00"));
});

test("tahajjud lands in the last third of the night before Fajr", () => {
  const s: Settings = { ...dhaka, deeds: ["tahajjud"] };
  const [o] = occurrencesOn(s, { y: 2026, m: 11, d: 30 });
  const fajr = dayTimes({ method: s.method, madhab: s.madhab, place: s.place! }, { y: 2026, m: 11, d: 30 }).fajr;
  assert.ok(o.at < fajr && fajr.getTime() - o.at.getTime() < 5 * 3600_000, fmt(o.at));
});

test("Ramadan-only reminders follow the Hijri calendar (with moon-sighting adjustment)", () => {
  const s: Settings = { ...dhaka, deeds: ["ramadan"] };
  assert.equal(isRamadan(s, { y: 2026, m: 11, d: 30 }), false);
  assert.equal(isRamadan(s, { y: 2027, m: 2, d: 20 }), true);
  assert.equal(occurrencesOn(s, { y: 2026, m: 11, d: 30 }).length, 0);
  assert.equal(occurrencesOn(s, { y: 2027, m: 2, d: 20 }).length, 1);
});

test("passage selection honours tone and prayer-specific tags, and rotates", () => {
  const p = (ref: string, tone: "warning" | "virtue", prayers?: ("fajr" | "asr")[]) =>
    ({ ref, tone, prayers, kind: "hadith", citation: ref, ar: "", bn: ref, en: "", excerpt: null, grade: null }) as LibraryPassage;
  const lib = [p("w1", "warning"), p("w-asr", "warning", ["asr"]), p("v1", "virtue"), p("w-fajr", "warning", ["fajr"])];
  assert.deepEqual(eligiblePassages(lib, "warning", "asr").map((x) => x.ref), ["w1", "w-asr"]);
  assert.deepEqual(eligiblePassages(lib, "virtue", "asr").map((x) => x.ref), ["v1"]);
  assert.deepEqual(eligiblePassages(lib, "warning").map((x) => x.ref), ["w1"]);
  assert.equal(pickPassage(lib, "warning", "asr", 0).ref, "w1");
  assert.equal(pickPassage(lib, "warning", "asr", 1).ref, "w-asr");
  // voluntary deed with no warnings falls back to virtues
  assert.equal(pickPassage([p("v1", "virtue")], "warning", undefined, 3).ref, "v1");
});
