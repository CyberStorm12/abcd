/**
 * A dua card's recitation (src/lib/dua-listen.ts, components/duas.tsx): "তিলাওয়াত শুনুন" plays the card's ayahs
 * once and "৩ বার শুনুন" the whole card three times over. The app's legs are walked by the phone's own
 * ListenWalk.java (needs a JDK, skipped without one) and the website's walk in TS: both must give every card's
 * ayahs, in order, no more and no fewer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AYAH_COUNTS } from "@/content/surah-names";
import type { Duas, DuaQuran } from "@/content/duas-types";
import { nativeNext, nativeStart, recitingLine, webFirst, webNext, wholeSurahs, type NativeRun, type Rounds } from "@/lib/dua-listen";
import type { NativePlan, Selection } from "@/lib/listen-plan";

const JDK = spawnSync("javac", ["-version"]).status === 0;
const PO = { token: 7, reciter: "alafasy" as const, translation: "zakaria" as const };
const QULS: Selection[] = [
  { surah: 112, from: 1, to: 4 },
  { surah: 113, from: 1, to: 5 },
  { surah: 114, from: 1, to: 6 },
];

/** Every leg the page hands the phone's player for a card, in order. */
function legs(sels: Selection[], rounds: Rounds): { run: NativeRun; plan: NativePlan }[] {
  const out = [nativeStart("card", sels, rounds, PO)];
  for (let next = nativeNext(out[0].run, PO); next; next = nativeNext(next.run, PO)) {
    out.push(next);
    assert.ok(out.length < 100, "it ends");
  }
  return out;
}

/** The ayahs a card should be heard as: all of them, in order, `rounds` times. */
function expected(sels: Selection[], rounds: Rounds): string[] {
  const once = sels.flatMap((s) => Array.from({ length: s.to - s.from + 1 }, (_, k) => `${s.surah}:${s.from + k}`));
  return Array.from({ length: rounds }, () => once).flat();
}

/** The website's walk. */
function webHeard(sels: Selection[], rounds: Rounds): { heard: string[]; rounds: number[] } {
  const heard: string[] = [];
  const seen: number[] = [];
  for (let w: ReturnType<typeof webNext> = webFirst(sels); w; w = webNext(w, sels, rounds)) {
    heard.push(`${w.step.surah}:${w.step.ayah}`);
    seen.push(w.round);
    assert.ok(heard.length < 2000, "it ends");
  }
  return { heard, rounds: seen };
}

test("a leg ends at the card's own last ayah, never the surah's", () => {
  const one = nativeStart("rabbana", [{ surah: 2, from: 201, to: 201 }], 1, PO);
  assert.deepEqual(
    { surah: one.plan.surah, from: one.plan.from, to: one.plan.to, start: one.plan.start, repeat: one.plan.repeat, after: one.plan.after, meaning: one.plan.meaning },
    { surah: 2, from: 201, to: 201, start: 201, repeat: 1, after: "stop", meaning: false },
  );
  assert.equal(nativeNext(one.run, PO), null, "once: done after it");
  const four = nativeStart("ulul-albab", [{ surah: 3, from: 191, to: 194 }], 1, PO);
  assert.deepEqual([four.plan.from, four.plan.to, four.plan.after], [191, 194, "stop"]);
  // the reciter and the translation are handed on
  assert.equal(four.plan.reciter, "alafasy");
  assert.equal(four.plan.translation, "zakaria");
});

test("the three Quls are one leg the phone goes through by itself, and the card ends after An-Nas", () => {
  assert.ok(wholeSurahs(QULS));
  assert.ok(!wholeSurahs([{ surah: 112, from: 1, to: 4 }, { surah: 114, from: 1, to: 6 }]), "not one after another");
  assert.ok(!wholeSurahs([{ surah: 2, from: 285, to: 286 }]));
  const q = nativeStart("quls", QULS, 3, PO);
  assert.deepEqual([q.plan.surah, q.plan.from, q.plan.to, q.plan.after], [112, 1, 4, "next"]);
  assert.deepEqual(q.run.rest, []);
  assert.equal(q.run.last, 114);
});

