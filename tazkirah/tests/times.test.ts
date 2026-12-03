import { test } from "node:test";
import assert from "node:assert/strict";
import { PLACES } from "@/content/places";
import { DEEDS } from "@/content/deeds";
import { DISTRICT_DATA } from "@/content/districts";
import { Coordinates, Madhab, PrayerTimes, Rounding } from "adhan";
import { adjustOf, dayTimes, districtSource, methodOf, prayerEnds, timeSettings, TIME_KEYS, type TimeSettings } from "@/lib/prayer";
import { allDistricts, decodePolyline, districtAt, districtByLabel, districtOf } from "@/lib/district";
import { occurrencesOn } from "@/lib/schedule";
import { eidAhead, ramadanCard, ramadanDays, ramadanStart } from "@/lib/ramadan";
import { DEFAULT_SETTINGS, sanitizeSettings, type Place, type Settings } from "@/lib/settings";
import { addDays, adhanDate, ymdKey, type YMD } from "@/lib/time";
import { adjustLine, jamaatInWaqt, pointLine, signedBn, sourceLine } from "@/components/area-settings";

const BD = PLACES.filter((p) => p.group === "bd");
const placeOf = (label: string): Place => {
  const p = PLACES.find((x) => x.label === label)!;
  return { lat: p.lat, lng: p.lng, label: p.label, tz: p.tz };
};
const dhaka = placeOf("ঢাকা");
const london = placeOf("লন্ডন");
const s = (patch: Partial<Settings> = {}, place: Place = dhaka): Settings => ({ ...DEFAULT_SETTINGS, place, hijriAdjust: -1, ...patch });
const ts = (patch: Partial<Settings> = {}, place: Place = dhaka): TimeSettings => timeSettings(s(patch, place), place);
const hm = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "numeric", minute: "2-digit", hourCycle: "h23" }).format(d);
const MIN = 60_000;
/** 1 Ramadan 1447 in Bangladesh (19 February 2026), the first day of the Islamic Foundation's 2026 district tables. */
const RAMADAN_2026: YMD = { y: 2026, m: 2, d: 19 };

/* ───────────── the user's own minutes ───────────── */
test("the user's minutes move each time, and the follow-ups with them", () => {
  const day = { y: 2026, m: 12, d: 10 };
  const plain = dayTimes(ts(), day);
  const adjust = { fajr: 2, sunrise: -1, dhuhr: 10, asr: -5, maghrib: 3, isha: 30 };
  const moved = dayTimes(ts({ adjust }), day);
  for (const k of TIME_KEYS) assert.equal(moved[k].getTime() - plain[k].getTime(), adjust[k] * MIN, k);
  // the night's middle and last third are the sun's, not a mosque's
  assert.equal(moved.middleOfNight.getTime(), plain.middleOfNight.getTime());
  assert.equal(moved.lastThird.getTime(), plain.lastThird.getTime());
  // the reminders follow (built from the settings through timeSettings)
  const occ = occurrencesOn(s({ adjust, deeds: ["salah"] }), day);
  const at = (p: string, kind: string) => occ.find((o) => o.prayer === p && o.kind === kind)!.at.getTime();
  assert.equal(at("asr", "main"), moved.asr.getTime());
  // an earlier next time ends a prayer's time sooner
  assert.equal(at("fajr", "followup"), moved.sunrise.getTime() - 20 * MIN);
  assert.equal(prayerEnds(ts({ adjust }), day).dhuhr.getTime(), moved.asr.getTime());
  // a later one doesn't make it last longer: Asr's time still ends at sunset, Maghrib's when Isha begins
  // (each end the exact time rounded down, so at or before the next prayer's start, rounded up)
  assert.equal(at("asr", "followup"), plain.ends.asr.getTime() - 20 * MIN);
  assert.equal(at("maghrib", "followup"), plain.ends.maghrib.getTime() - 20 * MIN);
  assert.ok(plain.ends.asr <= plain.maghrib && plain.ends.maghrib <= plain.isha);
});

