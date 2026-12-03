/**
 * The magnetic declination at a place: how far magnetic north lies east (+) or west (−) of true north, from
 * the World Magnetic Model 2025 (NOAA NCEI and the British Geological Survey, public domain; valid
 * 2025–2030). The qibla page (components/qibla.tsx) turns a compass that reads from magnetic north (the
 * browser's) to true north with it; in the app Android's own model is asked first (PhoneCare.declination).
 */

/** WMM2025's coefficients, one per line as NOAA's WMM.COF: n m g h ġ ḣ (nT, nT a year). */
const WMM2025_COF = `
1 0 -29351.8 0.0 12.0 0.0
1 1 -1410.8 4545.4 9.7 -21.5
2 0 -2556.6 0.0 -11.6 0.0
2 1 2951.1 -3133.6 -5.2 -27.7
2 2 1649.3 -815.1 -8.0 -12.1
3 0 1361.0 0.0 -1.3 0.0
3 1 -2404.1 -56.6 -4.2 4.0
3 2 1243.8 237.5 0.4 -0.3
3 3 453.6 -549.5 -15.6 -4.1
4 0 895.0 0.0 -1.6 0.0
4 1 799.5 278.6 -2.4 -1.1
4 2 55.7 -133.9 -6.0 4.1
4 3 -281.1 212.0 5.6 1.6
4 4 12.1 -375.6 -7.0 -4.4
5 0 -233.2 0.0 0.6 0.0
5 1 368.9 45.4 1.4 -0.5
5 2 187.2 220.2 0.0 2.2
5 3 -138.7 -122.9 0.6 0.4
5 4 -142.0 43.0 2.2 1.7
5 5 20.9 106.1 0.9 1.9
6 0 64.4 0.0 -0.2 0.0
6 1 63.8 -18.4 -0.4 0.3
6 2 76.9 16.8 0.9 -1.6
6 3 -115.7 48.8 1.2 -0.4
6 4 -40.9 -59.8 -0.9 0.9
6 5 14.9 10.9 0.3 0.7
6 6 -60.7 72.7 0.9 0.9
7 0 79.5 0.0 0.0 0.0
7 1 -77.0 -48.9 -0.1 0.6
7 2 -8.8 -14.4 -0.1 0.5
7 3 59.3 -1.0 0.5 -0.8
7 4 15.8 23.4 -0.1 0.0
7 5 2.5 -7.4 -0.8 -1.0
7 6 -11.1 -25.1 -0.8 0.6
7 7 14.2 -2.3 0.8 -0.2
8 0 23.2 0.0 -0.1 0.0
8 1 10.8 7.1 0.2 -0.2
8 2 -17.5 -12.6 0.0 0.5
8 3 2.0 11.4 0.5 -0.4
8 4 -21.7 -9.7 -0.1 0.4
8 5 16.9 12.7 0.3 -0.5
8 6 15.0 0.7 0.2 -0.6
8 7 -16.8 -5.2 0.0 0.3
8 8 0.9 3.9 0.2 0.2
9 0 4.6 0.0 0.0 0.0
9 1 7.8 -24.8 -0.1 -0.3
9 2 3.0 12.2 0.1 0.3
9 3 -0.2 8.3 0.3 -0.3
9 4 -2.5 -3.3 -0.3 0.3
9 5 -13.1 -5.2 0.0 0.2
9 6 2.4 7.2 0.3 -0.1
9 7 8.6 -0.6 -0.1 -0.2
9 8 -8.7 0.8 0.1 0.4
9 9 -12.9 10.0 -0.1 0.1
10 0 -1.3 0.0 0.1 0.0
10 1 -6.4 3.3 0.0 0.0
10 2 0.2 0.0 0.1 0.0
10 3 2.0 2.4 0.1 -0.2
10 4 -1.0 5.3 0.0 0.1
10 5 -0.6 -9.1 -0.3 -0.1
10 6 -0.9 0.4 0.0 0.1
10 7 1.5 -4.2 -0.1 0.0
10 8 0.9 -3.8 -0.1 -0.1
10 9 -2.7 0.9 0.0 0.2
10 10 -3.9 -9.1 0.0 0.0
11 0 2.9 0.0 0.0 0.0
11 1 -1.5 0.0 0.0 0.0
11 2 -2.5 2.9 0.0 0.1
11 3 2.4 -0.6 0.0 0.0
11 4 -0.6 0.2 0.0 0.1
11 5 -0.1 0.5 -0.1 0.0
11 6 -0.6 -0.3 0.0 0.0
11 7 -0.1 -1.2 0.0 0.1
11 8 1.1 -1.7 -0.1 0.0
11 9 -1.0 -2.9 -0.1 0.0
11 10 -0.2 -1.8 -0.1 0.0
11 11 2.6 -2.3 -0.1 0.0
12 0 -2.0 0.0 0.0 0.0
12 1 -0.2 -1.3 0.0 0.0
12 2 0.3 0.7 0.0 0.0
12 3 1.2 1.0 0.0 -0.1
12 4 -1.3 -1.4 0.0 0.1
12 5 0.6 0.0 0.0 0.0
12 6 0.6 0.6 0.1 0.0
12 7 0.5 -0.1 0.0 0.0
12 8 -0.1 0.8 0.0 0.0
12 9 -0.4 0.1 0.0 0.0
12 10 -0.2 -1.0 -0.1 0.0
12 11 -1.3 0.1 0.0 0.0
12 12 -0.7 0.2 -0.1 -0.1
`;

