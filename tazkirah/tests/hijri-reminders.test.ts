/**
 * Reminders on Hijri dates: zakat once a year, the voluntary fasts of the user's choice, the Ramadan
 * nights (tarawih, the odd nights of the last ten), and the mosque's jamaat and sehri settings.
 * Dates are Umm al-Qura as Intl gives them, in Dhaka; with hijriAdjust 0, 1 Ramadan 1448 is Mon 8 Feb 2027.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEEDS, DEED_BY_ID, FAST_KINDS } from "@/content/deeds";
import type { Library, LibraryPassage } from "@/content/library-types";
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "@/lib/settings";
import {
  eligiblePassages,
  fastOn,
  fastSehriAhead,
  JAMAAT_LEAD_MIN,
  JUMUAH_LEAD_MIN,
  occasionStep,
  occurrencesOn,
  ODD_NIGHT_AFTER_MAGHRIB_MIN,
  passagesForDay,
  pickPassage,
  ramadanNightOf,
  rotationOrder,
  type Occurrence,
} from "@/lib/schedule";
import { dayTimes, timeSettings } from "@/lib/prayer";
import { hijriOfDay, hijriOfNight, nextHijriDay, onHijriDate } from "@/lib/hijri";
import { linkOccasion, reminderTitle, reminderUrl } from "@/lib/message";
import { buildPlan, testReminder } from "@/lib/notify-plan";
import { pickAnother } from "@/components/reminder-view";
import { deedWhen } from "@/components/settings-parts";
import { addDays, hhmmIn, weekday, ymdIn, ymdKey, zonedTime, type YMD } from "@/lib/time";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const MIN = 60_000;
const s = (o: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, place: dhaka, ...o });
const days = (from: YMD, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));
const of = (settings: Settings, deedId: string, ymd: YMD) => occurrencesOn(settings, ymd).filter((o) => o.deedId === deedId);
/** The days in [from, from + n) with a reminder of `deedId`, as "YYYY-MM-DD". */
const daysWith = (settings: Settings, deedId: string, from: YMD, n: number) => days(from, n).filter((d) => of(settings, deedId, d).length).map(ymdKey);
const ts = timeSettings(DEFAULT_SETTINGS, dhaka);

/* ───────────── settings ───────────── */

test("the new settings fields are sanitised, and old settings get their defaults", () => {
  const d = sanitizeSettings({});
  assert.deepEqual(d.fasts, ["monthu"]);
  assert.deepEqual(d.zakatDate, { month: 9, day: 1 });
  assert.equal(d.oddNights, true);
  assert.equal(d.tarawih, null);
  const x = sanitizeSettings({
    fasts: ["arafah", "constructor", "white", "white", 5, "__proto__"],
    zakatDate: { month: 12, day: 30 },
    oddNights: false,
    tarawih: "20:15",
  });
  assert.deepEqual(x.fasts, ["white", "arafah"], "real kinds once each, in their own order");
  assert.deepEqual(x.zakatDate, { month: 12, day: 30 });
  assert.equal(x.oddNights, false);
  assert.equal(x.tarawih, "20:15");
  for (const bad of [{ month: 13, day: 1 }, { month: 0, day: 1 }, { month: 9, day: 31 }, { month: 9.5, day: 1 }, { month: "9", day: 1 }, null, "9/1"]) {
    assert.deepEqual(sanitizeSettings({ zakatDate: bad }).zakatDate, { month: 9, day: 1 }, JSON.stringify(bad));
  }
  assert.deepEqual(sanitizeSettings({ fasts: [] }).fasts, ["monthu"], "none chosen is the default, never a silent deed");
  assert.deepEqual(sanitizeSettings({ fasts: "white" }).fasts, ["monthu"]);
  assert.equal(sanitizeSettings({ tarawih: "25:00" }).tarawih, null);
  assert.equal(sanitizeSettings({ tarawih: 2030 }).tarawih, null);
  // a state saved before these fields existed, as the store loads it
  const old = { ...DEFAULT_SETTINGS, ...JSON.parse(JSON.stringify({ deeds: ["fasting-sunnah", "zakat", "ramadan"], place: dhaka })) } as Settings;
  assert.deepEqual([old.fasts, old.zakatDate, old.oddNights, old.tarawih], [["monthu"], { month: 9, day: 1 }, true, null]);
});

/* ───────────── zakat ───────────── */

test("zakat comes once a Hijri year, on 1 Ramadan unless the user picks another date", () => {
  const z = s({ deeds: ["zakat"] });
  assert.deepEqual(daysWith(z, "zakat", { y: 2026, m: 12, d: 1 }, 800), ["2027-02-08", "2028-01-28", "2029-01-16"]);
  const [o] = of(z, "zakat", { y: 2027, m: 2, d: 8 });
  assert.equal(hhmmIn(o.at, dhaka.tz), "10:00");
  assert.deepEqual(o.hijri, { day: 1, month: 9, year: 1448 });
  // the time override still works
  assert.equal(hhmmIn(of(s({ deeds: ["zakat"], times: { zakat: "20:00" } }), "zakat", { y: 2027, m: 2, d: 8 })[0].at, dhaka.tz), "20:00");
  // the moon-sighting adjustment moves it with the month
  assert.deepEqual(daysWith(s({ deeds: ["zakat"], hijriAdjust: -1 }), "zakat", { y: 2027, m: 1, d: 1 }, 60), ["2027-02-09"]);
  // a date of the user's own
  assert.deepEqual(daysWith(s({ deeds: ["zakat"], zakatDate: { month: 12, day: 10 } }), "zakat", { y: 2026, m: 12, d: 1 }, 400), ["2027-05-16"]);
});