test("the user's minutes never make a prayer's time end later than calculated (a mosque's adhan entered by mistake)", () => {
  const day = { y: 2026, m: 12, d: 2 };
  const plain = dayTimes(ts(), day);
  const late = dayTimes(ts({ adjust: { sunrise: 10, asr: 25, maghrib: 6, isha: 30 } }), day);
  assert.deepEqual(late.ends, plain.ends);
  assert.equal(late.asr.getTime(), plain.asr.getTime() + 25 * MIN, "Asr's own reminder moves");
  const occ = occurrencesOn(s({ adjust: { sunrise: 10, asr: 25, isha: 30 }, deeds: ["salah"] }), day);
  for (const o of occ.filter((x) => x.kind === "followup")) {
    assert.equal(o.at.getTime(), plain.ends[o.prayer!].getTime() - 20 * MIN, `${o.prayer}: the calculated end`);
  }
  // with the district method too: never later than its own calculated ends
  const ifb = dayTimes(ts({ timeSource: "ifb" }), day);
  assert.deepEqual(dayTimes(ts({ timeSource: "ifb", adjust: { sunrise: 10, asr: 25, maghrib: 6, isha: 30 } }), day).ends, ifb.ends);
  // earlier minutes end them sooner
  const early = dayTimes(ts({ adjust: { asr: -4, sunrise: -2 } }), day);
  assert.equal(early.ends.dhuhr.getTime(), plain.asr.getTime() - 4 * MIN);
  assert.equal(early.ends.fajr.getTime(), plain.sunrise.getTime() - 2 * MIN);
});

test("the user's minutes never make sehri end later or iftar come earlier", () => {
  const day = addDays(RAMADAN_2026, 4);
  const plain = dayTimes(ts(), day);
  // sehri and iftar are the exact Fajr and Maghrib rounded the safe way: at most a minute from the times shown
  assert.ok(plain.sehri <= plain.fajr && plain.fajr.getTime() - plain.sehri.getTime() <= MIN);
  assert.ok(plain.iftar >= plain.maghrib && plain.iftar.getTime() - plain.maghrib.getTime() <= MIN);
  // a later Fajr (a mosque's adhan) leaves sehri where it was; an earlier one is the user's own precaution
  const late = dayTimes(ts({ adjust: { fajr: 10, maghrib: -4 } }), day);
  assert.equal(late.sehri.getTime(), plain.sehri.getTime());
  assert.equal(late.fajr.getTime(), plain.fajr.getTime() + 10 * MIN);
  assert.equal(late.iftar.getTime(), plain.iftar.getTime());
  assert.equal(late.maghrib.getTime(), plain.maghrib.getTime() - 4 * MIN);
  const early = dayTimes(ts({ adjust: { fajr: -3, maghrib: 2 } }), day);
  assert.equal(early.sehri.getTime(), plain.sehri.getTime() - 3 * MIN);
  assert.equal(early.iftar.getTime(), plain.iftar.getTime() + 2 * MIN);
});

