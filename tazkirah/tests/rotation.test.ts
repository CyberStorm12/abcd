import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEEDS, DEED_BY_ID, type PrayerName } from "@/content/deeds";
import { chosenPrayers, daysPerWindow, MIN_TONED, occurrenceIndex, occurrencesOn, passagesForDay, rotationOrder } from "@/lib/schedule";
import { DEFAULT_SETTINGS, type Settings, type Tone } from "@/lib/settings";
import { addDays } from "@/lib/time";
import type { Library } from "@/content/library-types";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const place = { lat: 23.8103, lng: 90.4125, label: "ঢাকা", tz: "Asia/Dhaka" };
const TONES: Tone[] = ["warning", "virtue", "both"];
const START = { y: 2026, m: 12, d: 1 };
const DAYS = 400; // includes Ramadan 1448 and a dozen monthly reminders

/** `occasions`: the passage's own occasion tags (an odd night's, an Arafah eve's), which the deed's main rotation never shows. */
type Shown = { day: number; deedId: string; prayer?: PrayerName; kind: "main" | "followup"; ref: string; tags?: PrayerName[]; tone: string; occasions?: string[] };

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
        return occ.map((o, i) => ({
          day,
          deedId: o.deedId,
          prayer: o.prayer,
          kind: o.kind,
          ref: chosen[i]!.ref,
          tags: chosen[i]!.prayers,
          tone: chosen[i]!.tone,
          occasions: chosen[i]!.occasions,
        }));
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
  return rotationOrder(deedId, lib.deeds[deedId], settings.tone, prayers, followUps ? perDay / 2 : perDay);
}

/**
 * For each deed: its reminders grouped by reminder day (days without any are skipped). Only those of the
 * deed's main rotation: an occasion's (an odd night of Ramadan, an Arafah eve) walk their own passages.
 */
function byDeed(days: Shown[][]) {
  const out = new Map<string, Shown[][]>();
  for (const shown of days) {
    const today = new Map<string, Shown[]>();
    for (const s of shown) if (!s.occasions?.length) today.set(s.deedId, [...(today.get(s.deedId) ?? []), s]);
    for (const [id, list] of today) out.set(id, [...(out.get(id) ?? []), list]);
  }
  return out;
}

/**
 * Smallest number of reminder days between two showings of the same passage, counted on the deed's own
 * calendar: a reminder day with no reminder (Monday/Thursday fasting in Ramadan or at an Eid) still counts,
 * as it does for the rotation, so a passage never comes back sooner in real time.
 */
function minGap(days: Shown[][], kind?: Shown["kind"]) {
  const last = new Map<string, number>();
  let gap = Infinity;
  for (const list of days) {
    const k = occurrenceIndex(DEED_BY_ID[list[0].deedId].schedule, addDays(START, list[0].day));
    for (const s of list) {
      if (kind && s.kind !== kind) continue;
      const prev = last.get(s.ref);
      if (prev !== undefined && prev !== k) gap = Math.min(gap, k - prev);
      last.set(s.ref, k);
    }
  }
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

test("a user who picks warnings (or virtues) gets only that kind, unless the deed has almost none", () => {
  for (const tone of ["warning", "virtue"] as const) {
    const settings = everything(tone);
    for (const [deedId, days] of byDeed(run(settings))) {
      const sc = DEED_BY_ID[deedId].schedule;
      const prayers = sc.type === "prayer" ? chosenPrayers(settings, deedId) : null;
      const toned = lib.deeds[deedId].filter(
        (p) => p.tone === tone && !p.occasions?.length && (!prayers || !p.prayers?.length || p.prayers.some((x) => prayers.includes(x))),
      );
      const shown = days.flat();
      if (toned.length >= MIN_TONED) assert.ok(shown.every((s) => s.tone === tone), `${tone} ${deedId}: ${shown.find((s) => s.tone !== tone)?.ref} is not a ${tone}`);
    }
  }
});

test("with too few of the picked kind, warnings are joined by virtues and virtues by guidance — never by warnings", () => {
  const near = { warning: ["warning", "virtue"], virtue: ["virtue", "guidance"] } as const;
  let fellBack = 0;
  for (const tone of ["warning", "virtue"] as const) {
    const settings = everything(tone);
    for (const [deedId, days] of byDeed(run(settings))) {
      const sc = DEED_BY_ID[deedId].schedule;
      const prayers = sc.type === "prayer" ? chosenPrayers(settings, deedId) : null;
      const eligible = lib.deeds[deedId].filter((p) => !p.occasions?.length && (!prayers || !p.prayers?.length || p.prayers.some((x) => prayers.includes(x))));
      if (eligible.filter((p) => p.tone === tone).length >= MIN_TONED) continue;
      if (eligible.filter((p) => (near[tone] as readonly string[]).includes(p.tone)).length < MIN_TONED) continue;
      fellBack++;
      const shown = days.flat();
      const odd = shown.find((s) => !(near[tone] as readonly string[]).includes(s.tone));
      assert.ok(!odd, `${tone} ${deedId}: ${odd?.ref} is a ${odd?.tone}`);
    }
  }
  assert.ok(fellBack > 0, "some deed has too few of a kind");
  // the deeds the audit found: riba and neighbours have two virtues, tahajjud one warning, Monday/Thursday fasting none
  for (const [tone, deedId, never] of [["virtue", "riba", "warning"], ["virtue", "neighbours", "warning"], ["warning", "tahajjud", "guidance"], ["warning", "fasting-sunnah", "guidance"]] as const) {
    const shown = byDeed(run(everything(tone))).get(deedId)!.flat();
    assert.ok(shown.length > 0 && shown.every((s) => s.tone !== never), `${tone} ${deedId} shows a ${never}`);
  }
});

test("all kinds: warnings, virtues and guidance all come round", () => {
  for (const [deedId, days] of byDeed(run(everything("both")))) {
    // once a year (zakat): the window holds one or two of its reminders
    if (DEED_BY_ID[deedId].schedule.type === "hijri") continue;
    const kinds = new Set(lib.deeds[deedId].filter((p) => !p.occasions?.length).map((p) => p.tone));
    const shown = new Set(days.flat().map((s) => s.tone));
    for (const k of kinds) assert.ok(shown.has(k), `${deedId}: no ${k} shown in ${DAYS} days`);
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
