import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Library } from "@/content/library-types";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { CalculationMethod, Coordinates, PrayerTimes, Rounding } from "adhan";
import { PLACES } from "@/content/places";
import { districtOf } from "@/lib/district";
import { dayTimes, timeSettings } from "@/lib/prayer";
import { addDays, adhanDate, ymdIn, ymdKey, type YMD } from "@/lib/time";
import { doneKey } from "@/lib/schedule";
import { reminderUrl } from "@/lib/message";
import { durationBn, fromSlim, nextReminders, prayerHeadline, runningPrayer, slimLibrary, sunMoments, todaysReminders } from "@/lib/home";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const dhaka = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const settings = (s: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, place: dhaka, deeds: ["salah"], ...s });
const DAY: YMD = { y: 2026, m: 12, d: 2 };
const s = settings();
const t = dayTimes(timeSettings(s, dhaka), DAY);
const nextFajr = dayTimes(timeSettings(s, dhaka), addDays(DAY, 1)).fajr;
const yesterday = dayTimes(timeSettings(s, dhaka), addDays(DAY, -1));
const min = (n: number) => n * 60_000;
const at = (d: Date, plus: number) => new Date(d.getTime() + plus);

test("the prayer whose time is running: from its start to its end, none from sunrise to Dhuhr", () => {
  assert.equal(runningPrayer(t, nextFajr, at(t.fajr, min(5))), "fajr");
  assert.equal(runningPrayer(t, nextFajr, at(t.sunrise, -1)), "fajr");
  assert.equal(runningPrayer(t, nextFajr, t.sunrise), null);
  assert.equal(runningPrayer(t, nextFajr, at(t.dhuhr, -1)), null);
  assert.equal(runningPrayer(t, nextFajr, t.dhuhr), "dhuhr");
  assert.equal(runningPrayer(t, nextFajr, at(t.asr, min(30))), "asr");
  assert.equal(runningPrayer(t, nextFajr, at(t.maghrib, min(1))), "maghrib");
  assert.equal(runningPrayer(t, nextFajr, at(t.isha, min(1))), "isha");
  // Isha's time runs to the next Fajr, past the middle of the night
  assert.equal(runningPrayer(t, nextFajr, at(t.middleOfNight, min(60))), "isha");
  assert.equal(runningPrayer(t, nextFajr, at(nextFajr, -1)), "isha");
  assert.equal(runningPrayer(t, nextFajr, nextFajr), null);
});

test("the card leads with the prayer due now, until its end, and with the next one once it is ticked", () => {
  const now = at(t.asr, min(30));
  assert.deepEqual(prayerHeadline(t, nextFajr, [], now), { kind: "now", prayer: "asr", ends: t.ends.asr, midnight: null });
  assert.deepEqual(prayerHeadline(t, nextFajr, ["asr"], now), { kind: "next", prayer: "maghrib", at: t.maghrib });
  // from sunrise to Dhuhr, nothing is running
  assert.deepEqual(prayerHeadline(t, nextFajr, [], at(t.sunrise, min(60))), { kind: "next", prayer: "dhuhr", at: t.dhuhr });
  // a tick of another prayer doesn't hide the one due now
  assert.equal(prayerHeadline(t, nextFajr, ["fajr", "dhuhr"], now)?.kind, "now");
  // Isha ticked: the next is tomorrow's Fajr
  assert.deepEqual(prayerHeadline(t, nextFajr, ["isha"], at(t.isha, min(10))), { kind: "next", prayer: "fajr", at: nextFajr });
});

test("Isha's end is never named: only the middle of the night, while it is ahead", () => {
  const evening = prayerHeadline(t, nextFajr, [], at(t.isha, min(10)));
  assert.deepEqual(evening, { kind: "now", prayer: "isha", ends: null, midnight: t.middleOfNight });
  // after the middle of the night, last night's Isha (the prayer-day before today's Fajr) is still the one due
  const night = prayerHeadline(yesterday, t.fajr, [], at(t.fajr, -min(60)));
  assert.deepEqual(night, { kind: "now", prayer: "isha", ends: null, midnight: null });
  assert.deepEqual(prayerHeadline(yesterday, t.fajr, ["isha"], at(t.fajr, -min(60))), { kind: "next", prayer: "fajr", at: t.fajr });
});

