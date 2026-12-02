/**
 * Bangladesh's 64 districts for the Islamic Foundation's district method of prayer times (prayer.ts,
 * src/lib/district.ts). For each district it writes:
 *   - `edge`: the district's outermost points in 16 directions (east, west, north, south and the ones
 *     between), 12–16 distinct boundary points. A prayer time changes almost linearly across a district,
 *     so its earliest and latest values anywhere in it fall on these points.
 *   - `area`: a coarse outline (rings simplified to about 500 m, islands under 2 km² left out), to tell
 *     which district a place found by GPS is in.
 *
 * Source: geoBoundaries gbOpen BGD ADM2 (Bangladesh Bureau of Statistics, OCHA ROAP), licensed
 * CC BY 3.0 IGO, credited on the about page. Writes src/content/districts.ts, a module the app bundles,
 * so it works offline.
 *
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/data/districts.ts           download and write
 *   npx tsx scripts/data/districts.ts path/to/BGD-ADM2_simplified.geojson   from a saved copy
 *
 * Points are encoded as polylines (Google's algorithm): `edge` at 1e-4°, `area` at 1e-3°.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PLACES } from "@/content/places";

const API = "https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM2/";
const OUT = path.resolve("src/content/districts.ts");
/** Douglas–Peucker tolerance of the outlines, in degrees (about 500 m). */
const TOLERANCE = 0.005;
/** Islands smaller than this (km²) are left out of the outlines; a place on one finds its district as the nearest. */
const MIN_ISLAND_KM2 = 2;
const EDGE_FACTOR = 1e4;
const AREA_FACTOR = 1e3;

/**
 * geoBoundaries' English names (BBS spellings, as of 2015) → the app's Bengali labels in places.ts.
 * Written out by hand and checked below: every one of the 64 must match exactly one district of places.ts.
 */
const NAMES: Record<string, string> = {
  Bagerhat: "বাগেরহাট",
  Bandarban: "বান্দরবান",
  Barguna: "বরগুনা",
  Barisal: "বরিশাল",
  Bhola: "ভোলা",
  Bogra: "বগুড়া",
  Brahamanbaria: "ব্রাহ্মণবাড়িয়া",
  Chandpur: "চাঁদপুর",
  Chittagong: "চট্টগ্রাম",
  Chuadanga: "চুয়াডাঙ্গা",
  Comilla: "কুমিল্লা",
  "Cox's Bazar": "কক্সবাজার",
  Dhaka: "ঢাকা",
  Dinajpur: "দিনাজপুর",
  Faridpur: "ফরিদপুর",
  Feni: "ফেনী",
  Gaibandha: "গাইবান্ধা",
  Gazipur: "গাজীপুর",
  Gopalganj: "গোপালগঞ্জ",
  Habiganj: "হবিগঞ্জ",
  Jamalpur: "জামালপুর",
  Jessore: "যশোর",
  Jhalokati: "ঝালকাঠি",
  Jhenaidah: "ঝিনাইদহ",
  Joypurhat: "জয়পুরহাট",
  Khagrachhari: "খাগড়াছড়ি",
  Khulna: "খুলনা",
  Kishoreganj: "কিশোরগঞ্জ",
  Kurigram: "কুড়িগ্রাম",
  Kushtia: "কুষ্টিয়া",
  Lakshmipur: "লক্ষ্মীপুর",
  Lalmonirhat: "লালমনিরহাট",
  Madaripur: "মাদারীপুর",
  Magura: "মাগুরা",
  Manikganj: "মানিকগঞ্জ",
  Maulvibazar: "মৌলভীবাজার",
  Meherpur: "মেহেরপুর",
  Munshiganj: "মুন্সীগঞ্জ",
  Mymensingh: "ময়মনসিংহ",
  Naogaon: "নওগাঁ",
  Narail: "নড়াইল",
  Narayanganj: "নারায়ণগঞ্জ",
  Narsingdi: "নরসিংদী",
  Natore: "নাটোর",
  Nawabganj: "চাঁপাইনবাবগঞ্জ",
  Netrakona: "নেত্রকোনা",
  Nilphamari: "নীলফামারী",
  Noakhali: "নোয়াখালী",
  Pabna: "পাবনা",
  Panchagarh: "পঞ্চগড়",
  Patuakhali: "পটুয়াখালী",
  Pirojpur: "পিরোজপুর",
  Rajbari: "রাজবাড়ী",
  Rajshahi: "রাজশাহী",
  Rangamati: "রাঙামাটি",
  Rangpur: "রংপুর",
  Satkhira: "সাতক্ষীরা",
  Shariatpur: "শরীয়তপুর",
  Sherpur: "শেরপুর",
  Sirajganj: "সিরাজগঞ্জ",
  Sunamganj: "সুনামগঞ্জ",
  Sylhet: "সিলেট",
  Tangail: "টাঙ্গাইল",
  Thakurgaon: "ঠাকুরগাঁও",
};

