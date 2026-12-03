import { test } from "node:test";
import assert from "node:assert/strict";
import { PLACES } from "@/content/places";
import { WMM, declinationFrom, decimalYear, magneticDeclination } from "@/lib/declination";
import { KAABA, NEAR_KAABA_KM, type CompassReading, compassWords, degreesBn, directionWords, kaabaDistanceKm, qiblaBearing, turnFrom } from "@/lib/qibla";

const place = (label: string) => {
  const p = PLACES.find((x) => x.label === label);
  assert.ok(p, `no place ${label}`);
  return p;
};
const near = (got: number, want: number, within: number, what: string) =>
  assert.ok(Math.abs(got - want) <= within, `${what}: ${got.toFixed(2)}° is not within ${within}° of ${want}°`);

test("the qibla's bearing from the app's places (great circle, from true north)", () => {
  // published great-circle qibla bearings (degrees clockwise from true north)
  near(qiblaBearing(place("ঢাকা").lat, place("ঢাকা").lng), 277.6, 0.5, "Dhaka");
  near(qiblaBearing(place("চট্টগ্রাম").lat, place("চট্টগ্রাম").lng), 279.3, 0.5, "Chattogram");
  near(qiblaBearing(place("সিলেট").lat, place("সিলেট").lng), 277.0, 0.5, "Sylhet");
  near(qiblaBearing(place("লন্ডন").lat, place("লন্ডন").lng), 119.0, 0.5, "London");
  near(qiblaBearing(place("নিউ ইয়র্ক").lat, place("নিউ ইয়র্ক").lng), 58.5, 0.5, "New York");
  near(qiblaBearing(-6.2088, 106.8456), 295.1, 0.5, "Jakarta");
  near(qiblaBearing(place("মদিনা").lat, place("মদিনা").lng), 176.3, 0.5, "Madinah");
  near(qiblaBearing(place("সিডনি").lat, place("সিডনি").lng), 277.5, 0.5, "Sydney");
});

test("Makkah itself shows no direction: the page says to look at the nearest mosque", () => {
  const m = place("মক্কা");
  assert.ok(kaabaDistanceKm(m.lat, m.lng) < NEAR_KAABA_KM);
  // Jeddah is far enough for a direction (east, a little south)
  const j = place("জেদ্দা");
  assert.ok(kaabaDistanceKm(j.lat, j.lng) > NEAR_KAABA_KM);
  assert.equal(directionWords(qiblaBearing(j.lat, j.lng)), "পূর্বে, একটু দক্ষিণ ঘেঁষে");
  near(kaabaDistanceKm(place("ঢাকা").lat, place("ঢাকা").lng), 5170, 30, "Dhaka to the Kaaba, km");
  assert.equal(kaabaDistanceKm(KAABA.lat, KAABA.lng), 0);
});

test("the bearing in plain words and Bengali digits", () => {
  const dhaka = qiblaBearing(place("ঢাকা").lat, place("ঢাকা").lng);
  assert.equal(directionWords(dhaka), "পশ্চিমে, একটু উত্তর ঘেঁষে");
  assert.equal(degreesBn(dhaka), "২৭৮°");
  assert.equal(directionWords(qiblaBearing(place("লন্ডন").lat, place("লন্ডন").lng)), "দক্ষিণ-পূর্বে, একটু পূর্ব ঘেঁষে");
  assert.equal(directionWords(qiblaBearing(place("নিউ ইয়র্ক").lat, place("নিউ ইয়র্ক").lng)), "উত্তর-পূর্বে, একটু পূর্ব ঘেঁষে");
  assert.equal(directionWords(qiblaBearing(-6.2088, 106.8456)), "উত্তর-পশ্চিমে, একটু পশ্চিম ঘেঁষে");
  // every district of Bangladesh: west, a little to the north
  for (const p of PLACES.filter((x) => x.group === "bd")) assert.equal(directionWords(qiblaBearing(p.lat, p.lng)), "পশ্চিমে, একটু উত্তর ঘেঁষে", p.label);
  // on one of the eight, and either side of it
  assert.equal(directionWords(270), "পশ্চিমে");
  assert.equal(directionWords(0), "উত্তরে");
  assert.equal(directionWords(359), "উত্তরে");
  assert.equal(directionWords(352), "উত্তরে, একটু পশ্চিম ঘেঁষে");
  assert.equal(directionWords(22), "উত্তরে, একটু পূর্ব ঘেঁষে");
  assert.equal(directionWords(23), "উত্তর-পূর্বে, একটু উত্তর ঘেঁষে");
  assert.equal(directionWords(200), "দক্ষিণে, একটু পশ্চিম ঘেঁষে");
  assert.equal(directionWords(160), "দক্ষিণে, একটু পূর্ব ঘেঁষে");
  assert.equal(directionWords(325), "উত্তর-পশ্চিমে, একটু উত্তর ঘেঁষে");
  assert.equal(degreesBn(359.7), "০°");
  assert.equal(degreesBn(58.48), "৫৮°");
});

