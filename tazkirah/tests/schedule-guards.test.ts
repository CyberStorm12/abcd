import { test } from "node:test";
import assert from "node:assert/strict";
import { deedOf, eligiblePassages, followUpPrayers, occurrencesOn, passagesForDay, rotationOrder } from "@/lib/schedule";
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "@/lib/settings";
import { dayTimes, methodOf, METHODS } from "@/lib/prayer";
import { reminderTitle, reminderUrl } from "@/lib/message";
import { gregorianLabel } from "@/lib/hijri";
import { dhakaDayIndex, localDayIndex } from "@/lib/daily";
import { bnClock, bnTime } from "@/lib/bn";
import { addDays, hhmmIn, weekday, ymdIn, ymdKey, type YMD } from "@/lib/time";
import type { LibraryPassage } from "@/content/library-types";

const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const london = { lat: 51.5074, lng: -0.1278, label: "লন্ডন", tz: "Europe/London" };
const birmingham = { lat: 52.4862, lng: -1.8904, label: "x", tz: "Europe/London" };
const seattle = { lat: 47.6062, lng: -122.3321, label: "x", tz: "America/Los_Angeles" };
const toronto = { lat: 43.6532, lng: -79.3832, label: "x", tz: "America/Toronto" };
const tromso = { lat: 69.6492, lng: 18.9553, label: "x", tz: "Europe/Oslo" };
const makkah = { lat: 21.4225, lng: 39.8262, label: "মক্কা", tz: "Asia/Riyadh" };
const MIN = 60_000;

const days = (from: YMD, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));

/* ───────────── settings from anyone, and lookups that never reach Object.prototype ───────────── */

test("sanitizeSettings keeps only real deeds and methods, never prototype names", () => {
  const s = sanitizeSettings({
    deeds: ["salah", "constructor", "__proto__", "toString", "hasOwnProperty", "salah", 5, "quran"],
    method: "constructor",
    prayers: JSON.parse('{"__proto__": ["fajr"], "salah": ["fajr", "fajr", "noon"], "constructor": ["asr"]}'),
    times: JSON.parse('{"__proto__": "05:00", "quran": "06:15", "toString": "07:00"}'),
    arScale: Number.NaN,
  });
  assert.deepEqual(s.deeds, ["salah", "quran"]);
  assert.equal(s.method, "karachi");
  assert.deepEqual(s.prayers, { salah: ["fajr"] });
  assert.equal(Object.getPrototypeOf(s.prayers), Object.prototype, "a __proto__ key doesn't re-prototype the object");
  assert.deepEqual(s.times, { quran: "06:15" });
  assert.equal(s.arScale, 1);
  for (const m of Object.keys(METHODS)) assert.equal(sanitizeSettings({ method: m }).method, m);
  for (const m of ["__proto__", "valueOf", "MWL", "", 3]) assert.equal(sanitizeSettings({ method: m }).method, "karachi");
});

test("a profile stored before validation (method or deed 'constructor') can't break the schedule", () => {
  const good: Settings = { ...DEFAULT_SETTINGS, place: dhaka, deeds: ["salah"] };
  const day = { y: 2026, m: 12, d: 2 };
  for (const method of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    const bad = { ...good, method, deeds: ["constructor", "__proto__", "toString", "valueOf", "salah"] };
    assert.deepEqual(
      occurrencesOn(bad, day).map((o) => [o.slot, o.at.getTime()]),
      occurrencesOn(good, day).map((o) => [o.slot, o.at.getTime()]),
    );
  }
  assert.equal(methodOf("constructor"), METHODS.karachi);
  assert.equal(deedOf("constructor"), undefined);
  assert.equal(reminderTitle({ deedId: "constructor", kind: "main" }), "তাযকিরাহ");
  assert.deepEqual(passagesForDay([{ deedId: "constructor", kind: "main" }], {}, "warning", day), [null]);
  // the same deed twice gives one set of reminders
  const twice = occurrencesOn({ ...good, deeds: ["salah", "salah"] }, day);
  assert.equal(new Set(twice.map((o) => o.slot)).size, twice.length);
});

/* ───────────── far north and south ───────────── */