test("zakat on the 30th of a month that has 29 days comes on its last day", () => {
  // Ramadan 1448 has 29 days (1 Shawwal is 9 March 2027); Sha'ban 1448 has 30
  assert.deepEqual(daysWith(s({ deeds: ["zakat"], zakatDate: { month: 9, day: 30 } }), "zakat", { y: 2027, m: 1, d: 1 }, 120), ["2027-03-08"]);
  assert.deepEqual(daysWith(s({ deeds: ["zakat"], zakatDate: { month: 8, day: 30 } }), "zakat", { y: 2027, m: 1, d: 1 }, 120), ["2027-02-07"]);
  assert.equal(onHijriDate({ y: 2027, m: 3, d: 8 }, dhaka.tz, 0, { month: 9, day: 30 })?.day, 29);
  assert.equal(onHijriDate({ y: 2027, m: 3, d: 7 }, dhaka.tz, 0, { month: 9, day: 30 }), null);
  // once a year all the same, over several years
  const years = daysWith(s({ deeds: ["zakat"], zakatDate: { month: 2, day: 30 } }), "zakat", { y: 2026, m: 12, d: 1 }, 365 * 4);
  assert.equal(years.length, new Set(years.map((d) => hijriOfDay({ y: +d.slice(0, 4), m: +d.slice(5, 7), d: +d.slice(8) }, dhaka.tz).year)).size);
  assert.ok(years.length >= 3);
  assert.deepEqual(nextHijriDay({ month: 9, day: 1 }, dhaka.tz, 0, { y: 2026, m: 12, d: 2 }), { y: 2027, m: 2, d: 8 });
});

test("zakat's passage moves on each year", () => {
  const z = s({ deeds: ["zakat"], tone: "both" });
  const refs = [{ y: 2027, m: 2, d: 8 }, { y: 2028, m: 1, d: 28 }].map((d) => passagesForDay(of(z, "zakat", d), lib.deeds, z.tone, d)[0]!.ref);
  assert.notEqual(refs[0], refs[1]);
});

/* ───────────── voluntary fasts ───────────── */

const fast = (fasts: Settings["fasts"], o: Partial<Settings> = {}) => s({ deeds: ["fasting-sunnah"], fasts, ...o });

test("the white days: the evenings before the 13th, 14th and 15th, and a Monday or Thursday that is one is reminded once", () => {
  // 13–15 Rajab 1448: Tue 22 – Thu 24 December 2026
  assert.deepEqual(daysWith(fast(["white"]), "fasting-sunnah", { y: 2026, m: 12, d: 15 }, 15), ["2026-12-21", "2026-12-22", "2026-12-23"]);
  const both = fast(["monthu", "white"]);
  const dec = days({ y: 2026, m: 12, d: 15 }, 15).flatMap((d) => of(both, "fasting-sunnah", d));
  assert.deepEqual(
    dec.map((o) => [o.day, o.occasion]),
    [["2026-12-16", "monthu"], ["2026-12-20", "monthu"], ["2026-12-21", "white"], ["2026-12-22", "white"], ["2026-12-23", "white"], ["2026-12-27", "monthu"]],
  );
  assert.deepEqual(dec.find((o) => o.day === "2026-12-23")!.hijri, { day: 15, month: 7, year: 1448 });
  assert.equal(hhmmIn(dec[0].at, dhaka.tz), "21:00");
});

test("Arafah, Ashura and the six of Shawwal on their own Hijri dates", () => {
  // 9 Dhul-Hijjah 1448 is Sat 15 May 2027
  assert.deepEqual(daysWith(fast(["arafah"]), "fasting-sunnah", { y: 2027, m: 5, d: 1 }, 30), ["2027-05-14"]);
  assert.deepEqual(daysWith(fast(["arafah"], { hijriAdjust: -1 }), "fasting-sunnah", { y: 2027, m: 5, d: 1 }, 30), ["2027-05-15"]);
  // 9 and 10 Muharram 1449: Mon 14 and Tue 15 June 2027; the Sunday is also a Monday fast's eve
  assert.deepEqual(daysWith(fast(["ashura"]), "fasting-sunnah", { y: 2027, m: 6, d: 1 }, 30), ["2027-06-13", "2027-06-14"]);
  const ashura = of(fast(["monthu", "ashura"]), "fasting-sunnah", { y: 2027, m: 6, d: 13 });
  assert.deepEqual(ashura.map((o) => [o.occasion, o.hijri?.day]), [["ashura", 9]]);
  // the six of Shawwal: once a week through the month, the eves of 3, 10, 17 and 24 Shawwal 1448 (Tue 9 March
  // is 1 Shawwal): never Eid's eve, nor Eid evening, so a calendar a day off from the announced Eid can't
  // remind of a fast on Eid
  assert.deepEqual(daysWith(fast(["shawwal"]), "fasting-sunnah", { y: 2027, m: 3, d: 1 }, 40), ["2027-03-10", "2027-03-17", "2027-03-24", "2027-03-31"]);
  for (const adjust of [-1, 0, 1]) {
    const first = of(fast(["shawwal"], { hijriAdjust: adjust }), "fasting-sunnah", addDays({ y: 2027, m: 3, d: 9 }, -adjust + 1));
    assert.deepEqual(first.map((o) => [o.hijri?.month, o.hijri?.day]), [[10, 3]], `adjust ${adjust}`);
  }
  // a time before Fajr (about 3:50 in May) reminds on the fast's own morning
  const dawn = of(fast(["arafah"], { times: { "fasting-sunnah": "03:00" } }), "fasting-sunnah", { y: 2027, m: 5, d: 15 });
  assert.equal(dawn.length, 1);
  assert.equal(hhmmIn(dawn[0].at, dhaka.tz), "03:00");
  assert.equal(of(fast(["arafah"], { times: { "fasting-sunnah": "03:00" } }), "fasting-sunnah", { y: 2027, m: 5, d: 14 }).length, 0);
});