type Pt = [lng: number, lat: number];
type Geometry = { type: "Polygon"; coordinates: Pt[][] } | { type: "MultiPolygon"; coordinates: Pt[][][] };
type Feature = { properties: { shapeName: string }; geometry: Geometry };

const fail = (msg: string): never => {
  console.error(`districts: ${msg}`);
  process.exit(1);
};

async function load(): Promise<{ features: Feature[] }> {
  const file = process.argv[2];
  if (file) return JSON.parse(readFileSync(file, "utf8"));
  const meta = (await (await fetch(API)).json()) as { simplifiedGeometryGeoJSON?: string; boundaryLicense?: string };
  if (!meta.simplifiedGeometryGeoJSON) fail("the geoBoundaries API gave no simplified GeoJSON link");
  console.log(`geoBoundaries: ${meta.boundaryLicense}`);
  const res = await fetch(meta.simplifiedGeometryGeoJSON!);
  if (!res.ok) fail(`download failed: ${res.status}`);
  return (await res.json()) as { features: Feature[] };
}

/** The outer ring of each part (holes don't move an edge, and the one hole in the data is a 0.05 km² former enclave). */
const outerRings = (g: Geometry): Pt[][] => (g.type === "Polygon" ? [g.coordinates[0]] : g.coordinates.map((p) => p[0]));

const km2 = (r: Pt[]) => {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  const lat = r[0][1] * (Math.PI / 180);
  return Math.abs(s / 2) * 111.32 * 111.32 * Math.cos(lat);
};

/** Douglas–Peucker on an open line, its ends kept. */
function simplifyLine(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let far = -1;
    let max = 0;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const d = len === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
      if (d > max) [max, far] = [d, i];
    }
    if (far > 0 && max > tol) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** A closed ring simplified as two lines: from its first point to the point farthest from it, and back. */
function simplifyRing(ring: Pt[], tol: number): Pt[] {
  const r = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  if (r.length < 4) return r;
  let far = 0;
  let fd = 0;
  for (let i = 1; i < r.length; i++) {
    const d = Math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]);
    if (d > fd) [fd, far] = [d, i];
  }
  const a = simplifyLine(r.slice(0, far + 1), tol);
  const b = simplifyLine([...r.slice(far), r[0]], tol);
  return [...a, ...b.slice(1, -1)];
}

/** The convex hull of `pts`, counter-clockwise (Andrew's monotone chain). */
function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Pt[]) => {
    const h: Pt[] = [];
    for (const q of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}

/**
 * The district's outermost points: for each of 16 evenly spread directions (east, west, north, south and
 * the ones between), the boundary point farthest that way, in degrees of longitude and latitude as the
 * times change with them. Where directions share a corner, corners of the outline's convex hull spread
 * evenly along it make up 12.
 */
function edgePoints(rings: Pt[][]): Pt[] {
  const h = hull(rings.flat());
  const key = (p: Pt) => `${Math.round(p[0] * EDGE_FACTOR)},${Math.round(p[1] * EDGE_FACTOR)}`;
  const out = new Map<string, Pt>();
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * 2 * Math.PI;
    let best = h[0];
    let bestV = -Infinity;
    for (const p of h) {
      const v = Math.cos(a) * p[0] + Math.sin(a) * p[1];
      if (v > bestV) [bestV, best] = [v, p];
    }
    out.set(key(best), best);
  }
  // evenly along the hull: the corner nearest each 1/12 of its length
  const len: number[] = [0];
  for (let i = 1; i <= h.length; i++) len.push(len[i - 1] + Math.hypot(h[i % h.length][0] - h[i - 1][0], h[i % h.length][1] - h[i - 1][1]));
  const total = len[h.length];
  for (let k = 0; k < 12 && out.size < 12; k++) {
    const at = (k / 12) * total;
    let i = 0;
    while (i < h.length - 1 && Math.abs(len[i + 1] - at) < Math.abs(len[i] - at)) i++;
    if (!out.has(key(h[i]))) out.set(key(h[i]), h[i]);
  }
  return [...out.values()];
}

