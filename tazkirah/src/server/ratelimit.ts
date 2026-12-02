import { config } from "./config";

/** Small in-process sliding-window limiter (single server instance). */
const hits = new Map<string, number[]>();
const MAX_KEYS = 50_000;
/** Prefix of site-wide limits' keys; these are never dropped to make room. */
export const GLOBAL = "*";

/** [key, max hits, window in ms] */
export type Limit = readonly [key: string, max: number, windowMs: number];

/** Records a hit under every limit, but only if none of them is full (a refused request uses up nothing). */
export function take(...limits: Limit[]): boolean {
  return refusedBy(...limits) === null;
}

/** As take(), but tells which limit refused: the first full one, or null when the hit was recorded. */
export function refusedBy(...limits: Limit[]): Limit | null {
  const now = Date.now();
  const recent = limits.map(([key, , windowMs]) => (hits.get(key) ?? []).filter((t) => now - t < windowMs));
  const full = limits.findIndex(([, max], i) => recent[i].length >= max);
  const ok = full < 0;
  limits.forEach(([key], i) => {
    if (ok) recent[i].push(now);
    hits.delete(key); // re-inserted last: the map stays in order of last use
    if (recent[i].length) hits.set(key, recent[i]);
  });
  if (hits.size > MAX_KEYS) {
    // many distinct keys (spoofed addresses): forget the least recently used
    for (const k of hits.keys()) {
      if (hits.size <= MAX_KEYS * 0.8) break;
      if (!k.startsWith(GLOBAL)) hits.delete(k);
    }
  }
  return ok ? null : limits[full];
}

export const isSiteWide = ([key]: Limit) => key.startsWith(GLOBAL);

const warned = new Map<string, number>();
/** One line in the log per window when a site-wide cap refuses someone, so the operator sees it. */
export function warnFull([key, max, windowMs]: Limit) {
  const now = Date.now();
  if (now - (warned.get(key) ?? 0) < windowMs) return;
  warned.set(key, now);
  console.error(`[limits] site-wide cap reached: ${key.slice(GLOBAL.length)} (${max} per ${Math.round(windowMs / 60_000)} min). Raise it in the environment if this is real traffic.`);
}

export function allow(key: string, max: number, windowMs: number): boolean {
  return take([key, max, windowMs]);
}

/**
 * The client's address, as far as it can be known. Next.js fills X-Forwarded-For with the socket's address
 * only when the request has none, so without a proxy the header is whatever the client sent. Behind
 * TRUSTED_PROXY_COUNT proxies that each append the address they were connected from, the client's is
 * that many entries from the end. null when it can't be trusted: callers then rely on global limits.
 */
export function clientIp(req: Request): string | null {
  const n = config.trustedProxies;
  if (!n) return null;
  const parts = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return parts.length >= n ? parts[parts.length - n] : null;
}

/** Bodies of the JSON API routes are a few hundred bytes. */
export const MAX_BODY = 16 * 1024;

/**
 * The request's JSON body, read up to `max` bytes (Content-Length can be missing or wrong).
 * 413 past `max`, 400 when it is missing or not JSON.
 */
export async function readJson(req: Request, max = MAX_BODY): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413 }> {
  if (Number(req.headers.get("content-length")) > max) return { ok: false, status: 413 };
  const reader = req.body?.getReader();
  if (!reader) return { ok: false, status: 400 };
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        void reader.cancel().catch(() => {});
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
  } catch {
    return { ok: false, status: 400 };
  }
}