test("the plain calculation's sehri end is never after the exact dawn, nor its iftar before the exact sunset", () => {
  // adhan rounds to the nearest minute: Dhaka's Fajr on 9 Feb 2027 is 05:18:41, shown as 5:19
  const exact = (place: Place, method: string, day: YMD) => {
    const params = methodOf(method).make();
    params.madhab = Madhab.Hanafi;
    params.rounding = Rounding.None;
    return new PrayerTimes(new Coordinates(place.lat, place.lng), adhanDate(day), params);
  };
  let differs = 0;
  for (const label of ["ঢাকা", "সিলেট", "খুলনা", "চট্টগ্রাম"]) {
    const place = placeOf(label);
    for (const method of ["karachi", "dubai"]) {
      for (let i = 0; i < 30; i++) {
        const day = addDays({ y: 2027, m: 2, d: 9 }, i);
        const t = dayTimes(ts({ method }, place), day);
        const e = exact(place, method, day);
        const at = `${label} ${method} ${ymdKey(day)}`;
        assert.ok(t.sehri <= e.fajr && e.fajr.getTime() - t.sehri.getTime() < MIN, `${at}: sehri ${hm(t.sehri)}`);
        assert.ok(t.iftar >= e.maghrib && t.iftar.getTime() - e.maghrib.getTime() < MIN, `${at}: iftar ${hm(t.iftar)}`);
        assert.equal(t.sehri.getTime() % MIN, 0);
        if (t.sehri.getTime() !== t.fajr.getTime() || t.iftar.getTime() !== t.maghrib.getTime()) differs++;
      }
    }
  }
  assert.ok(differs > 0, "the rounding matters on some days");
  assert.equal(hm(dayTimes(ts(), { y: 2027, m: 2, d: 9 }).sehri), "5:18");
});

test("the plain calculation never shows a prayer beginning before its exact time, nor sunrise or a prayer's end after it", () => {
  // adhan's own nearest minute showed Dhaka's Fajr on 9 Feb 2027 (05:18:41) as 5:19 but Glasgow's on 8 March
  // 2027 (04:47:28) as 4:47, before the dawn; the plain calculation now rounds as the district method does
  const exact = (place: Place, method: string, day: YMD) => {
    const params = methodOf(method).make();
    params.madhab = Madhab.Hanafi;
    params.rounding = Rounding.None;
    return new PrayerTimes(new Coordinates(place.lat, place.lng), adhanDate(day), params);
  };
  for (const label of ["ঢাকা", "রাজশাহী", "কক্সবাজার", "রংপুর"]) {
    const place = placeOf(label);
    for (const method of ["karachi", "mwl", "turkey"]) {
      for (let i = 0; i < 41; i++) {
        const day = addDays({ y: 2027, m: 1, d: 1 }, i * 9);
        const t = dayTimes(ts({ method }, place), day);
        const e = exact(place, method, day);
        const at = `${label} ${method} ${ymdKey(day)}`;
        for (const p of ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const) {
          const late = t[p].getTime() - e[p].getTime();
          assert.ok(late >= 0 && late < MIN && t[p].getTime() % MIN === 0, `${at}: ${p} ${hm(t[p])}`);
        }
        const early = e.sunrise.getTime() - t.sunrise.getTime();
        assert.ok(early >= 0 && early < MIN && t.sunrise.getTime() % MIN === 0, `${at}: sunrise ${hm(t.sunrise)}`);
        assert.ok(t.ends.fajr <= e.sunrise && t.ends.dhuhr <= e.asr && t.ends.asr <= e.maghrib && t.ends.maghrib <= e.isha, `${at}: ends`);
        // Isha's (the middle of the night) by the exact Maghrib and the next day's exact Fajr
        const night = exact(place, method, addDays(day, 1)).fajr.getTime() - e.maghrib.getTime();
        const middle = e.maghrib.getTime() + night / 2;
        assert.ok(t.ends.isha.getTime() <= middle && middle - t.ends.isha.getTime() < MIN, `${at}: middle of the night ${hm(t.ends.isha)}`);
      }
    }
  }
});

test("minutes outside −30…+30 or not whole numbers are kept in range; anything else is no change", () => {
  assert.equal(adjustOf({ fajr: 99 }, "fajr"), 30);
  assert.equal(adjustOf({ fajr: -45 }, "fajr"), -30);
  assert.equal(adjustOf({ fajr: 2.4 }, "fajr"), 2);
  assert.equal(adjustOf({ fajr: "5" as unknown as number }, "fajr"), 0);
  assert.equal(adjustOf(undefined, "isha"), 0);
  assert.deepEqual(sanitizeSettings({ adjust: { fajr: 2, isha: 0, sunrise: 70, bogus: 3 } }).adjust, { fajr: 2, sunrise: 30 });
});