/** Google's polyline encoding of [lat, lng] pairs at `factor` units per degree. */
function encodePolyline(points: Pt[], factor: number): string {
  let out = "";
  let pLat = 0;
  let pLng = 0;
  const put = (v: number) => {
    let z = v < 0 ? ~(v << 1) : v << 1;
    while (z >= 0x20) {
      out += String.fromCharCode((0x20 | (z & 0x1f)) + 63);
      z >>= 5;
    }
    out += String.fromCharCode(z + 63);
  };
  for (const [lng, lat] of points) {
    const qLat = Math.round(lat * factor);
    const qLng = Math.round(lng * factor);
    put(qLat - pLat);
    put(qLng - pLng);
    [pLat, pLng] = [qLat, qLng];
  }
  return out;
}

const inRing = (x: number, y: number, r: Pt[]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

async function main() {
  const gj = await load();
  const nfc = (s: string) => s.normalize("NFC");
  const bd = PLACES.filter((p) => p.group === "bd");
  const placeOf = new Map(bd.map((p) => [nfc(p.label), p]));
  if (gj.features.length !== 64) fail(`expected 64 districts, got ${gj.features.length}`);
  if (bd.length !== 64 || placeOf.size !== 64) fail(`places.ts should list 64 districts, lists ${bd.length}`);

  const seen = new Set<string>();
  const rows: { label: string; en: string; edge: string; area: string[] }[] = [];
  let vertices = 0;
  for (const f of [...gj.features].sort((a, b) => a.properties.shapeName.localeCompare(b.properties.shapeName))) {
    const en = f.properties.shapeName;
    const bn = Object.prototype.hasOwnProperty.call(NAMES, en) ? NAMES[en] : undefined;
    if (!bn) fail(`no Bengali label for "${en}"`);
    const place = placeOf.get(nfc(bn!));
    if (!place) fail(`"${en}" → "${bn}" is not a district in places.ts`);
    if (seen.has(place!.label)) fail(`two districts map to ${place!.label}`);
    seen.add(place!.label);

    const rings = outerRings(f.geometry);
    const edge = edgePoints(rings);
    if (edge.length < 12 || edge.length > 16) fail(`${en}: ${edge.length} edge points`);
    const simple = rings.map((r) => simplifyRing(r, TOLERANCE)).filter((r) => r.length >= 3);
    const kept = simple.filter((r) => km2(r) >= MIN_ISLAND_KM2);
    const area = kept.length ? kept : [simple.sort((a, b) => km2(b) - km2(a))[0]];
    vertices += area.reduce((n, r) => n + r.length, 0);
    // the district headquarters lie inside its own outline (a check on the name table)
    if (!area.some((r) => inRing(place!.lng, place!.lat, r))) fail(`${en}: ${place!.label}'s headquarters are outside its outline`);
    rows.push({ label: place!.label, en, edge: encodePolyline(edge, EDGE_FACTOR), area: area.map((r) => encodePolyline(r, AREA_FACTOR)) });
  }
  if (seen.size !== 64) fail(`matched ${seen.size} of 64 districts`);

  const body = rows
    .map((r) => `  { label: ${JSON.stringify(r.label)}, en: ${JSON.stringify(r.en)}, edge: ${JSON.stringify(r.edge)}, area: [${r.area.map((a) => JSON.stringify(a)).join(", ")}] },`)
    .join("\n");
  const src = `/**
 * Generated by scripts/data/districts.ts; do not edit. Bangladesh's 64 districts from geoBoundaries
 * (gbOpen BGD ADM2; source: Bangladesh Bureau of Statistics, OCHA ROAP), CC BY 3.0 IGO.
 * \`edge\`: the district's outermost boundary points (polyline, 1e-4°); \`area\`: its coarse outline (polylines, 1e-3°).
 */
export type DistrictData = { label: string; en: string; edge: string; area: string[] };

export const EDGE_FACTOR = ${EDGE_FACTOR};
export const AREA_FACTOR = ${AREA_FACTOR};

export const DISTRICT_DATA: DistrictData[] = [
${body}
];
`;
  writeFileSync(OUT, src);
  console.log(
    `districts: 64 of 64 matched; ${vertices} outline points; edge points ${Math.min(...rows.map((r) => decodeCount(r.edge)))}–${Math.max(...rows.map((r) => decodeCount(r.edge)))} per district; ${(Buffer.byteLength(src) / 1024).toFixed(1)} KB → ${path.relative(process.cwd(), OUT)}`,
  );
}

/** How many points a polyline holds (for the report). */
function decodeCount(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) - 63 < 0x20) n++;
  return n / 2;
}

void main();