test("what is left counts down, what is to come counts up", () => {
  assert.equal(durationBn(min(80) + 59_000, "down"), "১ ঘণ্টা ২০ মিনিট");
  assert.equal(durationBn(min(80) + 1000, "up"), "১ ঘণ্টা ২১ মিনিট");
  assert.equal(durationBn(min(120), "up"), "২ ঘণ্টা");
  assert.equal(durationBn(30_000, "down"), "১ মিনিটের কম");
  assert.equal(durationBn(30_000, "up"), "১ মিনিট");
  assert.equal(durationBn(-5000, "up"), "০ মিনিট");
});

test("the sun's three moments come from the day's own times: sunrise as Fajr's end, sunset as the iftar", () => {
  const sun = sunMoments(timeSettings(s, dhaka), DAY);
  assert.equal(sun.sunrise.getTime(), t.ends.fajr.getTime());
  assert.equal(sun.sunset.getTime(), t.iftar.getTime());
  assert.ok(sun.noon <= t.dhuhr && t.dhuhr.getTime() - sun.noon.getTime() <= min(2), sun.noon.toISOString());
  assert.equal(sun.noon.getUTCSeconds(), 0);
  // Dhaka, 2 December 2026: sunrise at 6:24, the sun at its height at 11:48, sunset at 5:11 in the afternoon
  assert.equal(sun.sunrise.toISOString(), "2026-12-02T00:24:00.000Z");
  assert.equal(sun.noon.toISOString(), "2026-12-02T05:48:00.000Z");
  assert.equal(sun.sunset.toISOString(), "2026-12-02T11:11:00.000Z");
  // a method whose Maghrib is minutes after sunset: its Maghrib, never a sunset before it; the transit is no method's
  const turkey = timeSettings(settings({ method: "turkey" }), dhaka);
  assert.equal(sunMoments(turkey, DAY).sunset.getTime(), dayTimes(turkey, DAY).iftar.getTime());
  assert.equal(sunMoments(turkey, DAY).noon.getTime(), sun.noon.getTime());
  // the user's own later Maghrib minutes move it with the iftar
  const later = timeSettings(settings({ adjust: { maghrib: 3 } }), dhaka);
  assert.equal(sunMoments(later, DAY).sunset.getTime(), sun.sunset.getTime() + min(3));
});

test("never a sunset before the iftar or Maghrib, nor before the sun has set where the times hold: every Bangladeshi place, both time sources, Ramadan 1448", () => {
  const exact = (lat: number, lng: number, ymd: YMD) => {
    const params = CalculationMethod.Other();
    params.rounding = Rounding.None;
    return new PrayerTimes(new Coordinates(lat, lng), adhanDate(ymd), params);
  };
  const first: YMD = { y: 2027, m: 2, d: 8 };
  let checked = 0;
  for (const place of PLACES.filter((p) => p.group === "bd")) {
    for (const timeSource of ["calc", "ifb"] as const) {
      const district = timeSource === "ifb" ? districtOf(place) : null;
      assert.ok(timeSource === "calc" || district, place.label);
      const points = district ? district.edge : [place];
      for (const adjust of [{}, { maghrib: 3, sunrise: 2 }, { maghrib: -2, sunrise: -1, dhuhr: -3 }]) {
        const ts = timeSettings(settings({ timeSource, adjust }), place);
        for (let i = 0; i < 30; i++) {
          const ymd = addDays(first, i);
          const day = dayTimes(ts, ymd);
          const sun = sunMoments(ts, ymd, day);
          const at = `${place.label} ${timeSource} ${JSON.stringify(adjust)} ${ymdKey(ymd)}`;
          assert.ok(sun.sunset >= day.iftar && sun.sunset >= day.maghrib, at);
          assert.ok(sun.sunrise <= day.sunrise && sun.sunrise.getTime() === day.ends.fajr.getTime(), at);
          for (const pt of points) {
            const e = exact(pt.lat, pt.lng, ymd);
            assert.ok(sun.sunset >= e.sunset, `sunset ${at}`);
            assert.ok(sun.noon >= e.dhuhr, `noon ${at}`);
            // the district's sunrise is its earliest, rounded down
            if (district) assert.ok(sun.sunrise <= e.sunrise, `sunrise ${at}`);
          }
          checked++;
        }
      }
    }
  }
  assert.equal(checked, 64 * 2 * 3 * 30);
});

