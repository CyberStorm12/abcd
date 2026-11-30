"use client";

import { IS_APP } from "./target";

/** Bundled JSON (see scripts/data/mobile.ts), cached for the session. */
const cache = new Map<string, Promise<unknown>>();

/** In the app, /data/*.json ships gzipped as *.jsonz: inflate natively, or with fflate on old WebViews. */
async function readJson(url: string): Promise<unknown> {
  const gz = IS_APP && url.startsWith("/data/");
  const r = await fetch(gz ? `${url}z` : url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  if (!gz) return r.json();
  if (typeof DecompressionStream !== "undefined" && r.body) {
    return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).json();
  }
  const { gunzipSync, strFromU8 } = await import("fflate");
  return JSON.parse(strFromU8(gunzipSync(new Uint8Array(await r.arrayBuffer()))));
}

export function getJson<T>(url: string, keep = true): Promise<T> {
  const hit = cache.get(url);
  if (hit) return hit as Promise<T>;
  const p = readJson(url) as Promise<T>;
  if (keep) {
    cache.set(url, p);
    p.catch(() => cache.delete(url));
  }
  return p;
}
