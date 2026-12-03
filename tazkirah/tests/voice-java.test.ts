/**
 * Voice control's plain rules on the phone (android/.../VoiceText.java, used by VoicePlugin). The answers' voice
 * leaves out exactly the characters the page counts as Arabic script (src/lib/speech.ts hasArabic), and keeps
 * everything else, its spaces closed up where the Arabic was: on every BMP character, and on a sample of the
 * corpus. Then the sheet's level meter, the recognizer's confidence, and which language packs count for hearing
 * a language without the internet, on their edge cases. A desktop JDK's regex engine, not Android's (ICU) one:
 * this checks the syntax both share. Needs a JDK (skipped without one).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { hasArabic } from "@/lib/speech";

const JDK = spawnSync("javac", ["-version"]).status === 0;
const SKIP = !JDK && "no JDK here";
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const unb64 = (s: string) => Buffer.from(s, "base64").toString("utf8");

/** Compiles VoiceText with its test driver once, and runs cases through it: one answer a line. */
function voiceText(): { run: (lines: string[]) => string[]; done: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "voice-"));
  execFileSync("javac", ["-d", dir, "android/app/src/main/java/app/tazkirah/VoiceText.java", "tests/java/VoiceParity.java"], { stdio: "pipe" });
  return {
    run: (lines) => {
      const out = execFileSync("java", ["-cp", dir, "app.tazkirah.VoiceParity"], {
        input: lines.join("\n") + "\n",
        encoding: "utf8",
        maxBuffer: 256 << 20,
        stdio: ["pipe", "pipe", "pipe"],
      }).split("\n");
      assert.equal(out.pop(), "");
      assert.equal(out.length, lines.length);
      return out;
    },
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** The text as the phone's voice should get it: no Arabic (as the page counts it), spaces closed up, Java's trim. */
function expected(text: string): string {
  const kept = [...text].filter((ch) => !hasArabic(ch)).join("");
  return kept
    .replace(/[ \t ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/^[\u0000- ]+|[\u0000- ]+$/g, "");
}

test("the answers' voice leaves out the characters the page counts as Arabic, and only those", { skip: SKIP }, () => {
  const java = voiceText();
  try {
    const ranges: string[] = [];
    let start = -1;
    for (let c = 0; c <= 0x10000; c++) {
      const out = c < 0x10000 && (c < 0xd800 || c > 0xdfff) && hasArabic(String.fromCharCode(c));
      if (out && start < 0) start = c;
      if (!out && start >= 0) {
        const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");
        ranges.push(`${hex(start)}-${hex(c - 1)}`);
        start = -1;
      }
    }
    assert.deepEqual(ranges, ["0600-06FF", "0750-077F", "08A0-08FF", "FB50-FDFF", "FE70-FEFF"]);
    assert.equal(java.run(["arabic"])[0], ranges.join(" "));
  } finally {
    java.done();
  }
});

test("an answer keeps all but its Arabic, on a sample of the corpus and the awkward cases", { skip: SKIP }, () => {
  const db = new Database("data/corpus.db", { readonly: true });
  const texts: string[] = [
    "নবী ﷺ বলেছেন",
    "قَالَ النَّبِيُّ ﷺ بِالصَّلاَةِ নবী ﷺ বলেছেন",
    "قَالَ",
    "Say: قُلْ هُوَ اللَّهُ أَحَدٌ — He is Allah",
    "  সালাত \n ٱلصَّلَاةُ \n  যাকাত ",
    "আয়াতুল কুরসি (২:২৫৫)।\nপরের নামাজ আসর, ৩:৪০।",
    " এশা  কখন?\t",
    "",
    "😀 দোয়া ﷽ শেষ",
  ];
  let withArabic = 0;
  for (const h of db.prepare("SELECT bn, ar FROM hadith WHERE bn IS NOT NULL AND bn != '' AND id % 40 = 0").all() as { bn: string; ar: string | null }[]) {
    texts.push(h.bn);
    if (h.ar) texts.push(h.ar);
    if (hasArabic(h.bn)) withArabic++;
  }
  for (const a of db.prepare("SELECT ar, bn_zakaria, en_sahih FROM ayah WHERE id % 25 = 0").all() as Record<string, string | null>[])
    for (const t of Object.values(a)) if (t) texts.push(t);
  db.close();
  assert.ok(texts.length > 1500, String(texts.length));
  assert.ok(withArabic > 20, String(withArabic));

  const java = voiceText();
  try {
    const out = java.run(texts.map((t) => `strip\t${b64(t)}`)).map(unb64);
    texts.forEach((t, i) => {
      assert.equal(out[i], expected(t), t.slice(0, 80));
      assert.ok(!hasArabic(out[i]), t.slice(0, 80));
    });
    assert.equal(out[0], "নবী বলেছেন");
    assert.equal(out[1], "নবী বলেছেন");
    assert.equal(out[2], "");
    assert.equal(out[3], "Say: — He is Allah");
    assert.equal(out[4], "সালাত\n\nযাকাত");
    assert.equal(out[5], texts[5]);
    assert.equal(out[6], "এশা কখন?");
  } finally {
    java.done();
  }
});

test("the level meter, the recognizer's confidence and the offline language packs, on their edge cases", { skip: SKIP }, () => {
  const levels: [string, number][] = [
    ["NaN", 0],
    ["-10", 0],
    ["-2", 0],
    ["0", 0.17],
    ["1", 0.25],
    ["4", 0.5],
    ["7", 0.75],
    ["10", 1],
    ["15", 1],
  ];
  // [scores ("none": not told), version, confidence]
  const confidences: [string, number, number | null][] = [
    ["none", 0, null],
    ["", 0, null],
    ["0.9,0.5", 0, 0.9],
    ["0.9,0.5", 1, 0.5],
    ["0.9", 1, null],
    ["0.9", -1, null],
    ["-1", 0, null],
    ["NaN", 0, null],
    ["1.5", 0, 1],
    ["0.12345", 0, 0.123],
    ["0", 0, 0],
  ];
  // [tag, installed, pending, supported, answer]: the tag's own country first, then its language alone
  const offline: [string, string, string, string, string][] = [
    ["bn-BD", "bn-BD", "", "", "installed"],
    ["bn-BD", "bn-IN", "", "bn-BD", "available"],
    ["bn-BD", "bn-IN", "", "", "installed"],
    ["bn-BD", "", "bn_BD", "", "available"],
    ["bn-BD", "BN-bd", "", "", "installed"],
    ["bn-BD", "", "", "bn", "available"],
    ["bn-BD", "en-US", "", "hi-IN,fr-FR", "none"],
    ["bn-BD", "", "", "", "none"],
    ["en-IN", "en-US", "", "en-IN", "available"],
    ["en-IN", "en-US", "", "", "installed"],
    ["en-IN", "", "", "en-US,en-GB", "available"],
    ["", "bn-BD", "", "", "none"],
  ];
  const java = voiceText();
  try {
    const out = java.run([
      ...levels.map(([v]) => `level\t${v}`),
      ...confidences.map(([s, i]) => `confidence\t${s}\t${i}`),
      ...offline.map(([tag, a, b, c]) => `offline\t${tag}\t${a}\t${b}\t${c}`),
    ]);
    levels.forEach(([v, want], i) => assert.equal(Number(out[i]), want, `level ${v}`));
    confidences.forEach(([s, i, want], k) => {
      const got = out[levels.length + k];
      assert.equal(got === "null" ? null : Number(got), want, `confidence ${s} #${i}`);
    });
    offline.forEach(([tag, a, b, c, want], k) => assert.equal(out[levels.length + confidences.length + k], want, `${tag}: ${a} | ${b} | ${c}`));
  } finally {
    java.done();
  }
});
