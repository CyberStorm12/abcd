/**
 * The phone's listening (android/.../ListenWalk.java, what RecitationService plays with the screen off) goes in the
 * same order as the page's (src/lib/listen-plan.ts nextStep, skipStep): repeats, the meaning after an ayah, পরেরটি
 * and আগেরটি, and the end of a selection (stop, again, the next surah). Both are run on the same scenarios; the
 * Java side needs a JDK (skipped without one).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AYAH_COUNTS } from "@/content/surah-names";
import { firstStep, nextStep, skipStep, type After, type ListenPrefs, type Repeat, type Selection } from "@/lib/listen-plan";

const JDK = spawnSync("javac", ["-version"]).status === 0;

/** The page's walk, printed as WalkParity prints the phone's. */
function walk(start: Selection, ayah: number, prefs: ListenPrefs, ops: string): string {
  let sel = start;
  let step = firstStep(sel, ayah);
  const out: string[] = [];
  for (const op of ops) {
    const r = op === "n" ? nextStep(step, sel, prefs) : skipStep(step, sel, op === "+" ? 1 : -1, prefs);
    if (!r) {
      out.push("end");
      break;
    }
    ({ step, sel } = r);
    out.push(`${step.surah}:${step.ayah}:${step.rep}:${step.part === "meaning" ? "m" : "r"}`);
  }
  return out.join(" ");
}

/** A small seeded generator, so a failure can be run again. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test("the phone's listening goes ayah by ayah in the page's order: repeats, meaning, পরেরটি/আগেরটি, and each end", { skip: !JDK && "no JDK here" }, () => {
  const rnd = random(20261203);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
  type Scenario = { sel: Selection; ayah: number; prefs: ListenPrefs; ops: string };
  const scenarios: Scenario[] = [
    // the Quran's very end, going on: it stops; Al-Baqarah's end going on: Al-Imran from its start
    { sel: { surah: 114, from: 1, to: 6 }, ayah: 6, prefs: { repeat: 1, after: "next", meaning: false, rate: 1 }, ops: "nn" },
    { sel: { surah: 2, from: 280, to: 286 }, ayah: 286, prefs: { repeat: 3, after: "next", meaning: true, rate: 1 }, ops: "nnnnnnn" },
    { sel: { surah: 1, from: 3, to: 7 }, ayah: 3, prefs: { repeat: 1, after: "again", meaning: false, rate: 1 }, ops: "nnnnnnnn--+" },
  ];
  for (let i = 0; i < 400; i++) {
    const surah = 1 + Math.floor(rnd() * 114);
    const total = AYAH_COUNTS[surah - 1];
    // mostly to the surah's end (as the reader starts one), sometimes a part of it
    const to = rnd() < 0.7 ? total : 1 + Math.floor(rnd() * total);
    const from = 1 + Math.floor(rnd() * to);
    const ayah = from + Math.floor(rnd() * (to - from + 1));
    const prefs: ListenPrefs = { repeat: pick<Repeat>([1, 3, 5]), after: pick<After>(["stop", "again", "next"]), meaning: rnd() < 0.5, rate: 1 };
    let ops = "";
    for (let k = 0; k < 40; k++) ops += rnd() < 0.7 ? "n" : rnd() < 0.5 ? "+" : "-";
    scenarios.push({ sel: { surah, from, to }, ayah, prefs, ops });
  }
  const dir = mkdtempSync(join(tmpdir(), "walk-"));
  try {
    execFileSync("javac", ["-d", dir, "android/app/src/main/java/app/tazkirah/ListenWalk.java", "tests/java/WalkParity.java"], { stdio: "pipe" });
    const input = [
      AYAH_COUNTS.join(" "),
      ...scenarios.map((s) => [s.sel.surah, s.sel.from, s.sel.to, s.ayah, s.prefs.repeat, s.prefs.after, s.prefs.meaning ? 1 : 0, s.ops].join(" ")),
    ].join("\n");
    const out = execFileSync("java", ["-cp", dir, "app.tazkirah.WalkParity"], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).split("\n");
    scenarios.forEach((s, i) => assert.equal(out[i], walk(s.sel, s.ayah, s.prefs, s.ops), JSON.stringify(s)));
    // the scenarios reach every kind of end
    const all = out.join(" ");
    assert.match(all, /end/);
    assert.match(all, /:m/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