export type MagModel = {
  /** The decimal year the coefficients are for. */
  epoch: number;
  /** Degree n, order m at index n(n+1)/2 + m. */
  g: number[];
  h: number[];
  gDot: number[];
  hDot: number[];
};

/** A model from COF lines ("n m g h ġ ḣ"). */
export function parseCof(epoch: number, cof: string): MagModel {
  const m: MagModel = { epoch, g: [], h: [], gDot: [], hDot: [] };
  for (const line of cof.trim().split("\n")) {
    const [n, o, g, h, gd, hd] = line.trim().split(/\s+/).map(Number);
    const i = (n * (n + 1)) / 2 + o;
    m.g[i] = g;
    m.h[i] = h;
    m.gDot[i] = gd;
    m.hDot[i] = hd;
  }
  return m;
}

/** The model the app carries. */
export const WMM = parseCof(2025, WMM2025_COF);

const rad = (d: number) => (d * Math.PI) / 180;

/**
 * The declination in degrees (east positive) from a model at a place (geodetic latitude and longitude in
 * degrees, height above the WGS 84 ellipsoid in km) and a decimal year: the WMM technical report's
 * spherical-harmonic sum to degree 12, its field turned from geocentric to geodetic axes.
 */
export function declinationFrom(model: MagModel, lat: number, lng: number, year: number, heightKm = 0): number {
  const A = 6378.137; // WGS 84
  const E2 = (1 / 298.257223563) * (2 - 1 / 298.257223563);
  const REF = 6371.2; // the model's reference radius
  const N = 12;
  const t = year - model.epoch;

  const φ = rad(Math.max(-89.999, Math.min(89.999, lat)));
  const λ = rad(lng);
  const rc = A / Math.sqrt(1 - E2 * Math.sin(φ) ** 2);
  const p = (rc + heightKm) * Math.cos(φ);
  const z = (rc * (1 - E2) + heightKm) * Math.sin(φ);
  const r = Math.hypot(p, z);
  const φc = Math.asin(z / r); // geocentric latitude
  const c = Math.sin(φc); // cos of the colatitude
  const s = Math.cos(φc);

  // associated Legendre functions of cos θ (no Condon–Shortley phase) and their θ-derivatives, by row
  const P: number[][] = [[1]];
  const dP: number[][] = [[0]];
  for (let n = 1; n <= N; n++) {
    P[n] = [];
    dP[n] = [];
    for (let m = 0; m < n; m++) {
      const p2 = n - 2 >= m ? P[n - 2][m] : 0;
      const d2 = n - 2 >= m ? dP[n - 2][m] : 0;
      P[n][m] = ((2 * n - 1) * c * P[n - 1][m] - (n + m - 1) * p2) / (n - m);
      dP[n][m] = ((2 * n - 1) * (c * dP[n - 1][m] - s * P[n - 1][m]) - (n + m - 1) * d2) / (n - m);
    }
    P[n][n] = (2 * n - 1) * s * P[n - 1][n - 1];
    dP[n][n] = (2 * n - 1) * (c * P[n - 1][n - 1] + s * dP[n - 1][n - 1]);
  }

  const fact = [1];
  for (let k = 1; k <= 2 * N; k++) fact[k] = fact[k - 1] * k;
  let x = 0; // north, geocentric
  let y = 0; // east
  let zz = 0; // down, geocentric
  for (let n = 1; n <= N; n++) {
    const ar = (REF / r) ** (n + 2);
    for (let m = 0; m <= n; m++) {
      const i = (n * (n + 1)) / 2 + m;
      const g = model.g[i] + t * model.gDot[i];
      const h = model.h[i] + t * model.hDot[i];
      const schmidt = Math.sqrt(((m === 0 ? 1 : 2) * fact[n - m]) / fact[n + m]);
      const cm = Math.cos(m * λ);
      const sm = Math.sin(m * λ);
      x += ar * (g * cm + h * sm) * schmidt * dP[n][m];
      y += (ar * m * (g * sm - h * cm) * schmidt * P[n][m]) / s;
      zz -= (n + 1) * ar * (g * cm + h * sm) * schmidt * P[n][m];
    }
  }
  const ψ = φc - φ;
  const north = x * Math.cos(ψ) - zz * Math.sin(ψ);
  return (Math.atan2(y, north) * 180) / Math.PI;
}

/** A date as a decimal year (2026.5 for the middle of 2026). */
export function decimalYear(when: Date): number {
  const y = when.getUTCFullYear();
  const start = Date.UTC(y, 0, 1);
  return y + (when.getTime() - start) / (Date.UTC(y + 1, 0, 1) - start);
}

/**
 * The declination now at a place (degrees, east positive), by WMM2025. A date outside the model's five
 * years (a phone's clock set wrong, or after 2030) is taken as the nearest year it covers.
 */
export function magneticDeclination(lat: number, lng: number, when: Date = new Date()): number {
  const year = Math.max(WMM.epoch, Math.min(WMM.epoch + 5, decimalYear(when)));
  return declinationFrom(WMM, lat, lng, year);
}