test("no fast reminder for a day in Ramadan, on the Eids or the days of tashriq, whatever the kind", () => {
  const all = (adjust: number, time?: string) => fast([...FAST_KINDS], { hijriAdjust: adjust, times: time ? { "fasting-sunnah": time } : {} });
  // 13 Dhul-Hijjah 1448 (Wed 19 May 2027) is a white day and a day of tashriq: nothing the evening before
  assert.equal(of(fast(["white"]), "fasting-sunnah", { y: 2027, m: 5, d: 18 }).length, 0);
  assert.equal(of(fast(["white"]), "fasting-sunnah", { y: 2027, m: 5, d: 19 }).length, 1, "the 14th is a white day");
  // the white days of Ramadan (13 Ramadan 1448 is 20 February 2027)
  assert.equal(of(fast(["white"]), "fasting-sunnah", { y: 2027, m: 2, d: 19 }).length, 0);
  for (const adjust of [0, -1]) {
    for (const time of [undefined, "04:00"]) {
      const settings = all(adjust, time);
      const seen = new Set<string>();
      for (const d of days({ y: 2026, m: 12, d: 1 }, 365 * 4)) {
        for (const o of of(settings, "fasting-sunnah", d)) {
          const h = o.hijri!;
          const where = `${adjust} ${time ?? "21:00"} ${ymdKey(d)} → ${h.day}/${h.month}`;
          assert.ok(h.month !== 9, `${where}: Ramadan`);
          assert.ok(!(h.month === 10 && h.day === 1), `${where}: Eid al-Fitr`);
          assert.ok(!(h.month === 12 && h.day >= 10 && h.day <= 13), `${where}: Eid al-Adha or tashriq`);
          const key = `${h.year}-${h.month}-${h.day}`;
          assert.ok(!seen.has(key), `${where}: that fast is reminded twice`);
          seen.add(key);
        }
      }
      assert.ok(seen.size > 300, `${adjust} ${time}: ${seen.size} fasts`);
    }
  }
});

test("a time near dawn reminds every chosen fast exactly once, also on the spring day it covers two", () => {
  // as dawn comes earlier day by day, one day's time can be before its own sehri end and not before
  // the next day's: that day reminds of both fasts (white days follow each other), each in its own slot
  const white = fast(["white"], { times: { "fasting-sunnah": "04:44" } });
  const both = of(white, "fasting-sunnah", { y: 2027, m: 3, d: 22 }); // 14 Shawwal: sehri ends 04:45, tomorrow 04:44
  assert.deepEqual(both.map((o) => o.hijri!.day), [14, 15]);
  assert.equal(new Set(both.map((o) => o.slot)).size, 2);
  assert.equal(of(white, "fasting-sunnah", { y: 2027, m: 3, d: 23 }).length, 0, "the 15th: already reminded");
  // the plan the phone gets keeps both (one id each)
  const plan = buildPlan({ settings: white, tracks: {}, overlay: true, recite: false, speak: false }, lib, new Date("2027-03-21T18:00:00Z"));
  assert.equal(plan.reminders.filter((r) => r.at === both[0].at.getTime()).length, 2);
  // every chosen fast, over two years, with times across the year's range of dawn
  for (const adjust of [0, -1]) {
    for (const time of ["03:40", "03:55", "04:10", "04:25", "04:40", "04:55", "05:10", "05:25"]) {
      const settings = fast([...FAST_KINDS], { hijriAdjust: adjust, times: { "fasting-sunnah": time } });
      const seen = new Map<string, number>();
      const from = { y: 2027, m: 1, d: 1 };
      for (const d of days(addDays(from, -1), 732)) {
        for (const o of of(settings, "fasting-sunnah", d)) {
          const key = `${o.hijri!.year}-${o.hijri!.month}-${o.hijri!.day}`;
          seen.set(key, (seen.get(key) ?? 0) + 1);
        }
      }
      for (const d of days(from, 730)) {
        const f = fastOn(settings, d);
        if (!f) continue;
        const key = `${f.hijri.year}-${f.hijri.month}-${f.hijri.day}`;
        assert.equal(seen.get(key), 1, `${adjust} ${time} ${ymdKey(d)} (${f.occasion} ${f.hijri.day}/${f.hijri.month})`);
      }
    }
  }
});

test("a time between sehri's end and Fajr is no sehri alarm: that fast is reminded the day before", () => {
  // Arafah 1448 is Sat 15 May 2027; with a mosque's Fajr 10 minutes after the calculation, sehri still ends at 03:53
  const arafah = (o: Partial<Settings>) => fast(["arafah"], o);
  const day = { y: 2027, m: 5, d: 15 };
  for (const o of [{ adjust: { fajr: 10 } }, { timeSource: "ifb" as const }]) {
    const t = dayTimes(timeSettings(s(o), dhaka), day);
    assert.ok(t.sehri < t.fajr, JSON.stringify(o));
    const mid = hhmmIn(new Date((t.sehri.getTime() + t.fajr.getTime()) / 2 + 30_000), dhaka.tz);
    const settings = arafah({ ...o, times: { "fasting-sunnah": mid } });
    const on = (d: YMD) => of(settings, "fasting-sunnah", d);
    assert.equal(on(day).length, 0, `${JSON.stringify(o)} ${mid}: not after sehri has ended`);
    assert.deepEqual(on(addDays(day, -1)).map((x) => x.hijri!.day), [9], `${JSON.stringify(o)} ${mid}: the day before`);
  }
});

