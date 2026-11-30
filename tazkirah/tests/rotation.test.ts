import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dayIndex, occurrencesOn, passagesForDay } from "@/lib/schedule";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import type { Library } from "@/content/library-types";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const settings: Settings = {
  ...DEFAULT_SETTINGS,
  deeds: ["salah", "quran", "intoxicants"],
  place: { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" },
};
const day = (n: number) => {
  const d = new Date(Date.UTC(2026, 11, 1 + n));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
};
let tone: Settings["tone"] = "warning";
const plan = (n: number) => {
  const occ = occurrencesOn(settings, day(n));
  const chosen = passagesForDay(occ, lib.deeds, tone, dayIndex(day(n)));
  return occ.map((o, i) => ({ ...o, ref: chosen[i]!.ref, prayers: chosen[i]!.prayers }));
};

const TONES: Settings["tone"][] = ["warning", "virtue", "both"];

test("the five prayer reminders of a day never share a passage", () => {
  for (tone of TONES) for (let n = 0; n < 40; n++) {
    const main = plan(n).filter((x) => x.deedId === "salah" && x.kind === "main");
    assert.equal(main.length, 5);
    assert.equal(new Set(main.map((x) => x.ref)).size, 5, `day ${n}: ${main.map((x) => x.ref)}`);
  }
});

test("each reminder shows a different passage than the day before", () => {
  for (tone of TONES) for (let n = 0; n < 40; n++) {
    const a = plan(n);
    const b = plan(n + 1);
    for (const x of a.filter((x) => x.kind === "main")) {
      const y = b.find((z) => z.deedId === x.deedId && z.prayer === x.prayer && z.kind === "main")!;
      assert.notEqual(x.ref, y.ref, `${tone}: ${x.deedId}/${x.prayer} repeats on day ${n + 1}`);
    }
  }
});

test("a daily reminder cycles through its whole list, even when the list has exactly 5 entries", () => {
  tone = "warning";
  for (const deedId of ["quran", "intoxicants"]) {
    const pool = lib.deeds[deedId].filter((p) => p.tone === "warning").length;
    const seen = new Set(Array.from({ length: pool }, (_, n) => plan(n).find((x) => x.deedId === deedId)!.ref));
    assert.equal(seen.size, pool, `${deedId}: only ${seen.size} of ${pool} warnings used in ${pool} days`);
  }
});

test("prayer-specific narrations appear only at their prayer", () => {
  for (tone of TONES) for (let n = 0; n < 40; n++) {
    for (const x of plan(n)) {
      if (x.prayers?.length) assert.ok(x.prayer && x.prayers.includes(x.prayer), `${x.ref} at ${x.prayer}`);
    }
  }
});