test("UK summer: Isha comes well before the next Fajr, and its follow-up and tahajjud after Isha", () => {
  for (const place of [london, birmingham]) {
    for (const method of ["karachi", "mwl", "isna", "egyptian"]) {
      const s: Settings = { ...DEFAULT_SETTINGS, place, method, deeds: ["salah", "tahajjud"] };
      const ts = { method, madhab: s.madhab, place };
      for (const ymd of days({ y: 2027, m: 5, d: 1 }, 123)) {
        const t = dayTimes(ts, ymd);
        const nextFajr = dayTimes(ts, addDays(ymd, 1)).fajr;
        const where = `${place.label} ${method} ${ymdKey(ymd)}`;
        assert.ok(nextFajr.getTime() - t.isha.getTime() > 2 * 3600_000, `${where}: Isha ${hhmmIn(t.isha, place.tz)}, next Fajr ${hhmmIn(nextFajr, place.tz)}`);
        const occ = occurrencesOn(s, ymd);
        const isha = occ.find((o) => o.prayer === "isha" && o.kind === "main")!;
        const follow = occ.find((o) => o.prayer === "isha" && o.kind === "followup");
        // in summer Isha comes close to the middle of the night, so its follow-up may be dropped, never crowded
        assert.ok(!follow || follow.at.getTime() - isha.at.getTime() >= 20 * MIN, `${where}: Isha follow-up`);
        const tahajjud = occurrencesOn(s, addDays(ymd, 1)).find((o) => o.deedId === "tahajjud");
        assert.ok(tahajjud && tahajjud.at > t.isha && tahajjud.at < nextFajr, `${where}: tahajjud`);
      }
    }
  }
  // the audit's night: Birmingham, 25 July 2027, Isha had come a minute after the next Fajr
  const t = dayTimes({ method: "karachi", madhab: "hanafi", place: birmingham }, { y: 2027, m: 7, d: 25 });
  assert.equal(hhmmIn(t.isha, birmingham.tz) < "23:45" && hhmmIn(t.isha, birmingham.tz) > "22:00", true, hhmmIn(t.isha, birmingham.tz));
});

test("far north, the method's own times are kept on nights that have them", () => {
  const karachi = (place: typeof london, ymd: { y: number; m: number; d: number }) => dayTimes({ method: "karachi", madhab: "hanafi", place }, ymd);
  // Birmingham, 30 April 2027: 18° dawn and dusk exist, so they are the times (not a seventh of the night),
  // each rounded up to the minute (the exact dawn is 03:05:08)
  const b = karachi(birmingham, { y: 2027, m: 4, d: 30 });
  assert.equal(hhmmIn(b.fajr, birmingham.tz), "03:06");
  assert.equal(hhmmIn(b.isha, birmingham.tz), "23:08");
  // Glasgow in Ramadan 2027: Fajr is the 18° dawn (04:47:28) rounded up, and sehri ends at it rounded down
  const glasgow = { lat: 55.8642, lng: -4.2518, label: "x", tz: "Europe/London" };
  const g = karachi(glasgow, { y: 2027, m: 3, d: 8 });
  assert.equal(hhmmIn(g.fajr, glasgow.tz), "04:48");
  assert.equal(hhmmIn(g.sehri, glasgow.tz), "04:47");
});

test("45–48°N in summer: no follow-up or tahajjud before Isha, and none crowding it", () => {
  for (const method of ["karachi", "egyptian", "mwl"]) {
    const s: Settings = { ...DEFAULT_SETTINGS, place: seattle, method, deeds: ["salah", "tahajjud"] };
    let dropped = 0;
    for (const ymd of days({ y: 2027, m: 1, d: 1 }, 365)) {
      const occ = occurrencesOn(s, ymd);
      for (const f of occ.filter((o) => o.kind === "followup")) {
        const main = occ.find((o) => o.prayer === f.prayer && o.kind === "main")!;
        assert.ok(f.at.getTime() - main.at.getTime() >= 20 * MIN, `${method} ${ymdKey(ymd)} ${f.prayer}`);
      }
      if (!occ.some((o) => o.prayer === "isha" && o.kind === "followup")) dropped++;
      const isha = dayTimes({ method, madhab: s.madhab, place: seattle }, ymd).isha;
      const tahajjud = occurrencesOn(s, addDays(ymd, 1)).find((o) => o.deedId === "tahajjud");
      assert.ok(!tahajjud || tahajjud.at > isha, `${method} ${ymdKey(ymd)} tahajjud`);
    }
    if (method !== "mwl") assert.ok(dropped > 0, `${method}: some summer nights have no room for an Isha follow-up`);
  }
});