test("the minutes are shown as the user's own", () => {
  assert.equal(adjustLine({}), null);
  assert.equal(adjustLine({ maghrib: 2 }), "আপনার সমন্বয়: মাগরিব +২ মিনিট");
  assert.equal(adjustLine({ maghrib: 3, fajr: -2 }), "আপনার সমন্বয়: ফজর −২, মাগরিব +৩ মিনিট");
  assert.equal(signedBn(0), "০");
});

/* ───────────── the Islamic Foundation's district method ───────────── */
test("all 64 districts resolve: by label, by GPS inside them, and nothing abroad", () => {
  assert.equal(DISTRICT_DATA.length, 64);
  assert.equal(BD.length, 64);
  assert.equal(new Set(DISTRICT_DATA.map((d) => d.label.normalize("NFC"))).size, 64);
  for (const p of BD) {
    const place = placeOf(p.label);
    assert.equal(districtOf(place)?.label, p.label, `${p.label} by label`);
    assert.equal(districtByLabel(p.label)?.label, p.label);
    // a GPS place at the headquarters: by its coordinates, on any phone clock
    assert.equal(districtOf({ ...place, label: `${p.label} (বর্তমান অবস্থান)` })?.label, p.label, `${p.label} by GPS`);
    assert.equal(districtAt(p.lat, p.lng, "Europe/London")?.label, p.label);
  }
  for (const d of allDistricts()) assert.ok(d.edge.length >= 12 && d.edge.length <= 16, `${d.label}: ${d.edge.length} edge points`);
  for (const p of PLACES.filter((x) => x.group === "intl")) assert.equal(districtOf(placeOf(p.label)), null, p.label);
  // just across the border (Agartala, on India's clock), and far out in the Bay
  assert.equal(districtAt(23.8315, 91.2868, "Asia/Kolkata"), null);
  assert.equal(districtAt(20.0, 90.0, "Asia/Dhaka"), null);
  // islands: Sandwip is Chattogram's, St Martin's Cox's Bazar's, Bhola its own
  assert.equal(districtAt(22.49, 91.45, "Asia/Dhaka")?.label, "চট্টগ্রাম");
  assert.equal(districtAt(20.627, 92.323, "Asia/Dhaka")?.label, "কক্সবাজার");
  assert.equal(districtAt(22.18, 90.75, "Asia/Dhaka")?.label, "ভোলা");
  // Tongi is Gazipur's, though Dhaka's headquarters are nearer than Gazipur's
  assert.equal(districtAt(23.89, 90.4, "Asia/Dhaka")?.label, "গাজীপুর");
});

test("Dhaka, Ramadan 2026: the district method's sehri end is no later than Fajr, its iftar no earlier than Maghrib", () => {
  for (let i = 0; i < 30; i++) {
    const day = addDays(RAMADAN_2026, i);
    const calc = dayTimes(ts(), day);
    const ifb = dayTimes(ts({ timeSource: "ifb" }), day);
    assert.ok(ifb.sehri <= calc.fajr, `${ymdKey(day)} sehri ${hm(ifb.sehri)} vs Fajr ${hm(calc.fajr)}`);
    assert.ok(ifb.iftar >= calc.maghrib, `${ymdKey(day)} iftar ${hm(ifb.iftar)} vs Maghrib ${hm(calc.maghrib)}`);
    // Fajr's prayer begins at the district's latest Fajr; sehri ends at its earliest
    assert.ok(ifb.fajr >= ifb.sehri);
    for (const k of ["sehri", "iftar", ...TIME_KEYS] as const) assert.equal(ifb[k].getTime() % MIN, 0, `${k} on the minute`);
  }
});