test("fastSehriAhead: the evening before a chosen fast and its night, when its sehri ends", () => {
  const settings = fast(["arafah"], { timeSource: "ifb" });
  const t = dayTimes(timeSettings(settings, dhaka), { y: 2027, m: 5, d: 15 });
  const at = (iso: string) => fastSehriAhead(settings, new Date(iso));
  // the evening of 14 May (Dhaka 19:30), then 02:00 on the 15th: Arafah's sehri, the district's earliest Fajr
  for (const iso of ["2027-05-14T13:30:00Z", "2027-05-14T20:00:00Z"]) {
    const f = at(iso)!;
    assert.deepEqual([ymdKey(f.ymd), f.occasion, f.sehri.getTime()], ["2027-05-15", "arafah", t.sehri.getTime()], iso);
    assert.ok(f.sehri < t.fajr);
  }
  assert.equal(at("2027-05-14T06:00:00Z"), null, "midday before: not yet");
  assert.equal(at("2027-05-15T06:00:00Z"), null, "the fast is under way");
  assert.equal(fastSehriAhead({ ...settings, deeds: [] }, new Date("2027-05-14T13:30:00Z")), null, "only for the deed's fasts");
  assert.equal(fastSehriAhead(fast(["monthu"]), new Date("2027-05-14T13:30:00Z")), null, "a Saturday isn't Monday or Thursday");
  // none in Ramadan (the Ramadan card has its sehri)
  assert.equal(fastSehriAhead(fast([...FAST_KINDS]), new Date("2027-02-21T14:00:00Z")), null);
});

test("fastOn: the kind a day is, by the user's choice", () => {
  assert.equal(fastOn(fast(["monthu"]), { y: 2027, m: 5, d: 15 }), null, "Arafah is a Saturday, not chosen");
  assert.equal(fastOn(fast(["monthu", "arafah"]), { y: 2027, m: 5, d: 15 })?.occasion, "arafah");
  assert.equal(fastOn(fast(["monthu", "white"]), { y: 2026, m: 12, d: 24 })?.occasion, "white", "a Thursday that is the 15th");
  assert.equal(fastOn(fast(["monthu"]), { y: 2026, m: 12, d: 24 })?.occasion, "monthu");
  assert.equal(weekday({ y: 2026, m: 12, d: 24 }), 4);
});

/* ───────────── an occasion's passages ───────────── */

const tagged = (deedId: string, occ: string) => new Set(lib.deeds[deedId].filter((p) => p.occasions?.includes(occ as never)).map((p) => p.ref));

test("each occasion has passages of its own, about it, and only its reminders bring them", () => {
  for (const d of DEEDS) {
    for (const occ of d.occasions ?? []) assert.ok(tagged(d.id, occ).size > 0, `${d.id} ${occ}`);
    if (!d.occasions) assert.ok(lib.deeds[d.id].every((p) => !p.occasions?.length), `${d.id} has tags but no occasions`);
  }
  assert.deepEqual([...tagged("ramadan", "qadr")].sort(), ["bukhari:2017", "q:97:1-3", "tirmidhi:3513"]);
  assert.ok(tagged("fasting-sunnah", "arafah").has("ibnmajah:1730"));
  assert.ok(tagged("fasting-sunnah", "shawwal").has("muslim:1164a"));
  assert.ok(!lib.deeds.ramadan.some((p) => p.ref === "muslim:1164a"), "the Shawwal narration moved to the fasting deed");
  for (const tone of ["warning", "virtue", "both"] as const) {
    const settings = fast([...FAST_KINDS], { tone });
    for (const d of days({ y: 2026, m: 12, d: 1 }, 400)) {
      const occ = occurrencesOn(settings, d);
      passagesForDay(occ, lib.deeds, tone, d).forEach((p, i) => {
        const o = occ[i];
        assert.ok(p, `${ymdKey(d)}: no passage`);
        if (o.occasion && o.occasion !== "monthu") assert.ok(p!.occasions?.includes(o.occasion), `${tone} ${ymdKey(d)} ${o.occasion}: ${p!.ref}`);
        else assert.ok(!p!.occasions?.length, `${tone} ${ymdKey(d)} Monday/Thursday: ${p!.ref} is tagged ${p!.occasions}`);
      });
    }
  }
});

test("an occasion's passages come in turn on its own calendar", () => {
  // counted on the occasion's own calendar, as the main rotation counts a deed's: a white day with no
  // reminder (in Ramadan, or the 13th of Dhul-Hijjah) still counts, so nothing comes back sooner in real time
  const settings = fast(["white"], { tone: "both" });
  const n = tagged("fasting-sunnah", "white").size;
  const last = new Map<string, number>();
  let count = 0;
  for (const d of days({ y: 2026, m: 12, d: 1 }, 400)) {
    const occ = of(settings, "fasting-sunnah", d);
    passagesForDay(occ, lib.deeds, settings.tone, d).forEach((p, i) => {
      const step = occasionStep("white", occ[i].hijri!);
      const prev = last.get(p!.ref);
      assert.ok(prev === undefined || step - prev >= n, `${ymdKey(d)}: ${p!.ref} back after ${step - (prev ?? 0)} white days`);
      last.set(p!.ref, step);
      count++;
    });
  }
  assert.ok(count > 25 && last.size === n, `${count} reminders, ${last.size} passages`);
  // the two Ashura eves: the 9th's brings the narration about the ninth, the 10th's the one about Ashura
  const ashura = fast(["ashura"], { tone: "both" });
  const pick = (d: YMD, settings = ashura) => passagesForDay(of(settings, "fasting-sunnah", d), lib.deeds, settings.tone, d)[0]!.ref;
  assert.equal(pick({ y: 2027, m: 6, d: 13 }), "muslim:1134a");
  assert.equal(pick({ y: 2027, m: 6, d: 14 }), "ibnmajah:1738");
  // warnings chosen: Ashura has none, so its virtue, both evenings; never the guidance (the tone setting's promise)
  const warned = fast(["ashura"], { tone: "warning" });
  assert.equal(pick({ y: 2027, m: 6, d: 13 }, warned), "ibnmajah:1738");
  assert.equal(pick({ y: 2027, m: 6, d: 14 }, warned), "ibnmajah:1738");
  // steps: one apart from one reminder to the next
  assert.equal(occasionStep("white", { year: 1448, month: 7, day: 15 }) + 1, occasionStep("white", { year: 1448, month: 8, day: 13 }));
  assert.equal(occasionStep("qadr", { year: 1448, month: 9, day: 29 }) + 1, occasionStep("qadr", { year: 1449, month: 9, day: 21 }));
});