test("inside the Arctic Circle every time exists, and an impossible one prints as —", () => {
  const s: Settings = { ...DEFAULT_SETTINGS, place: tromso, deeds: ["salah", "jamaah", "adhkar", "tahajjud"] };
  for (const ymd of [{ y: 2027, m: 6, d: 21 }, { y: 2027, m: 12, d: 21 }, { y: 2027, m: 1, d: 5 }]) {
    const t = dayTimes({ method: "karachi", madhab: "hanafi", place: tromso }, ymd);
    const { ends, ...starts } = t;
    for (const [k, v] of [...Object.entries(starts), ...Object.entries(ends).map(([p, e]) => [`${p} ends`, e] as const)]) {
      assert.ok(!Number.isNaN(v.getTime()), `${ymdKey(ymd)} ${k}`);
    }
    for (const o of occurrencesOn(s, ymd)) {
      assert.ok(!Number.isNaN(o.at.getTime()), o.slot);
      assert.match(bnTime(o.at, tromso.tz), /^[০-৯]{1,2}:[০-৯]{2}$/);
    }
  }
  assert.equal(bnTime(new Date(Number.NaN), "Asia/Dhaka"), "—");
  assert.equal(bnClock(new Date(Number.NaN), "Asia/Dhaka"), "—");
});

test("a day that drops a follow-up keeps the rotation in step", () => {
  const p = (ref: string, tone: "warning" | "virtue" | "guidance") =>
    ({ ref, tone, kind: "hadith", citation: ref, ar: "", bn: ref, en: "", excerpt: null, grade: null }) as LibraryPassage;
  const lib = { salah: Array.from({ length: 40 }, (_, i) => p(`h${i}`, (["warning", "virtue", "guidance"] as const)[i % 3])) };
  const s: Settings = { ...DEFAULT_SETTINGS, place: dhaka, deeds: ["salah"], tone: "both" };
  for (const ymd of days({ y: 2026, m: 12, d: 1 }, 20)) {
    const occ = occurrencesOn(s, ymd);
    const full = passagesForDay(occ, lib, s.tone, ymd);
    const less = occ.filter((o) => !(o.prayer === "isha" && o.kind === "followup"));
    const part = passagesForDay(less, lib, s.tone, ymd);
    const refs = (list: typeof occ, chosen: typeof full, kind: string) => list.flatMap((o, i) => (o.kind === kind ? [chosen[i]!.ref] : []));
    assert.deepEqual(refs(less, part, "main"), refs(occ, full, "main"), "the day's own reminders don't move");
    const fullFollow = new Set(refs(occ, full, "followup"));
    for (const r of refs(less, part, "followup")) assert.ok(fullFollow.has(r), `${ymdKey(ymd)}: ${r} is from another day's block`);
  }
});

/* ───────────── Monday/Thursday fasting ───────────── */

const fasting = (time?: string, hijriAdjust = 0): Settings => ({
  ...DEFAULT_SETTINGS,
  place: dhaka,
  deeds: ["fasting-sunnah"],
  hijriAdjust,
  times: time ? { "fasting-sunnah": time } : {},
});
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const reminds = (s: Settings, ymd: YMD) => occurrencesOn(s, ymd).filter((o) => o.deedId === "fasting-sunnah");

test("Monday/Thursday fasting: the evening before by default, and the same morning for a time before Fajr", () => {
  const week = days({ y: 2026, m: 12, d: 6 }, 7); // Sunday to Saturday, Fajr about 5:10
  const on = (time?: string) => week.filter((d) => reminds(fasting(time), d).length).map((d) => WD[weekday(d)]);
  assert.deepEqual(on(), ["Sun", "Wed"]);
  assert.deepEqual(on("21:00"), ["Sun", "Wed"]);
  assert.deepEqual(on("00:30"), ["Mon", "Thu"]);
  assert.deepEqual(on("04:00"), ["Mon", "Thu"]);
  assert.deepEqual(on("05:30"), ["Sun", "Wed"]); // after Fajr: for the next day's fast
  const [o] = reminds(fasting("04:00"), { y: 2026, m: 12, d: 7 });
  assert.equal(hhmmIn(o.at, dhaka.tz), "04:00");
  assert.equal(o.day, "2026-12-07");
});