test("Dhaka, Ramadan 2026: the district method gives the Islamic Foundation's published sehri and iftar", () => {
  // the IFB's 2026 table for Dhaka district (sehri end, iftar), 19 February – 20 March
  const SEHRI = "5:12 5:11 5:11 5:10 5:09 5:08 5:08 5:07 5:06 5:05 5:05 5:04 5:03 5:02 5:01 5:00 4:59 4:58 4:57 4:57 4:56 4:55 4:54 4:53 4:52 4:51 4:50 4:49 4:48 4:47".split(" ");
  const IFTAR = "17:58 17:58 17:59 17:59 18:00 18:00 18:01 18:01 18:02 18:02 18:03 18:03 18:04 18:04 18:05 18:05 18:06 18:06 18:07 18:07 18:07 18:08 18:08 18:09 18:09 18:10 18:10 18:10 18:11 18:11".split(" ");
  const mins = (t: string) => Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]);
  for (let i = 0; i < 30; i++) {
    const t = dayTimes(ts({ timeSource: "ifb" }), addDays(RAMADAN_2026, i));
    assert.equal(hm(t.sehri), SEHRI[i], `day ${i + 1} sehri`);
    // iftar: the table's minute or one later, never earlier
    const d = mins(hm(t.iftar)) - mins(IFTAR[i]);
    assert.ok(d === 0 || d === 1, `day ${i + 1} iftar ${hm(t.iftar)} vs ${IFTAR[i]}`);
  }
});

test("every district, all year: the district method is never later for sehri or sunrise, never earlier for a start", () => {
  const days = [{ y: 2027, m: 2, d: 9 }, { y: 2027, m: 6, d: 21 }, { y: 2027, m: 9, d: 23 }, { y: 2027, m: 12, d: 21 }];
  for (const p of BD) {
    const place = placeOf(p.label);
    for (const day of days) {
      const calc = dayTimes(ts({}, place), day);
      const ifb = dayTimes(ts({ timeSource: "ifb" }, place), day);
      const at = `${p.label} ${ymdKey(day)}`;
      assert.ok(ifb.sehri <= calc.fajr, `${at} sehri`);
      assert.ok(ifb.sunrise <= calc.sunrise, `${at} sunrise`);
      assert.ok(ifb.middleOfNight <= calc.middleOfNight, `${at} middle of the night`);
      for (const k of ["fajr", "dhuhr", "asr", "maghrib", "isha", "iftar"] as const) assert.ok(ifb[k] >= calc[k], `${at} ${k}`);
      // within a few minutes of the headquarters' times
      assert.ok(calc.fajr.getTime() - ifb.sehri.getTime() <= 6 * MIN, `${at} sehri gap`);
      assert.ok(ifb.iftar.getTime() - calc.maghrib.getTime() <= 6 * MIN, `${at} iftar gap`);
    }
  }
});

test("outside Bangladesh the district method does nothing", () => {
  const day = { y: 2027, m: 2, d: 12 };
  assert.deepEqual(dayTimes(ts({ timeSource: "ifb", method: "moonsighting" }, london), day), dayTimes(ts({ method: "moonsighting" }, london), day));
  assert.equal(districtSource({ place: london, timeSource: "ifb" }), null);
  assert.equal(districtSource({ place: dhaka, timeSource: "calc" }), null);
  assert.equal(districtSource({ place: dhaka, timeSource: "ifb" })?.label, "ঢাকা");
  assert.match(sourceLine(s({ timeSource: "ifb" })), /^ঢাকা জেলার প্রান্ত ধরে · হিসাব পদ্ধতি: /);
  assert.match(sourceLine(s({ timeSource: "ifb" }, london)), /^হিসাব পদ্ধতি: /);
});