test("passage picks outside the day's plan keep to the occasion too", () => {
  const list = lib.deeds["fasting-sunnah"];
  assert.ok(eligiblePassages(list, "virtue").every((p) => !p.occasions?.length));
  assert.ok(eligiblePassages(list, "virtue", undefined, "arafah").every((p) => p.occasions?.includes("arafah")));
  assert.ok(pickPassage(list, "warning", undefined, 7, "shawwal").occasions?.includes("shawwal"));
  assert.ok(!rotationOrder("ramadan", lib.deeds.ramadan, "both", ["fajr"]).some((p) => p.occasions?.length), "sehri never brings a night's passage");
  // the reminder page's "more about this deed"
  const arafah = list.find((p) => p.ref === "ibnmajah:1730")!;
  const monday = list.find((p) => p.ref === "muslim:1162b")!;
  for (let seed = 0; seed < 20; seed++) {
    assert.ok(!pickAnother(list, monday, seed)?.occasions?.length);
    const more = pickAnother(lib.deeds.ramadan, lib.deeds.ramadan.find((p) => p.ref === "bukhari:2017")!, seed, undefined, "qadr");
    assert.ok(more?.occasions?.includes("qadr"), more?.ref);
  }
  assert.equal(pickAnother(list, arafah, 0, undefined, "arafah"), null, "Arafah has one passage");
});

/* ───────────── Ramadan nights ───────────── */

const ramadan = (o: Partial<Settings> = {}) => s({ deeds: ["ramadan"], ...o });
const nights = (settings: Settings, occasion: string, from: YMD, n: number) =>
  days(from, n).flatMap((d) => of(settings, "ramadan", d).filter((o) => o.occasion === occasion));

test("tarawih: every night of Ramadan, from the evening before the first day to the one before the last, never the night before Eid", () => {
  for (const [adjust, first, last] of [
    [0, "2027-02-07", "2027-03-07"],
    [-1, "2027-02-08", "2027-03-08"],
  ] as const) {
    const t = nights(ramadan({ tarawih: "20:30", hijriAdjust: adjust }), "tarawih", { y: 2027, m: 1, d: 25 }, 60);
    assert.equal(t[0].day, first, `${adjust}: first night`);
    assert.equal(t[t.length - 1].day, last, `${adjust}: last night`);
    assert.equal(t.length, 29, `${adjust}: Ramadan 1448 has 29 nights`);
    assert.deepEqual(t.map((o) => o.hijri!.day), Array.from({ length: 29 }, (_, i) => i + 1));
    assert.ok(t.every((o) => hhmmIn(o.at, dhaka.tz) === "20:30" && reminderTitle(o) === "তারাবিহর সময়"));
  }
  // a time after midnight belongs to the night that began the evening before
  const late = nights(ramadan({ tarawih: "00:30" }), "tarawih", { y: 2027, m: 1, d: 25 }, 60);
  assert.equal(late[0].day, "2027-02-08");
  assert.equal(late[late.length - 1].day, "2027-03-08");
  assert.equal(late.length, 29);
  // off unless set; and only with the Ramadan deed
  assert.equal(nights(ramadan(), "tarawih", { y: 2027, m: 1, d: 25 }, 60).length, 0);
  assert.equal(nights(s({ deeds: ["salah"], tarawih: "20:30" }), "tarawih", { y: 2027, m: 1, d: 25 }, 60).length, 0);
});

test("the odd nights of the last ten: after Maghrib on the evenings that begin them, on unless turned off", () => {
  const q = nights(ramadan(), "qadr", { y: 2027, m: 1, d: 25 }, 60);
  assert.deepEqual(q.map((o) => o.day), ["2027-02-27", "2027-03-01", "2027-03-03", "2027-03-05", "2027-03-07"]);
  assert.deepEqual(q.map(reminderTitle), ["২১তম রাত শুরু হচ্ছে", "২৩তম রাত শুরু হচ্ছে", "২৫তম রাত শুরু হচ্ছে", "২৭তম রাত শুরু হচ্ছে", "২৯তম রাত শুরু হচ্ছে"]);
  for (const o of q) {
    const ymd = { y: +o.day.slice(0, 4), m: +o.day.slice(5, 7), d: +o.day.slice(8) };
    assert.equal(o.at.getTime(), dayTimes(ts, ymd).maghrib.getTime() + ODD_NIGHT_AFTER_MAGHRIB_MIN * MIN);
  }
  // with the usual Bangladeshi adjustment, a day later
  assert.equal(nights(ramadan({ hijriAdjust: -1 }), "qadr", { y: 2027, m: 1, d: 25 }, 60)[0].day, "2027-02-28");
  assert.equal(nights(ramadan({ oddNights: false }), "qadr", { y: 2027, m: 1, d: 25 }, 60).length, 0);
  // their passages: one of the three in turn; warnings chosen, the one virtue each night (there is no warning
  // among them, and the tone setting promises virtues, not guidance, where warnings are few)
  for (const tone of ["warning", "virtue", "both"] as const) {
    const settings = ramadan({ tone });
    const refs = days({ y: 2027, m: 2, d: 26 }, 12).flatMap((d) => {
      const occ = occurrencesOn(settings, d);
      return passagesForDay(occ, lib.deeds, tone, d).filter((_, i) => occ[i].occasion === "qadr").map((p) => p!.ref);
    });
    assert.equal(refs.length, 5);
    if (tone === "warning") assert.deepEqual([...new Set(refs)], ["q:97:1-3"], refs.join());
    else assert.equal(new Set(refs.slice(0, 3)).size, 3, `${tone}: ${refs}`);
    assert.ok(refs.every((r) => tagged("ramadan", "qadr").has(r)));
  }
});