test("৩ বার শুনুন: the whole card again from its first, three rounds, then done", () => {
  const sels: Selection[] = [
    { surah: 2, from: 285, to: 286 },
    { surah: 3, from: 8, to: 8 },
  ];
  const all = legs(sels, 3);
  assert.deepEqual(
    all.map((l) => [l.run.round, l.plan.surah, l.plan.from, l.plan.to]),
    [
      [1, 2, 285, 286],
      [1, 3, 8, 8],
      [2, 2, 285, 286],
      [2, 3, 8, 8],
      [3, 2, 285, 286],
      [3, 3, 8, 8],
    ],
  );
  assert.ok(all.every((l) => l.plan.repeat === 1), "each ayah once a round, never three times in turn");
  assert.deepEqual(legs(QULS, 3).map((l) => [l.run.round, l.plan.surah]), [
    [1, 112],
    [2, 112],
    [3, 112],
  ]);
  assert.equal(legs(QULS, 1).length, 1);
});

test("the website's walk: every ayah once a round, the round told", () => {
  const w = webHeard(QULS, 3);
  assert.deepEqual(w.heard, expected(QULS, 3));
  assert.deepEqual([...new Set(w.rounds)], [1, 2, 3]);
  assert.deepEqual(webHeard([{ surah: 2, from: 201, to: 201 }], 3).heard, ["2:201", "2:201", "2:201"]);
  assert.deepEqual(webHeard([{ surah: 3, from: 191, to: 194 }], 1).heard, ["3:191", "3:192", "3:193", "3:194"]);
});

test("the line beside থামান says which of the three times it is", () => {
  assert.equal(recitingLine("মিশারী রাশিদ আল-আফাসি", 1, 1), "তিলাওয়াত: মিশারী রাশিদ আল-আফাসি");
  assert.equal(recitingLine("মিশারী রাশিদ আল-আফাসি", 3, 2), "তিলাওয়াত: মিশারী রাশিদ আল-আফাসি · ৩ বারের ২য় বার");
});

/** Every Quranic card of the dua pages, as QuranCard hands it to the player. */
function cards(): { id: string; sels: Selection[] }[] {
  const duas: Duas = JSON.parse(readFileSync("src/content/generated/duas.json", "utf8"));
  const quran: DuaQuran[] = [...duas.quran, ...duas.adhkar.flatMap((s) => s.items.filter((x): x is DuaQuran => x.kind === "quran"))];
  return quran.map((q) => ({ id: q.id, sels: q.passages.map((p) => ({ surah: p.surah, from: p.from, to: p.to })) }));
}

test("every Quranic card, in the app's player (ListenWalk.java) and on the website: its ayahs, in order, once or three times", { skip: !JDK && "no JDK here" }, () => {
  type Case = { id: string; sels: Selection[]; rounds: Rounds };
  const cases: Case[] = [];
  for (const c of cards()) for (const rounds of [1, 3] as Rounds[]) cases.push({ ...c, rounds });
  // a run of whole surahs that isn't the Quran's end: the phone goes on into the next, the page stops it there
  cases.push({ id: "two-surahs", sels: [{ surah: 112, from: 1, to: 4 }, { surah: 113, from: 1, to: 5 }], rounds: 3 });
  assert.ok(cases.length > 80, `${cases.length} cases`);
  assert.ok(cases.some((c) => c.id === "two-surahs") && cases.some((c) => wholeSurahs(c.sels) && c.sels[0].surah === 112 && c.sels.length === 3), "the Quls are among them");

  const plans = cases.map((c) => legs(c.sels, c.rounds));
  const lines = plans.flat().map(({ plan: p }) => [p.surah, p.from, p.to, p.start, p.repeat, p.after, p.meaning ? 1 : 0, "n".repeat(400)].join(" "));
  const dir = mkdtempSync(join(tmpdir(), "dua-walk-"));
  let out: string[];
  try {
    execFileSync("javac", ["-d", dir, "android/app/src/main/java/app/tazkirah/ListenWalk.java", "tests/java/WalkParity.java"], { stdio: "pipe" });
    out = execFileSync("java", ["-cp", dir, "app.tazkirah.WalkParity"], { input: [AYAH_COUNTS.join(" "), ...lines].join("\n"), encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  let i = 0;
  cases.forEach((c, k) => {
    const heard: string[] = [];
    for (const { plan, run } of plans[k]) {
      // where the phone starts, then each step it takes until it ends or goes on past the card's last surah
      heard.push(`${plan.surah}:${plan.start}`);
      for (const step of out[i++].split(" ")) {
        if (step === "end") break;
        const [surah, ayah] = step.split(":").map(Number);
        if (surah > run.last) break;
        heard.push(`${surah}:${ayah}`);
      }
    }
    assert.deepEqual(heard, expected(c.sels, c.rounds), `${c.id} ×${c.rounds} in the app`);
    assert.deepEqual(webHeard(c.sels, c.rounds).heard, expected(c.sels, c.rounds), `${c.id} ×${c.rounds} on the website`);
  });
});