test("the times say which point they are for: the district's edges, or its headquarters", () => {
  assert.equal(pointLine(s({ timeSource: "ifb" })), "ঢাকা জেলার প্রান্ত ধরে");
  // a district picked from the list, by the plain calculation: its headquarters' point
  assert.equal(pointLine(s()), "ঢাকা জেলা সদরের অবস্থান ধরে");
  assert.match(sourceLine(s()), /^ঢাকা জেলা সদরের অবস্থান ধরে · হিসাব পদ্ধতি: /);
  // a place found by GPS is its own point; abroad there is none to name
  assert.equal(pointLine(s({}, { ...dhaka, lat: 23.75, label: "ঢাকা (বর্তমান অবস্থান)" })), null);
  assert.equal(pointLine(s({ timeSource: "ifb" }, { ...dhaka, lat: 23.75, label: "ঢাকা (বর্তমান অবস্থান)" })), "ঢাকা জেলার প্রান্ত ধরে");
  assert.equal(pointLine(s({}, london)), null);
  assert.equal(pointLine({ place: null, timeSource: "calc" }), null);
});

test("every district: the district method's prayer times end no later than the headquarters' own", () => {
  // a time that ends something is the district's earliest: Asr's time runs out at its earliest sunset
  const days = [{ y: 2027, m: 2, d: 9 }, { y: 2027, m: 6, d: 21 }, { y: 2027, m: 12, d: 21 }];
  for (const p of BD) {
    const place = placeOf(p.label);
    for (const day of days) {
      const calc = prayerEnds(ts({}, place), day);
      const ifb = prayerEnds(ts({ timeSource: "ifb" }, place), day);
      const t = dayTimes(ts({ timeSource: "ifb" }, place), day);
      for (const k of ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const) {
        assert.ok(ifb[k] <= calc[k], `${p.label} ${ymdKey(day)} ${k}: ${hm(ifb[k])} vs ${hm(calc[k])}`);
        assert.equal(ifb[k].getTime() % MIN, 0);
      }
      // though the next prayer, shown at the district's latest, begins after it
      assert.ok(ifb.asr <= t.maghrib && ifb.dhuhr <= t.asr && ifb.maghrib <= t.isha);
    }
  }
  // the reviewer's case: Cumilla, 21 June 2027, the Asr follow-up 20 minutes before the earliest sunset
  const cumilla = s({ timeSource: "ifb", deeds: ["salah"] }, placeOf("কুমিল্লা"));
  const asr = occurrencesOn(cumilla, { y: 2027, m: 6, d: 21 }).find((o) => o.prayer === "asr" && o.kind === "followup")!;
  assert.equal(hm(asr.at), "18:22");
});

test("the district method's reminders: the sehri reminder counts back from the district's sehri end", () => {
  const settings = s({ timeSource: "ifb", deeds: ["ramadan", "salah"], sehriLead: 30 });
  const day = addDays({ y: 2027, m: 2, d: 9 }, 3);
  const t = dayTimes(timeSettings(settings, dhaka), day);
  const occ = occurrencesOn(settings, day);
  assert.equal(occ.find((o) => o.prayer === "fajr" && o.kind === "main" && o.deedId === "salah")!.at.getTime(), t.fajr.getTime());
  const sehri = occ.find((o) => o.deedId === "ramadan" && o.prayer === "fajr");
  assert.ok(sehri, "a sehri reminder in Ramadan");
  assert.equal(sehri.at.getTime(), t.sehri.getTime() - 30 * MIN);
  assert.ok(t.sehri < t.fajr, "with the district method, sehri ends before Fajr's prayer begins");
});

test("60 days of reminders by the district method take well under 150 ms", () => {
  const deeds = DEEDS.map((d) => d.id);
  const run = (label: string) => {
    const settings = s({ timeSource: "ifb", deeds }, placeOf(label));
    const start = performance.now();
    for (let i = -1; i < 60; i++) occurrencesOn(settings, addDays({ y: 2027, m: 1, d: 15 }, i));
    return performance.now() - start;
  };
  run("সিলেট"); // the code warmed up; each district's days are then new
  const ms = run("রাজশাহী");
  assert.ok(ms < 150, `${ms.toFixed(1)} ms`);
});

test("polylines decode (Google's example)", () => {
  const p = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 1e5);
  assert.deepEqual([...p], [38.5, -120.2, 40.7, -120.95, 43.252, -126.453]);
});