test("warnings chosen: an occasion with no warnings brings its virtues, never its guidance", () => {
  const settings = s({ deeds: ["fasting-sunnah", "ramadan"], fasts: [...FAST_KINDS], tarawih: "20:30", tone: "warning" });
  let count = 0;
  for (const d of days({ y: 2026, m: 12, d: 1 }, 400)) {
    const occ = occurrencesOn(settings, d);
    passagesForDay(occ, lib.deeds, "warning", d).forEach((p, i) => {
      if (!occ[i].occasion || occ[i].occasion === "monthu") return;
      count++;
      assert.ok(p && (p.tone === "warning" || p.tone === "virtue"), `${ymdKey(d)} ${occ[i].occasion}: ${p?.ref} (${p?.tone})`);
    });
  }
  assert.ok(count > 60, `${count} occasion reminders`);
  // virtues chosen: guidance may join them (never warnings), as for a whole deed
  const virtue = days({ y: 2027, m: 2, d: 26 }, 12).flatMap((d) => {
    const occ = occurrencesOn(ramadan({ tone: "virtue" }), d);
    return passagesForDay(occ, lib.deeds, "virtue", d).filter((_, i) => occ[i].occasion === "qadr").map((p) => p!.tone);
  });
  assert.ok(virtue.includes("guidance") && !virtue.includes("warning"));
});

test("a Ramadan evening's reminders each have their own slot, title and link", () => {
  const settings = ramadan({ tarawih: "20:30", deeds: ["ramadan", "salah"] });
  const day = { y: 2027, m: 3, d: 5 }; // 26 Ramadan: sehri; the evening begins the 27th night
  const occ = of(settings, "ramadan", day);
  assert.deepEqual(occ.map(reminderTitle), ["সাহরির সময়", "২৭তম রাত শুরু হচ্ছে", "তারাবিহর সময়"]);
  assert.equal(new Set(occ.map((o) => o.slot)).size, 3);
  assert.equal(occ[0].slot, "2027-03-05|ramadan|fajr|main", "sehri keeps the slot it had");
  assert.match(reminderUrl(occ[1], "q:97:1-3"), /[?&]o=qadr&n=27$/);
  // the plan the phone gets: one id each
  const plan = buildPlan({ settings, tracks: {}, overlay: true, recite: false, speak: false }, lib, new Date("2027-03-04T18:00:00Z")); // midnight in Dhaka
  const evening = plan.reminders.filter((r) => r.deed === DEED_BY_ID.ramadan.title && ymdKey(ymdIn(new Date(r.at), dhaka.tz)) === "2027-03-05");
  assert.deepEqual(evening.map((r) => r.title), ["সাহরির সময়", "২৭তম রাত শুরু হচ্ছে", "তারাবিহর সময়"]);
  assert.equal(new Set(plan.reminders.map((r) => r.id)).size, plan.reminders.length);
  assert.ok(evening[1].url.includes("o=qadr") && tagged("ramadan", "qadr").has(new URLSearchParams(evening[1].url.split("?")[1]).get("ref")!));
});

test("every deed and choice at once, for a year: each day's reminders have their own slots and real times", () => {
  const settings = s({
    deeds: DEEDS.map((d) => d.id),
    fasts: [...FAST_KINDS],
    tarawih: "21:15",
    times: { "fasting-sunnah": "04:44" },
    jamaat: { fajr: "05:30", dhuhr: "13:15", asr: "16:00", maghrib: "17:20", isha: "20:00", jumuah: "13:30" },
    adjust: { fajr: 2, asr: 5, isha: 10, sunrise: -1 },
    timeSource: "ifb",
    hijriAdjust: -1,
  });
  for (const d of days({ y: 2027, m: 1, d: 1 }, 365)) {
    const occ = occurrencesOn(settings, d);
    assert.equal(new Set(occ.map((o) => o.slot)).size, occ.length, ymdKey(d));
    for (const o of occ) assert.ok(!Number.isNaN(o.at.getTime()), o.slot);
    const picked = passagesForDay(occ, lib.deeds, settings.tone, d);
    picked.forEach((p, i) => assert.ok(p, `${occ[i].slot}: no passage`));
  }
});

test("ramadanNightOf: the Ramadan night that begins on a day's evening", () => {
  assert.equal(ramadanNightOf({ y: 2027, m: 2, d: 6 }, dhaka.tz, 0), null);
  assert.equal(ramadanNightOf({ y: 2027, m: 2, d: 7 }, dhaka.tz, 0), 1, "the evening before 1 Ramadan");
  assert.equal(ramadanNightOf({ y: 2027, m: 3, d: 5 }, dhaka.tz, 0), 27);
  assert.equal(ramadanNightOf({ y: 2027, m: 3, d: 7 }, dhaka.tz, 0), 29);
  assert.equal(ramadanNightOf({ y: 2027, m: 3, d: 8 }, dhaka.tz, 0), null, "the night before Eid");
  assert.equal(ramadanNightOf({ y: 2027, m: 3, d: 8 }, dhaka.tz, -1), 29);
  assert.deepEqual(hijriOfNight({ y: 2027, m: 2, d: 7 }, dhaka.tz, 0), hijriOfDay({ y: 2027, m: 2, d: 8 }, dhaka.tz, 0));
});