test("a fasting reminder near dawn reminds each Monday/Thursday fast once, as dawn moves through the year", () => {
  const s = fasting("04:00", -1);
  const ts = { method: s.method, madhab: s.madhab, place: dhaka };
  // judged by when sehri ends (Fajr's exact time, rounded down), not by the Fajr shown
  // May 2027: sehri's end crosses 04:00 on Wednesday (04:00), Thursday's is 03:59
  assert.equal(reminds(s, { y: 2027, m: 5, d: 5 }).length, 1, "Wed 5 May, not before that day's sehri end: Thursday's fast");
  assert.equal(reminds(s, { y: 2027, m: 5, d: 6 }).length, 0, "Thu 6 May: already reminded");
  // July 2027: it crosses back; Monday 26 Jul's sehri ends at 04:00 (Fajr shows 04:01), so 04:00 is too late that morning
  assert.equal(reminds(s, { y: 2027, m: 7, d: 25 }).length, 1, "Sun 25 Jul: Monday's fast, as 04:00 is not before its sehri end");
  assert.equal(reminds(s, { y: 2027, m: 7, d: 26 }).length, 0, "Mon 26 Jul: already reminded");
  assert.equal(reminds(s, { y: 2027, m: 8, d: 1 }).length, 0, "Sun 1 Aug: Monday's fast is reminded on its own morning");
  assert.equal(reminds(s, { y: 2027, m: 8, d: 2 }).length, 1, "Mon 2 Aug, before that day's sehri end");
  // over a year: no Monday or Thursday fast is reminded twice
  for (const ymd of days({ y: 2027, m: 1, d: 1 }, 365)) {
    const wd = weekday(ymd);
    if (wd !== 1 && wd !== 4) continue;
    const eve = addDays(ymd, -1);
    const count =
      reminds(s, ymd).filter((o) => o.at < dayTimes(ts, ymd).sehri).length + reminds(s, eve).filter((o) => o.at >= dayTimes(ts, eve).sehri).length;
    assert.ok(count <= 1, `${ymdKey(ymd)}: ${count} reminders`);
  }
});

test("no reminder to fast on an Eid, the days of tashriq, or in Ramadan", () => {
  // Eid al-Adha 1448: 10 Dhul-Hijjah is Sun 16 May 2027 (Monday is 11th), or Mon 17 May with −1
  assert.equal(reminds(fasting(undefined, -1), { y: 2027, m: 5, d: 16 }).length, 0);
  assert.equal(reminds(fasting(undefined, 0), { y: 2027, m: 5, d: 16 }).length, 0);
  assert.equal(reminds(fasting("03:45", -1), { y: 2027, m: 5, d: 17 }).length, 0);
  // Thursday 20 May is 14 Dhul-Hijjah (a normal day), or 13th with −1
  assert.equal(reminds(fasting(undefined, 0), { y: 2027, m: 5, d: 19 }).length, 1);
  assert.equal(reminds(fasting(undefined, -1), { y: 2027, m: 5, d: 19 }).length, 0);
  assert.equal(reminds(fasting("03:45", 0), { y: 2027, m: 5, d: 20 }).length, 1);
  assert.equal(reminds(fasting("03:45", -1), { y: 2027, m: 5, d: 20 }).length, 0);
  // Eid al-Fitr on a Monday (4 Feb 2030) and on a Thursday with −1 (15 Feb 2029)
  assert.equal(reminds(fasting(undefined, 0), { y: 2030, m: 2, d: 3 }).length, 0);
  assert.equal(reminds(fasting(undefined, -1), { y: 2029, m: 2, d: 14 }).length, 0);
  assert.equal(reminds(fasting("03:45", -1), { y: 2029, m: 2, d: 15 }).length, 0);
  // Ramadan 1448 (from Mon 8 Feb 2027): the Sunday before, and every Sunday and Wednesday in it
  assert.equal(reminds(fasting(undefined, 0), { y: 2027, m: 2, d: 7 }).length, 0);
  for (const d of days({ y: 2027, m: 2, d: 8 }, 28)) assert.equal(reminds(fasting(undefined, 0), d).length, 0, ymdKey(d));
  // and it comes back after Eid
  assert.equal(reminds(fasting(undefined, 0), { y: 2027, m: 3, d: 10 }).length, 1);
});

