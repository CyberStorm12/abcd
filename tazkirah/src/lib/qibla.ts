/**
 * The qibla's direction from a place (search ১০): the great-circle (shortest-path) initial bearing to the
 * Kaaba, in degrees clockwise from true north, and the same in plain Bengali words. Works from the place
 * the user chose in the settings; the phone's location is never asked for.
 */
import { bn } from "./bn";

export const KAABA = { lat: 21.4225, lng: 39.8262 } as const;

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Degrees clockwise from true north, 0 ≤ b < 360. */
export function qiblaBearing(lat: number, lng: number): number {
  const φ1 = rad(lat);
  const φ2 = rad(KAABA.lat);
  const Δλ = rad(KAABA.lng - lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Kilometres to the Kaaba along the Earth's surface (haversine, mean radius). */
export function kaabaDistanceKm(lat: number, lng: number): number {
  const φ1 = rad(lat);
  const φ2 = rad(KAABA.lat);
  const a = Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(rad(KAABA.lng - lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Within this distance a place's one point says nothing of the direction (Makkah itself). */
export const NEAR_KAABA_KM = 30;

const NAMES = ["উত্তর", "উত্তর-পূর্ব", "পূর্ব", "দক্ষিণ-পূর্ব", "দক্ষিণ", "দক্ষিণ-পশ্চিম", "পশ্চিম", "উত্তর-পশ্চিম"];
const CARDINAL = ["উত্তর", "পূর্ব", "দক্ষিণ", "পশ্চিম"];

/**
 * The bearing in plain words: "পশ্চিমে" when it is (nearly) one of the eight directions, else the nearest
 * with the side it leans to — 277° → "পশ্চিমে, একটু উত্তর ঘেঁষে"; 119° → "দক্ষিণ-পূর্বে, একটু পূর্ব ঘেঁষে".
 */
export function directionWords(bearing: number): string {
  const b = ((bearing % 360) + 360) % 360;
  const i = Math.round(b / 45) % 8;
  const off = b - i * 45 > 180 ? b - i * 45 - 360 : b - i * 45; // −22.5…22.5 from the nearest of the eight
  const name = `${NAMES[i]}ে`;
  if (Math.abs(off) < 4) return name;
  // the side it leans to: the next cardinal direction that way (from a cardinal one, the one beside it)
  const lean = i % 2 === 0 ? CARDINAL[((i / 2 + (off > 0 ? 1 : -1)) % 4 + 4) % 4] : CARDINAL[((Math.floor(i / 2) + (off > 0 ? 1 : 0)) % 4 + 4) % 4];
  return `${name}, একটু ${lean} ঘেঁষে`;
}

/** "২৭৭°". */
export const degreesBn = (bearing: number) => `${bn(Math.round(bearing) % 360)}°`;

/**
 * Where the qibla is on a compass held flat: degrees to turn from where the phone's top points (clockwise
 * positive, −180…180). `heading`: the phone's heading from true north.
 */
export function turnFrom(heading: number, bearing: number): number {
  const d = (((bearing - heading) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

/** Within this many degrees the phone's top is taken to face the qibla. */
export const ON_TARGET = 5;
/** Tilted further than this from flat, the heading is not the phone's top. */
export const MAX_TILT = 35;

/** A compass reading on the qibla page (components/qibla.tsx). */
export type CompassReading = {
  /** The phone's top from true north. */
  heading: number;
  /** 0 unreliable … 3 high, as the phone itself says; null where it is not said (the web, the app's first moment). */
  accuracy: number | null;
  /** Degrees from lying flat; null where not known. */
  tilt: number | null;
  source: "native" | "web";
};

const FIGURE_EIGHT = "ফোনটি বাতাসে ইংরেজি আটের মতো করে কয়েকবার ঘোরান।";
const HOLD = "ফোনটি সমতল করে ধরুন। সবুজ তীর যেদিকে দেখায়, কিবলা সেদিকে।";

/**
 * What the compass says in words: `say` the main line (null: nothing yet), `turn` the degrees beside it
 * (null: none shown), `notes` the lines under it. While the phone says its own compass is off (accuracy 0
 * or 1) there is no verdict at all, only the figure-eight; before it has said anything (the app's first
 * moment) nothing; on the web, where it never says, the verdict with the figure-eight as the remedy.
 */
export function compassWords(c: CompassReading, bearing: number): { say: string | null; turn: number | null; notes: string[] } {
  if (c.source === "native" && c.accuracy === null) return { say: null, turn: null, notes: [HOLD] };
  if (c.source === "native" && c.accuracy !== null && c.accuracy <= 1) {
    return { say: "আগে কম্পাস ঠিক করুন", turn: null, notes: [`${FIGURE_EIGHT} ততক্ষণ তীরের দিক ভুল হতে পারে।`] };
  }
  const notes = c.source === "web" ? [HOLD, `দিক ভুল মনে হলে ${FIGURE_EIGHT}`] : [HOLD];
  if (c.tilt !== null && c.tilt > MAX_TILT) return { say: "আগে ফোনটি সমতল করে ধরুন", turn: null, notes };
  const turn = turnFrom(c.heading, bearing);
  if (Math.abs(turn) <= ON_TARGET) return { say: "ফোনের মাথা এখন কিবলার দিকে", turn: null, notes };
  return { say: turn > 0 ? "ডান দিকে ঘুরুন" : "বাঁ দিকে ঘুরুন", turn: Math.round(Math.abs(turn)), notes };
}
