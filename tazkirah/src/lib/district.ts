/**
 * Which of Bangladesh's 64 districts a place is in, and the district's outermost points, for the Islamic
 * Foundation's district method of prayer times (prayer.ts). The data (src/content/districts.ts, from
 * geoBoundaries) is bundled, so this works offline; it is decoded on first use.
 */
import { AREA_FACTOR, DISTRICT_DATA, EDGE_FACTOR } from "@/content/districts";
import type { Place } from "./settings";

export type District = {
  /** Position in DISTRICT_DATA, a stable key for caches. */
  index: number;
  /** The district's label in places.ts, e.g. "ঢাকা". */
  label: string;
  /** The district's outermost boundary points. */
  edge: { lat: number; lng: number }[];
};

type Area = { rings: Float64Array[]; box: [minLat: number, minLng: number, maxLat: number, maxLng: number] };

/** Google's polyline encoding, decoded into [lat0, lng0, lat1, lng1, …]. */
export function decodePolyline(s: string, factor: number): Float64Array {
  const out: number[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      b = s.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && i < s.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < s.length) {
    lat += next();
    lng += next();
    out.push(lat / factor, lng / factor);
  }
  return Float64Array.from(out);
}

let districts: District[] | null = null;
let areas: Area[] | null = null;
let byLabel: Map<string, number> | null = null;

function all(): District[] {
  if (!districts) {
    districts = DISTRICT_DATA.map((d, index) => {
      const p = decodePolyline(d.edge, EDGE_FACTOR);
      const edge: District["edge"] = [];
      for (let k = 0; k < p.length; k += 2) edge.push({ lat: p[k], lng: p[k + 1] });
      return { index, label: d.label, edge };
    });
    byLabel = new Map(DISTRICT_DATA.map((d, i) => [d.label.normalize("NFC"), i]));
  }
  return districts;
}

function outlines(): Area[] {
  if (!areas) {
    areas = DISTRICT_DATA.map((d) => {
      const rings = d.area.map((a) => decodePolyline(a, AREA_FACTOR));
      const box: Area["box"] = [90, 180, -90, -180];
      for (const r of rings) {
        for (let k = 0; k < r.length; k += 2) {
          box[0] = Math.min(box[0], r[k]);
          box[1] = Math.min(box[1], r[k + 1]);
          box[2] = Math.max(box[2], r[k]);
          box[3] = Math.max(box[3], r[k + 1]);
        }
      }
      return { rings, box };
    });
  }
  return areas;
}

/** All 64 districts, in the data's order. */
export function allDistricts(): readonly District[] {
  return all();
}

/** The district whose label (places.ts) is exactly `label`, else null. */
export function districtByLabel(label: string): District | null {
  const list = all();
  const i = byLabel!.get(label.normalize("NFC"));
  return i === undefined ? null : list[i];
}

const inRing = (lat: number, lng: number, r: Float64Array) => {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const yi = r[i];
    const yj = r[j];
    if (yi > lat !== yj > lat && lng < ((r[j + 1] - r[i + 1]) * (lat - yi)) / (yj - yi) + r[i + 1]) inside = !inside;
  }
  return inside;
};

/** Distance in km from a point to a ring's edges (flat-earth, fine at this scale). */
function kmToRing(lat: number, lng: number, r: Float64Array): number {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const ky = 110.57;
  let best = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const ax = (r[j + 1] - lng) * kx;
    const ay = (r[j] - lat) * ky;
    const bx = (r[i + 1] - lng) * kx;
    const by = (r[i] - lat) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** Bangladesh's time zone (and its old name). */
export const isBangladeshZone = (tz: string | undefined) => tz === "Asia/Dhaka" || tz === "Asia/Dacca";

/** A place just outside every outline still counts within this distance: the outlines are about 500 m coarse. */
const SLACK_KM = 1;
/** With the phone on Bangladesh's time, a place this near a district (a small island the outlines leave out, a boat) is in it. */
const OFFSHORE_KM = 40;

/**
 * The district a point is in: inside its outline, or (between outlines, which are coarse) the nearest
 * one within SLACK_KM, or OFFSHORE_KM when `tz` is Bangladesh's. null: outside Bangladesh.
 */
export function districtAt(lat: number, lng: number, tz?: string): District | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const list = all();
  const near = isBangladeshZone(tz) ? OFFSHORE_KM : SLACK_KM;
  const pad = near / 100; // degrees, generously
  let inside = -1;
  let insideDepth = -1;
  let nearest = -1;
  let nearestKm = Infinity;
  outlines().forEach((a, i) => {
    const [y0, x0, y1, x1] = a.box;
    if (lat < y0 - pad || lat > y1 + pad || lng < x0 - pad || lng > x1 + pad) return;
    const hit = a.rings.some((r) => inRing(lat, lng, r));
    const km = Math.min(...a.rings.map((r) => kmToRing(lat, lng, r)));
    // two coarse outlines can overlap along a border: the one the point is deepest inside
    if (hit && km > insideDepth) [inside, insideDepth] = [i, km];
    if (!hit && km < nearestKm) [nearest, nearestKm] = [i, km];
  });
  if (inside >= 0) return list[inside];
  return nearest >= 0 && nearestKm <= near ? list[nearest] : null;
}

const memo = new Map<string, District | null>();

/**
 * The district of the user's place: a district picked from the list by its label, a place found by GPS
 * by its coordinates. null outside Bangladesh.
 */
export function districtOf(place: Pick<Place, "lat" | "lng" | "label" | "tz">): District | null {
  const key = `${place.label}|${place.lat}|${place.lng}|${place.tz}`;
  const known = memo.get(key);
  if (known !== undefined) return known;
  const found = (typeof place.label === "string" ? districtByLabel(place.label) : null) ?? districtAt(place.lat, place.lng, place.tz);
  if (memo.size >= 500) memo.clear(); // the server sees every user's place
  memo.set(key, found);
  return found;
}