/* ───────────── titles and links ───────────── */

test("the Isha follow-up names half the night, not the end of Isha's time", () => {
  assert.equal(reminderTitle({ deedId: "salah", prayer: "isha", kind: "followup" }), "এশা — রাতের অর্ধেক হতে ২০ মিনিট বাকি");
  assert.equal(reminderTitle({ deedId: "salah", prayer: "fajr", kind: "followup" }), "ফজরের ওয়াক্ত শেষ হতে ২০ মিনিট বাকি");
  assert.equal(reminderTitle({ deedId: "salah", prayer: "maghrib", kind: "followup" }), "মাগরিবের ওয়াক্ত শেষ হতে ২০ মিনিট বাকি");
  assert.equal(reminderTitle({ deedId: "salah", prayer: "isha", kind: "main" }), "এশার সময় হয়েছে");
});

test("a reminder's link carries the day it belongs to (a prayer's, and every other deed's)", () => {
  assert.equal(
    reminderUrl({ deedId: "salah", prayer: "isha", kind: "followup", day: "2026-12-01" }, "q:19:59"),
    "/r?d=salah&ref=q%3A19%3A59&p=isha&k=followup&day=2026-12-01",
  );
  assert.equal(reminderUrl({ deedId: "salah", prayer: "fajr", kind: "main" }, "q:2:2"), "/r?d=salah&ref=q%3A2%3A2&p=fajr");
  // "আজ করেছি" on a late evening's reminder opened after midnight marks that evening's day (client-bits.tsx doneDay)
  assert.equal(reminderUrl({ deedId: "quran", kind: "main", day: "2026-12-01" }, "q:2:2"), "/r?d=quran&ref=q%3A2%3A2&day=2026-12-01");
  assert.equal(reminderUrl({ deedId: "quran", kind: "main" }, "q:2:2"), "/r?d=quran&ref=q%3A2%3A2", "a sample's has none");
  // Toronto, 14 March 2027: Isha's follow-up comes after midnight, and still belongs to the 14th
  const s: Settings = { ...DEFAULT_SETTINGS, place: toronto, method: "isna", deeds: ["salah"] };
  const o = occurrencesOn(s, { y: 2027, m: 3, d: 14 }).find((x) => x.prayer === "isha" && x.kind === "followup")!;
  assert.equal(ymdKey(ymdIn(o.at, toronto.tz)), "2027-03-15");
  assert.match(reminderUrl(o, "q:2:2"), /&day=2027-03-14$/);
});

test("followUpPrayers: only with salah chosen and follow-ups on", () => {
  const s: Settings = { ...DEFAULT_SETTINGS, place: dhaka, deeds: ["salah"], prayers: { salah: ["fajr", "isha"] } };
  assert.deepEqual(followUpPrayers(s), ["fajr", "isha"]);
  assert.deepEqual(followUpPrayers({ ...s, followUp: false }), []);
  assert.deepEqual(followUpPrayers({ ...s, deeds: ["anger"] }), []);
});

/* ───────────── dates ───────────── */

test("the Gregorian date has no leading zero", () => {
  assert.equal(gregorianLabel(new Date("2026-12-02T06:00:00Z"), "Asia/Dhaka"), "২ ডিসেম্বর ২০২৬");
  assert.equal(gregorianLabel(new Date("2027-01-09T06:00:00Z"), "Asia/Dhaka"), "৯ জানুয়ারি ২০২৭");
  assert.equal(gregorianLabel(new Date("2026-12-12T06:00:00Z"), "Asia/Dhaka"), "১২ ডিসেম্বর ২০২৬");
});

