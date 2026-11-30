"use client";

/** Bundled JSON (see scripts/data/mobile.ts), cached for the session. */
const cache = new Map<string, Promise<unknown>>();

export function getJson<T>(url: string, keep = true): Promise<T> {
  const hit = cache.get(url);
  if (hit) return hit as Promise<T>;
  const p = fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json() as Promise<T>;
  });
  if (keep) {
    cache.set(url, p);
    p.catch(() => cache.delete(url));
  }
  return p;
}