/* ───────────── Ramadan ───────────── */
test("Ramadan 1448 begins on 9 February 2027 in Bangladesh (−1), 8 February by Umm al-Qura", () => {
  assert.equal(ymdKey(ramadanStart({ y: 2026, m: 12, d: 2 }, "Asia/Dhaka", -1)), "2027-02-09");
  assert.equal(ymdKey(ramadanStart({ y: 2026, m: 12, d: 2 }, "Asia/Dhaka", 0)), "2027-02-08");
  // during Ramadan, its own first day; after it, next year's
  assert.equal(ymdKey(ramadanStart({ y: 2027, m: 2, d: 20 }, "Asia/Dhaka", -1)), "2027-02-09");
  assert.equal(ymdKey(ramadanStart({ y: 2027, m: 3, d: 20 }, "Asia/Dhaka", -1)), "2028-01-29");
});

test("the timetable: 30 days with both dates, each day's sehri end and iftar by the user's settings", () => {
  for (const timeSource of ["calc", "ifb"] as const) {
    const settings = s({ timeSource, adjust: { fajr: -2 } });
    const days = ramadanDays(settings, { y: 2026, m: 12, d: 2 });
    assert.equal(days.length, 30);
    days.forEach((d, i) => {
      assert.equal(d.n, i + 1);
      assert.equal(ymdKey(d.ymd), ymdKey(addDays({ y: 2027, m: 2, d: 9 }, i)));
      const t = dayTimes(timeSettings(settings, dhaka), d.ymd);
      assert.equal(d.sehri.getTime(), t.sehri.getTime());
      assert.equal(d.iftar.getTime(), t.iftar.getTime());
      assert.ok(d.sehri <= t.fajr);
      if (i < 29) assert.deepEqual([d.hijri.month, d.hijri.day, d.ifThirty], [9, i + 1, undefined]);
    });
    // this year the calendar's Ramadan has 29 days: the 30th is shown in case the month has 30
    assert.equal(days[29].ifThirty, true);
  }
  assert.deepEqual(ramadanDays({ ...DEFAULT_SETTINGS, place: null }, { y: 2026, m: 12, d: 2 }), []);
});

test("the home card: from three days before, then today's times, after iftar tomorrow's, and the odd nights", () => {
  const settings = s();
  const at = (iso: string) => ramadanCard(settings, new Date(iso));
  assert.equal(at("2027-02-05T10:00:00Z"), null); // four days before
  const before = at("2027-02-07T06:00:00Z")!;
  assert.deepEqual([before.before, before.day, ymdKey(before.ymd), before.next], [2, 1, "2027-02-09", null]);
  // the evening before the first fast: tomorrow's sehri, counted down
  const eve = at("2027-02-08T13:00:00Z")!;
  assert.deepEqual([eve.before, eve.tomorrow, eve.next?.what], [1, true, "sehri"]);
  const first = dayTimes(timeSettings(settings, dhaka), { y: 2027, m: 2, d: 9 });
  assert.equal(eve.sehri.getTime(), first.sehri.getTime());
  // during the fast: today's, counting down to iftar
  const noon = at("2027-02-09T06:00:00Z")!;
  assert.deepEqual([noon.day, noon.tomorrow, noon.next?.what], [1, false, "iftar"]);
  assert.equal(noon.next!.at.getTime(), first.iftar.getTime());
  // after iftar: the next day's sehri
  const night = at("2027-02-09T14:00:00Z")!;
  assert.deepEqual([night.day, night.tomorrow, night.next?.what, night.oddNight], [2, true, "sehri", null]);
  // the evening of the 26th begins the 27th night, until Fajr
  assert.equal(at("2027-03-06T14:00:00Z")!.oddNight, 27);
  assert.equal(at("2027-03-06T20:00:00Z")!.oddNight, 27);
  assert.equal(at("2027-03-07T06:00:00Z")!.oddNight, null);
  assert.equal(at("2027-03-07T14:00:00Z")!.oddNight, null); // the 28th night
  // after the last iftar, nothing
  assert.equal(at("2027-03-09T14:00:00Z"), null);
  assert.equal(at("2027-03-10T06:00:00Z"), null);
  assert.equal(ramadanCard({ ...settings, place: null }, new Date("2027-02-09T06:00:00Z")), null);
  // the evenings the moon decides a date: before Ramadan (the link above), and the night before a 30th
  assert.ok(before.moon === false && eve.moon === false && night.moon === false);
  // Ramadan 1451 has 30 days by the calendar (−1: 6 January – 4 February 2030)
  const thirty = (iso: string) => ramadanCard(settings, new Date(iso));
  assert.deepEqual([thirty("2030-02-03T14:00:00Z")!.day, thirty("2030-02-03T14:00:00Z")!.moon], [30, true], "the 29th's evening");
  assert.deepEqual([thirty("2030-02-03T21:00:00Z")!.day, thirty("2030-02-03T21:00:00Z")!.moon], [30, true], "03:00 on the 30th");
  assert.deepEqual([thirty("2030-02-04T06:00:00Z")!.day, thirty("2030-02-04T06:00:00Z")!.moon], [30, false], "the 30th's fast is under way");
  assert.equal(ymdKey(eidAhead(settings, new Date("2030-02-04T14:00:00Z"))!), "2030-02-05");
});