/* ───────────── the mosque's times ───────────── */

test("jamaah: before the mosque's jamaat where one is set, never before the prayer's time", () => {
  const day = { y: 2026, m: 12, d: 2 };
  const t = dayTimes(ts, day);
  const at = (jamaat: Settings["jamaat"], prayer: string) =>
    of(s({ deeds: ["jamaah"], jamaat }), "jamaah", day).find((o) => o.prayer === prayer)!.at.getTime();
  assert.equal(at({}, "dhuhr"), t.dhuhr.getTime() + 5 * MIN, "unset: five minutes after the time begins");
  assert.equal(at({ dhuhr: "13:15" }, "dhuhr"), zonedTime(day, "13:15", dhaka.tz).getTime() - JAMAAT_LEAD_MIN * MIN);
  assert.equal(at({ dhuhr: "13:15" }, "asr"), t.asr.getTime() + 5 * MIN, "another prayer keeps its own");
  // a jamaat right at the adhan, or one set before it: at the prayer's time
  assert.equal(at({ maghrib: hhmmIn(t.maghrib, dhaka.tz) }, "maghrib"), t.maghrib.getTime());
  assert.equal(at({ fajr: "04:00" }, "fajr"), t.fajr.getTime());
  // an Isha jamaat set after midnight is that night's
  assert.equal(at({ isha: "00:15" }, "isha"), zonedTime(addDays(day, 1), "00:15", dhaka.tz).getTime() - JAMAAT_LEAD_MIN * MIN);
});

test("jamaah on a Friday: for Jumu'ah, not the weekday Dhuhr jamaat", () => {
  const fri = { y: 2026, m: 12, d: 4 };
  const t = dayTimes(ts, fri);
  const dhuhr = (o: Partial<Settings>) => occurrencesOn(s({ prayers: { jamaah: ["dhuhr"] }, ...o }), fri).filter((x) => x.deedId === "jamaah");
  // only the weekday jamaat set: as before it existed, five minutes after Dhuhr begins, well before Jumu'ah
  assert.deepEqual(dhuhr({ deeds: ["jamaah"], jamaat: { dhuhr: "13:30" } }).map((o) => o.at.getTime()), [t.dhuhr.getTime() + 5 * MIN]);
  // Jumu'ah's time set: JUMUAH_LEAD_MIN before it, never before Dhuhr begins
  assert.deepEqual(dhuhr({ deeds: ["jamaah"], jamaat: { dhuhr: "13:30", jumuah: "13:15" } }).map((o) => o.at.getTime()), [
    Math.max(t.dhuhr.getTime(), zonedTime(fri, "13:15", dhaka.tz).getTime() - JUMUAH_LEAD_MIN * MIN),
  ]);
  assert.deepEqual(dhuhr({ deeds: ["jamaah"], jamaat: { jumuah: "14:00" } }).map((o) => hhmmIn(o.at, dhaka.tz)), ["12:30"]);
  // with the Jumu'ah deed, whose reminder comes then anyway, none
  const withJumuah = dhuhr({ deeds: ["jamaah", "jumuah"], jamaat: { dhuhr: "13:30", jumuah: "13:15" } });
  assert.equal(withJumuah.length, 0);
  // a Thursday keeps the weekday jamaat
  const thu = { y: 2026, m: 12, d: 3 };
  const [o] = occurrencesOn(s({ deeds: ["jamaah", "jumuah"], prayers: { jamaah: ["dhuhr"] }, jamaat: { dhuhr: "13:30", jumuah: "13:15" } }), thu);
  assert.equal(hhmmIn(o.at, dhaka.tz), "13:15");
  // its title on a Friday names Jumu'ah, and its page says the same
  const [friday] = dhuhr({ deeds: ["jamaah"], jamaat: { jumuah: "14:00" } });
  assert.equal(reminderTitle(friday), "মসজিদে জুমার নামাজ");
  assert.equal(reminderTitle(o), "মসজিদে যোহরের জামাত");
  assert.equal(reminderTitle({ deedId: "jamaah", prayer: "dhuhr", kind: "main" }), "মসজিদে যোহরের জামাত", "a sample, without a day");
});

test("Jumu'ah: ninety minutes before Friday's jamaat when set, else two hours before Dhuhr", () => {
  const fri = { y: 2026, m: 12, d: 4 };
  const at = (jamaat: Settings["jamaat"]) => of(s({ deeds: ["jumuah"], jamaat }), "jumuah", fri)[0].at.getTime();
  assert.equal(at({}), dayTimes(ts, fri).dhuhr.getTime() - 120 * MIN);
  assert.equal(at({ jumuah: "13:30" }), zonedTime(fri, "13:30", dhaka.tz).getTime() - JUMUAH_LEAD_MIN * MIN);
  assert.equal(of(s({ deeds: ["jumuah"], jamaat: { jumuah: "13:30" } }), "jumuah", { y: 2026, m: 12, d: 3 }).length, 0, "Fridays only");
});

test("sehri: the user's minutes before sehri ends", () => {
  const day = { y: 2027, m: 2, d: 20 };
  const t = dayTimes(ts, day);
  const end = (t as { sehri?: Date }).sehri ?? t.fajr;
  const at = (lead?: number) => of(ramadan(lead === undefined ? {} : { sehriLead: lead }), "ramadan", day).find((o) => o.prayer === "fajr")!.at.getTime();
  assert.equal(at(), end.getTime() - 45 * MIN);
  assert.equal(at(90), end.getTime() - 90 * MIN);
});

/* ───────────── titles, links, samples, lines ───────────── */