test("today's passage follows the reader's own midnight", () => {
  const start = Date.parse("2026-11-01T00:00:00Z");
  for (let t = start; t < start + 400 * 86_400_000; t += 7 * 3600_000 + 13 * MIN) {
    assert.equal(localDayIndex(t, "Asia/Dhaka"), dhakaDayIndex(t));
    for (const tz of ["Pacific/Kiritimati", "Etc/GMT+12", "America/Toronto", "Europe/London"]) {
      assert.ok(Math.abs(localDayIndex(t, tz) - dhakaDayIndex(t)) <= 1, tz);
    }
  }
  // Toronto, 2 Dec 2026: Dhaka's day changes at 13:00 local, Toronto's own at midnight
  const before = new Date("2026-12-02T17:55:00Z");
  const after = new Date("2026-12-02T18:05:00Z");
  assert.notEqual(dhakaDayIndex(before.getTime()), dhakaDayIndex(after.getTime()));
  assert.equal(localDayIndex(before, "America/Toronto"), localDayIndex(after, "America/Toronto"));
  assert.equal(localDayIndex(new Date("2026-12-03T05:01:00Z"), "America/Toronto"), localDayIndex(after, "America/Toronto") + 1);
});

test("Umm al-Qura: Isha is two hours after Maghrib in Ramadan, ninety minutes otherwise", () => {
  const gap = (method: string, ymd: YMD, hijriAdjust?: number) => {
    const t = dayTimes({ method, madhab: "shafi", place: makkah, hijriAdjust }, ymd);
    return (t.isha.getTime() - t.maghrib.getTime()) / MIN;
  };
  assert.equal(gap("ummalqura", { y: 2027, m: 2, d: 20 }), 120);
  assert.equal(gap("ummalqura", { y: 2027, m: 1, d: 20 }), 90);
  assert.equal(gap("ummalqura", { y: 2027, m: 2, d: 8 }), 120); // 1 Ramadan
  assert.equal(gap("ummalqura", { y: 2027, m: 2, d: 8 }, -1), 90); // still Sha'ban for this user
  assert.equal(gap("karachi", { y: 2027, m: 2, d: 20 }), gap("karachi", { y: 2027, m: 2, d: 20 }, -1));
  // the reminders follow
  const s: Settings = { ...DEFAULT_SETTINGS, place: makkah, method: "ummalqura", madhab: "shafi", deeds: ["salah"] };
  const isha = occurrencesOn(s, { y: 2027, m: 2, d: 20 }).find((o) => o.prayer === "isha" && o.kind === "main")!;
  assert.equal(isha.at.getTime(), dayTimes({ ...s, place: makkah }, { y: 2027, m: 2, d: 20 }).isha.getTime());
});

/* ───────────── tones ───────────── */

test("too few of a tone: warnings take virtues first, virtues take guidance — never warnings", () => {
  const p = (ref: string, tone: "warning" | "virtue" | "guidance") =>
    ({ ref, tone, kind: "hadith", citation: ref, ar: "", bn: ref, en: "", excerpt: null, grade: null }) as LibraryPassage;
  const riba = [...Array.from({ length: 10 }, (_, i) => p(`w${i}`, "warning")), p("v1", "virtue"), p("v2", "virtue"), p("g1", "guidance"), p("g2", "guidance"), p("g3", "guidance")];
  const tones = (list: LibraryPassage[]) => [...new Set(list.map((x) => x.tone))].sort();
  assert.deepEqual(tones(rotationOrder("riba", riba, "virtue", null)), ["guidance", "virtue"]);
  assert.deepEqual(tones(eligiblePassages(riba.filter((x) => x.tone !== "virtue"), "virtue")), ["guidance"]);
  const fast = [p("v1", "virtue"), p("v2", "virtue"), p("v3", "virtue"), p("g1", "guidance"), p("g2", "guidance")];
  assert.deepEqual(tones(rotationOrder("fasting-sunnah", fast, "warning", null)), ["virtue"]);
  assert.deepEqual(tones(eligiblePassages(fast, "warning")), ["virtue"]);
  // still too few with the near tone: everything, as before
  const thin = [p("w1", "warning"), p("g1", "guidance"), p("g2", "guidance")];
  assert.deepEqual(tones(rotationOrder("x", thin, "virtue", null)), ["guidance", "warning"]);
});