test("after the calendar's last iftar until Fajr: the day it makes Eid, so the date can be changed if the moon says otherwise", () => {
  const settings = s(); // −1: the calendar's Ramadan 1448 ends on Tue 9 March, Eid on Wed 10 March
  const at = (iso: string) => {
    const d = eidAhead(settings, new Date(iso));
    return d && ymdKey(d);
  };
  assert.equal(at("2027-03-09T10:00:00Z"), null, "before the last iftar: Ramadan's card");
  assert.equal(at("2027-03-09T14:00:00Z"), "2027-03-10", "after it");
  assert.equal(at("2027-03-09T21:00:00Z"), "2027-03-10", "03:00, before Fajr");
  assert.equal(at("2027-03-10T06:00:00Z"), null, "Eid day");
  assert.equal(at("2027-03-01T14:00:00Z"), null, "another evening of Ramadan");
  assert.equal(eidAhead({ ...settings, place: null }, new Date("2027-03-09T14:00:00Z")), null);
  // never with the card: one or the other
  for (const iso of ["2027-03-09T10:00:00Z", "2027-03-09T14:00:00Z", "2027-03-08T14:00:00Z"]) {
    assert.ok(!(ramadanCard(settings, new Date(iso)) && eidAhead(settings, new Date(iso))), iso);
  }
});

/* ───────────── the mosque's times ───────────── */
test("a jamaat time outside its prayer's time is noticed (a likely AM/PM slip)", () => {
  const day = { y: 2026, m: 12, d: 4 };
  const t = dayTimes(ts(), day);
  assert.equal(jamaatInWaqt("dhuhr", "13:30", day, "Asia/Dhaka", t), true);
  assert.equal(jamaatInWaqt("dhuhr", "01:30", day, "Asia/Dhaka", t), false);
  assert.equal(jamaatInWaqt("jumuah", "13:30", day, "Asia/Dhaka", t), true);
  assert.equal(jamaatInWaqt("fajr", "05:30", day, "Asia/Dhaka", t), true);
  assert.equal(jamaatInWaqt("maghrib", "17:00", day, "Asia/Dhaka", t), false);
  // an Isha jamaat after midnight is that night's
  assert.equal(jamaatInWaqt("isha", "20:00", day, "Asia/Dhaka", t), true);
  assert.equal(jamaatInWaqt("isha", "00:30", day, "Asia/Dhaka", t), true);
  assert.equal(jamaatInWaqt("isha", "16:00", day, "Asia/Dhaka", t), false);
});