test("titles say which fast or night, and a link carries it to its page", () => {
  const t = (o: Partial<Occurrence> & { deedId: string }) => reminderTitle({ kind: "main", ...o });
  assert.equal(t({ deedId: "fasting-sunnah", occasion: "arafah" }), "আরাফার দিনের রোজা");
  assert.equal(t({ deedId: "fasting-sunnah", occasion: "white" }), "আইয়ামে বীযের রোজা");
  assert.equal(t({ deedId: "fasting-sunnah", occasion: "shawwal" }), "শাওয়ালের ছয় রোজা");
  assert.equal(t({ deedId: "fasting-sunnah", occasion: "monthu" }), "সোম ও বৃহস্পতিবারের রোজা");
  assert.equal(t({ deedId: "fasting-sunnah", occasion: "ashura", hijri: { day: 9, month: 1, year: 1449 } }), "আশুরার রোজা (৯ মুহাররম)");
  assert.equal(t({ deedId: "fasting-sunnah" }), DEED_BY_ID["fasting-sunnah"].title, "a sample names no fast");
  assert.equal(t({ deedId: "ramadan", prayer: "fajr" }), "সাহরির সময়");
  assert.equal(t({ deedId: "ramadan" }), DEED_BY_ID.ramadan.title);
  assert.equal(t({ deedId: "zakat" }), DEED_BY_ID.zakat.title);
  // never calls a night the Night of Qadr
  for (const n of [21, 23, 25, 27, 29]) assert.doesNotMatch(t({ deedId: "ramadan", occasion: "qadr", hijri: { day: n, month: 9, year: 1448 } }), /কদর/);
  // the link and back
  const url = reminderUrl({ deedId: "fasting-sunnah", kind: "main", occasion: "ashura", hijri: { day: 10 } }, "ibnmajah:1738");
  const q = new URLSearchParams(url.split("?")[1]);
  assert.deepEqual(linkOccasion(q.get("o"), q.get("n")), { occasion: "ashura", hijri: { day: 10 } });
  assert.equal(reminderTitle({ deedId: "fasting-sunnah", kind: "main", ...linkOccasion(q.get("o"), q.get("n")) }), "আশুরার রোজা (১০ মুহাররম)");
  for (const [o, n] of [["constructor", "1"], ["__proto__", null], ["qadr", "99"], ["qadr", "x"], [null, "27"]] as const) {
    const got = linkOccasion(o, n);
    assert.ok(!got.hijri || (got.hijri.day >= 1 && got.hijri.day <= 30), `${o} ${n}`);
    if (o !== "qadr") assert.deepEqual(got, {}, `${o} ${n}`);
  }
  assert.equal(reminderUrl({ deedId: "quran", kind: "main" }, "q:2:2").includes("o="), false);
});

test("a sample reminder never brings an occasion's passage", () => {
  for (let day = 0; day < 40; day++) {
    const now = new Date(Date.UTC(2026, 11, 1 + day, 4));
    for (const deeds of [["fasting-sunnah"], ["ramadan"]]) {
      const r = testReminder({ settings: s({ deeds, tone: "both" }), tracks: {}, overlay: true, recite: false, speak: false }, lib, now)!;
      const ref = new URLSearchParams(r.url.split("?")[1]).get("ref")!;
      const p = lib.deeds[deeds[0]].find((x) => x.ref === ref) as LibraryPassage;
      assert.ok(p && !p.occasions?.length, `${deeds} ${ref}`);
    }
  }
});

test("the deed picker's lines say what the user's choices make of a deed", () => {
  const z = DEED_BY_ID.zakat;
  assert.equal(deedWhen(z, {}, { zakatDate: { month: 12, day: 30 } }), "প্রতি বছর ৩০ জিলহজ, সকাল ১০:০০");
  const f = DEED_BY_ID["fasting-sunnah"];
  assert.equal(deedWhen(f, {}, { fasts: ["monthu", "white", "arafah"] }), "সোম ও বৃহস্পতিবার, আইয়ামে বীয ও আরাফা: রোজার আগে, রাত ৯:০০");
  const r = DEED_BY_ID.ramadan;
  assert.equal(deedWhen(r, {}, { sehriLead: 45, oddNights: true, tarawih: null }), "রমজানে সাহরি শেষের ৪৫ মিনিট আগে ও শেষ দশকের বেজোড় রাতে");
  assert.equal(deedWhen(r, {}, { sehriLead: 60, oddNights: false, tarawih: "20:30" }), "রমজানে সাহরি শেষের ৬০ মিনিট আগে ও তারাবিহর জন্য রাত ৮:৩০");
  assert.equal(deedWhen(r, {}), r.blurb);
  const j = DEED_BY_ID.jamaah;
  assert.equal(deedWhen(j, {}, { jamaat: {} }), j.blurb);
  assert.equal(deedWhen(j, {}, { jamaat: { fajr: "05:30", dhuhr: "13:15", asr: "16:00", maghrib: "17:20", isha: "19:30" } }), "জামাতের ১৫ মিনিট আগে");
  assert.equal(deedWhen(j, {}, { jamaat: { dhuhr: "13:15" } }), "জামাতের ১৫ মিনিট আগে (সময় না দিলে ওয়াক্ত শুরুর ৫ মিনিট পর)");
  assert.equal(deedWhen(j, {}), "ওয়াক্ত শুরুর ৫ মিনিট পর মসজিদে যাওয়ার রিমাইন্ডার");
  assert.equal(deedWhen(j, {}, { jamaat: { dhuhr: "13:15" }, prayers: { jamaah: ["dhuhr"] } }), "জামাতের ১৫ মিনিট আগে");
  assert.equal(deedWhen(DEED_BY_ID.jumuah, {}, { jamaat: { jumuah: "13:30" } }), "শুক্রবার জামাতের ৯০ মিনিট আগে");
  assert.equal(deedWhen(DEED_BY_ID.jumuah, {}, { jamaat: {} }), DEED_BY_ID.jumuah.blurb);
});