test("a pause names no prayer due now: no countdown and no button, only the next prayer", () => {
  const now = at(t.asr, min(30));
  assert.equal(prayerHeadline(t, nextFajr, [], now)?.kind, "now");
  assert.deepEqual(prayerHeadline(t, nextFajr, [], now, true), { kind: "next", prayer: "maghrib", at: t.maghrib });
  // late at night, Isha's time running: the next Fajr
  assert.deepEqual(prayerHeadline(t, nextFajr, [], at(t.isha, min(60)), true), { kind: "next", prayer: "fajr", at: nextFajr });
});

test("the next reminders still to come: main ones only, today's then tomorrow's, each with its passage", () => {
  const all = settings({ deeds: ["salah", "quran", "adhkar"] });
  const now = at(t.asr, min(30));
  const next = nextReminders(all, {}, DAY, now, lib.deeds);
  assert.equal(next.length, 3);
  for (const r of next) {
    assert.equal(r.o.kind, "main");
    assert.ok(r.o.at > now);
    assert.ok(r.passage, "a passage for each");
  }
  assert.deepEqual(
    next.map((r) => r.o.at.getTime()),
    [...next.map((r) => r.o.at.getTime())].sort((a, b) => a - b),
  );
  // the same passage the day's whole list gives it
  const day = todaysReminders(all, {}, DAY, lib.deeds);
  for (const r of next.filter((x) => !x.tomorrow)) assert.equal(day.find((d) => d.o.slot === r.o.slot)?.passage?.ref, r.passage?.ref);
  // late in the evening, tomorrow's come after today's
  const late = nextReminders(all, {}, DAY, at(t.isha, min(5)), lib.deeds);
  assert.equal(late.length, 3);
  assert.ok(late.some((r) => r.tomorrow));
  assert.ok(late.every((r, i) => i === 0 || !late[i - 1].tomorrow || r.tomorrow), "tomorrow's after today's");
  for (const r of late) assert.equal(ymdKey(ymdIn(r.o.at, dhaka.tz)), ymdKey(r.tomorrow ? addDays(DAY, 1) : DAY));
});

test("the web home's refs-only library links each reminder to the very passage the full one does", () => {
  const all = settings({ deeds: ["salah", "quran", "adhkar", "fasting-sunnah", "jumuah", "tahajjud"], tone: "warning" });
  const slim = fromSlim(JSON.parse(JSON.stringify(slimLibrary(lib.deeds))));
  for (let i = 0; i < 9; i++) {
    const day = addDays(DAY, i * 17);
    const full = todaysReminders(all, {}, day, lib.deeds);
    const lite = todaysReminders(all, {}, day, slim);
    assert.deepEqual(
      lite.map((r) => (r.passage ? reminderUrl(r.o, r.passage.ref) : null)),
      full.map((r) => (r.passage ? reminderUrl(r.o, r.passage.ref) : null)),
      ymdKey(day),
    );
  }
  // only what the choosing reads travels
  const one = slimLibrary(lib.deeds).salah[0];
  assert.deepEqual(Object.keys(one).filter((k) => !["r", "t", "p", "o"].includes(k)), []);
});

test("'আজ করেছি' stays on the rows of deeds done at one sitting", () => {
  const all = settings({ deeds: ["salah", "quran"] });
  const next = nextReminders(all, {}, DAY, at(t.fajr, -min(300)), lib.deeds, 10);
  assert.ok(next.some((r) => doneKey(r.o) === "quran"));
  assert.ok(next.filter((r) => r.o.deedId === "salah").every((r) => doneKey(r.o) === null));
});