test("which way to turn the phone, the short way round", () => {
  assert.equal(turnFrom(270, 278), 8);
  assert.equal(turnFrom(290, 278), -12);
  assert.equal(turnFrom(350, 10), 20);
  assert.equal(turnFrom(10, 350), -20);
  assert.equal(turnFrom(0, 180), 180);
  assert.equal(turnFrom(278, 278), 0);
});

test("a compass the phone calls unreliable gives no verdict, only the figure-eight", () => {
  const bearing = 278; // Dhaka
  const at = (r: Partial<CompassReading>): CompassReading => ({ heading: 278, accuracy: 3, tilt: 5, source: "native", ...r });
  for (const accuracy of [0, 1]) {
    for (const heading of [278, 200, 300]) {
      const w = compassWords(at({ accuracy, heading }), bearing);
      assert.equal(w.say, "আগে কম্পাস ঠিক করুন", `accuracy ${accuracy}, heading ${heading}`);
      assert.equal(w.turn, null);
      assert.match(w.notes.join(" "), /আটের মতো/);
      assert.doesNotMatch(`${w.say} ${w.notes.join(" ")}`, /কিবলার দিকে|ডান দিকে|বাঁ দিকে/);
    }
  }
  // tilted as well: the compass first
  assert.equal(compassWords(at({ accuracy: 0, tilt: 60 }), bearing).say, "আগে কম্পাস ঠিক করুন");
  // the app's first moment, before the phone has said how good its compass is: nothing yet
  const first = compassWords(at({ accuracy: null }), bearing);
  assert.equal(first.say, null);
  assert.equal(first.turn, null);
  // medium or high: the verdict, without the figure-eight
  for (const accuracy of [2, 3]) {
    const facing = compassWords(at({ accuracy }), bearing);
    assert.equal(facing.say, "ফোনের মাথা এখন কিবলার দিকে");
    assert.doesNotMatch(facing.notes.join(" "), /আটের মতো/);
  }
  assert.deepEqual(
    [compassWords(at({ heading: 260 }), bearing).say, compassWords(at({ heading: 260 }), bearing).turn],
    ["ডান দিকে ঘুরুন", 18],
  );
  assert.deepEqual(
    [compassWords(at({ heading: 300 }), bearing).say, compassWords(at({ heading: 300 }), bearing).turn],
    ["বাঁ দিকে ঘুরুন", 22],
  );
  assert.equal(compassWords(at({ tilt: 50 }), bearing).say, "আগে ফোনটি সমতল করে ধরুন");
  // the web never says how good its compass is: the verdict, with the figure-eight as the remedy
  const web = compassWords(at({ source: "web", accuracy: null }), bearing);
  assert.equal(web.say, "ফোনের মাথা এখন কিবলার দিকে");
  assert.match(web.notes.join(" "), /দিক ভুল মনে হলে .*আটের মতো/);
});

test("magnetic north to true north: WMM2025's declination where the app's people are", () => {
  const when = new Date(Date.UTC(2026, 11, 3));
  const d = (label: string) => magneticDeclination(place(label).lat, place(label).lng, when);
  // NOAA's calculator (WMM2025) for these places in late 2026, to within a third of a degree
  near(d("ঢাকা"), -0.35, 0.3, "Dhaka");
  near(d("মক্কা"), 3.5, 0.3, "Makkah");
  near(d("লন্ডন"), 1.2, 0.3, "London");
  near(d("নিউ ইয়র্ক"), -12.5, 0.3, "New York");
  near(d("টরন্টো"), -10.1, 0.3, "Toronto");
  near(d("সিডনি"), 12.8, 0.3, "Sydney");
  near(d("টোকিও"), -7.9, 0.3, "Tokyo");
  // a clock far off is taken as the nearest year the model covers, never extrapolated decades
  assert.equal(magneticDeclination(40.71, -74.01, new Date(0)), magneticDeclination(40.71, -74.01, new Date(Date.UTC(2025, 0, 1))));
  assert.ok(Math.abs(decimalYear(new Date(Date.UTC(2026, 6, 2, 12))) - 2026.5) < 0.002);
});

test("the declination sum itself: NOAA's published WMM2025 test values", () => {
  // date (decimal year), height above the ellipsoid (km), lat, lon → declination (degrees), from the test
  // values NOAA publishes with the model; to two decimals, as published
  const points: [number, number, number, number, number][] = [
    [2025.0, 65, 43, 93, 0.5],
    [2025.0, 51, -33, 109, -5.49],
    [2025.0, 3, -50, -103, 27.96],
    [2025.0, 66, 14, 143, -0.19],
    [2025.0, 18, 0, 21, 1.29],
    [2025.5, 6, -36, -137, 20.28],
    [2027.0, 61, 59, -77, -16.48],
    [2027.5, 8, 62, 53, 19.39],
    [2027.5, 98, -5, 159, 7.79],
    [2029.5, 64, 22, -132, 10.23],
    [2029.5, 33, 17, 5, 0.89],
    [2029.5, 77, -18, 138, 4.45],
  ];
  // the coefficients the app carries, through the same sum magneticDeclination uses
  for (const [date, km, lat, lon, want] of points) {
    near(declinationFrom(WMM, lat, lon, date, km), want, 0.01, `${date} ${km} km ${lat},${lon}`);
  }
});
