/** Time-zone helpers built on Intl only (no dependency). */

export type YMD = { y: number; m: number; d: number };

const formats = new Map<string, Intl.DateTimeFormat>();

/**
 * An Intl formatter for `tz`, made once: they are slow to create and a 60-day schedule needs
 * thousands. The device's own zone (no `tz`) is not cached, since it can change while the app runs.
 */
export function zoneFormat(locale: string, tz: string | undefined, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  if (!tz) return new Intl.DateTimeFormat(locale, opts);
  const key = `${locale}|${tz}|${JSON.stringify(opts)}`;
  let f = formats.get(key);
  if (!f) {
    if (formats.size >= 400) formats.clear(); // the server sees every user's zone
    formats.set(key, (f = new Intl.DateTimeFormat(locale, { ...opts, timeZone: tz })));
  }
  return f;
}

export function ymdIn(date: Date, tz: string): YMD {
  const parts = zoneFormat("en-CA", tz, { year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(date)
    .reduce<Record<string, string>>((acc, p) => ((acc[p.type] = p.value), acc), {});
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day) };
}

export const ymdKey = ({ y, m, d }: YMD) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export function parseYmd(key: string): YMD {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d };
}

export function addDays({ y, m, d }: YMD, n: number): YMD {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 0 = Sunday */
export const weekday = ({ y, m, d }: YMD) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** Days since 1970-01-01 for a local calendar date. */
export const dayIndex = ({ y, m, d }: YMD) => Math.round(Date.UTC(y, m - 1, d) / 86_400_000);

/** Offset (ms) of `tz` from UTC at instant `date`. */
function tzOffset(date: Date, tz: string): number {
  const p = zoneFormat("en-US", tz, {
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  })
    .formatToParts(date)
    .reduce<Record<string, number>>((acc, x) => (x.type !== "literal" && (acc[x.type] = Number(x.value)), acc), {});
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - (date.getTime() - date.getMilliseconds());
}

/** Wall-clock time in `tz` → absolute instant. */
export function zonedTime(ymd: YMD, hhmm: string, tz: string): Date {
  const [hh, mm] = hhmm.split(":").map(Number);
  const guess = Date.UTC(ymd.y, ymd.m - 1, ymd.d, hh, mm);
  const first = guess - tzOffset(new Date(guess), tz);
  const second = guess - tzOffset(new Date(first), tz); // settles DST transitions
  return new Date(second);
}

/** A Date whose *local* Y/M/D equal `ymd` — what adhan expects as its date input. */
export const adhanDate = ({ y, m, d }: YMD) => new Date(y, m - 1, d);

export function hhmmIn(date: Date, tz: string): string {
  return zoneFormat("en-GB", tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}
