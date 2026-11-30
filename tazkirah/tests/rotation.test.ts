import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEEDS, DEED_BY_ID, type PrayerName } from "@/content/deeds";
import { chosenPrayers, daysPerWindow, occurrencesOn, passagesForDay, rotationOrder } from "@/lib/schedule";
import { DEFAULT_SETTINGS, type Settings, type Tone } from "@/lib/settings";
import { addDays } from "@/lib/time";
import type { Library } from "@/content/library-types";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const place = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const TONES: Tone[] = ["warning", "virtue", "both"];
const START = { y: 2026, m: 12, d: 1 };
const DAYS = 400; // includes Ramadan 1448 and a dozen monthly reminders

type Shown = { day: number; deedId: string; prayer?: PrayerName; kind: "main" | "followup"; ref: string; tags?: PrayerName[]; tone: string };

const runs = new Map<string, Shown[][]>();
function run(settings: Settings): Shown[][] {
  const key = JSON.stringify(settings);
  if (!runs.has(key)) {
    runs.set(
      key,
      Array.from({ length: DAYS }, (_, day) => {
        const ymd = addDays(START, day);
        const occ = occurrencesOn(settings, ymd);
        const chosen = passagesForDay(occ, lib.deeds, settings.tone, ymd);
        return occ.map((o, i) => ({ day, deedId: o.deedId, prayer: o.prayer, kind: o.kind, ref: chosen[i]!.ref, tags: chosen[i]!.prayers, tone: chosen[i]!.tone }));
      }),
    );
  }
  return runs.get(key)!;
}

const everything = (tone: Tone, followUp = true): Settings => ({ ...DEFAULT_SETTINGS, deeds: DEEDS.map((d) => d.id), place, tone, followUp });

/** Same list passagesForDay walks for this deed, with `perDay` reminders a day (follow-ups included). */
function rotation(settings: Settings, deedId: string, perDay: number) {
  const sc = DEED_BY_ID[deedId].schedule;
  const prayers = sc.type === "prayer" ? chosenPrayers(settings, deedId) : null;
  const followUps = deedId === "salah" && settings.followUp;
  return rotationOrder(deedId, lib.deeds[deedId], settings.tone, prayers, daysPerWindow(sc) * perDay, followUps ? perDay / 2 : perDay);
}

/** For each deed: its reminders grouped by reminder day (days without any are skipped). */
function byDeed(days: Shown[][]) {
  const out = new Map<string, Shown[][]>();
  for (const shown of days) {
    const today = new Map<string, Shown[]>();
    for (const s of shown) today.set(s.deedId, [...(today.get(s.deedId) ?? []), s]);
    for (const [id, list] of today) out.set(id, [...(out.get(id) ?? []), list]);
  }
  return out;
}

/** Smallest number of reminder days between two showings of the same passage. */
function minGap(days: Shown[][], kind?: Shown["kind"]) {
  const last = new Map<string, number>();
  let gap = Infinity;
  days.forEach((list, k) => {
    for (const s of list) {
      if (kind && s.kind !== kind) continue;
      const prev = last.get(s.ref);
      if (prev !== undefined && prev !== k) gap = Math.min(gap, k - prev);
      last.set(s.ref, k);
    }
  });
  return gap;
}

test("a deed's reminders on one day never share a passage", () => {
  for (const tone of TONES) {
    for (const [deedId, days] of byDeed(run(everything(tone)))) {
      for (const list of days) {
        const n = rotation(everything(tone), deedId, list.length).length;
        if (n < list.length) continue; // fewer passages than reminders
        assert.equal(new Set(list.map((s) => s.ref)).size, list.length, `${tone} ${deedId} day ${list[0].day}: ${list.map((s) => s.ref)}`);
      }
    }
  }
});

test("a passage comes back only after the deed's whole list has been shown", () => {
  for (const tone of TONES) {
    for (const [deedId, days] of byDeed(run(everything(tone)))) {
      const perDay = days[0].length;
      const n = rotation(everything(tone), deedId, perDay).length;
      for (const kind of ["main", "followup"] as const) {
        const k = days[0].filter((s) => s.kind === kind).length;
        if (!k) continue;
        const gap = minGap(days, kind);
        assert.ok(gap >= Math.floor(n / k), `${tone} ${deedId} ${kind}: back after ${gap} reminder days, list of ${n} with ${k} a day`);
      }
    }
  }
});

test("with a long enough list, nothing repeats for a month (a year for monthly reminders)", () => {
  let checked = 0;
  for (const tone of TONES) {
    for (const followUp of [true, false]) {
      const settings = everything(tone, followUp);
      for (const [deedId, days] of byDeed(run(settings))) {
        const sc = DEED_BY_ID[deedId].schedule;
        const perDay = days[0].length;
        const mains = days[0].filter((s) => s.kind === "main").length;
        if (rotation(settings, deedId, perDay).length < daysPerWindow(sc) * mains) continue;
        checked++;
        const gap = minGap(days, "main");
        assert.ok(gap >= daysPerWindow(sc), `${tone} ${deedId}: a main reminder repeats after ${gap} reminder days`);
      }
    }
  }
  assert.ok(checked > 0);
});

test("the chosen tone is used first; the other only fills a list too short for a month", () => {
  for (const tone of ["warning", "virtue"] as const) {
    const settings = everything(tone);
    for (const [deedId, days] of byDeed(run(settings))) {
      const sc = DEED_BY_ID[deedId].schedule;
      const perDay = days[0].length;
      const target = daysPerWindow(sc) * perDay;
      const prayers = sc.type === "prayer" ? chosenPrayers(settings, deedId) : null;
      const preferred = lib.deeds[deedId].filter((p) => p.tone === tone && (!prayers || !p.prayers?.length || p.prayers.some((x) => prayers.includes(x))));
      const shown = days.flat();
      if (preferred.length >= target) {
        assert.ok(shown.every((s) => s.tone === tone), `${tone} ${deedId}: other tone shown although ${preferred.length} ≥ ${target}`);
      } else if (days.length * perDay >= rotation(settings, deedId, perDay).length) {
        // every passage of the chosen tone is in the cycle (prayer-specific ones only as many as a short list can spread)
        const seen = new Set(shown.map((s) => s.ref));
        for (const p of preferred) if (!p.prayers?.length) assert.ok(seen.has(p.ref), `${tone} ${deedId}: ${p.ref} never shown`);
      }
    }
  }
});

test("prayer-specific narrations appear only at their prayer", () => {
  for (const tone of TONES) {
    for (const shown of run(everything(tone))) {
      for (const s of shown) {
        if (DEED_BY_ID[s.deedId].schedule.type === "prayer" && s.tags?.length) {
          assert.ok(s.prayer && s.tags.includes(s.prayer), `${s.deedId}: ${s.ref} at ${s.prayer}`);
        }
      }
    }
  }
});

test("a user who prays only some prayers never gets another prayer's narration", () => {
  const settings: Settings = { ...everything("both"), prayers: { salah: ["dhuhr", "maghrib"], jamaah: ["isha"] } };
  for (const shown of run(settings)) {
    for (const s of shown) {
      if (s.deedId === "salah") assert.ok(s.prayer === "dhuhr" || s.prayer === "maghrib");
      if (s.tags?.length) assert.ok(s.prayer && s.tags.includes(s.prayer), `${s.deedId}: ${s.ref} at ${s.prayer}`);
    }
  }
});
