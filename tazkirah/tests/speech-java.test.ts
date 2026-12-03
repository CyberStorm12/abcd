/**
 * The speech rules (src/lib/speech.ts) read alike in JavaScript and in Java, where the phone applies them itself
 * (SpeechRules, for a reminder's reading and the next surah's meanings with the screen off): tests/java/SpeechParity
 * runs them through java.util.regex as SpeechRules.apply does, on the texts each rule touches and a sample of the
 * whole corpus. A desktop JDK's engine, not Android's (ICU-based) one: this checks the syntax both share, and the
 * phone is still to be tried itself. Skipped without a JDK.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import Database from "better-sqlite3";
import { speakable, SPEECH_RULES } from "@/lib/speech";

const JAVA = spawnSync("java", ["-version"]).status === 0;
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const unb64 = (s: string) => Buffer.from(s, "base64").toString("utf8");

test("Java reads the speech rules as JavaScript does, on every rule's texts and a sample of the corpus", { skip: !JAVA && "no JDK here" }, () => {
  const db = new Database("data/corpus.db", { readonly: true });
  const texts: string[] = [];
  for (const h of db.prepare("SELECT bn FROM hadith WHERE bn IS NOT NULL AND bn != ''").all() as { bn: string }[]) texts.push(h.bn);
  for (const a of db.prepare("SELECT bn_zakaria, bn_taisirul, bn_muhiuddin FROM ayah").all() as Record<string, string | null>[])
    for (const t of Object.values(a)) if (t) texts.push(t);
  db.close();
  // every 25th text, and for each rule up to 30 texts it matches
  const chosen = new Set<number>();
  texts.forEach((_, i) => i % 25 === 0 && chosen.add(i));
  for (const [pattern] of SPEECH_RULES) {
    const re = new RegExp(pattern);
    let n = 0;
    for (let i = 0; i < texts.length && n < 30; i++) {
      if (re.test(texts[i].normalize("NFC"))) {
        chosen.add(i);
        n++;
      }
    }
  }
  const vectors = [...chosen].map((i) => texts[i]);
  vectors.push("নবী ﷺ বলেছেন", "قَالَ النَّبِيُّ ﷺ بِالصَّلاَةِ নবী ﷺ বলেছেন", "‘উমার (রাঃ)একদিন", "চল্লিশ (দিন/মাস/বছর) দাঁড়িয়ে", "قَالَ");
  const input = [String(SPEECH_RULES.length), ...SPEECH_RULES.flatMap(([p, r]) => [b64(p), b64(r)]), ...vectors.map(b64)].join("\n");
  const out = execFileSync("java", ["tests/java/SpeechParity.java"], { input, encoding: "utf8", maxBuffer: 256 << 20, stdio: ["pipe", "pipe", "pipe"] })
    .split("\n")
    .map(unb64);
  assert.ok(vectors.length > 2000, String(vectors.length));
  vectors.forEach((t, i) => {
    const js = speakable(t).trim();
    assert.equal(out[i], /[ঀ-৿]/.test(js) ? js : "", t.slice(0, 80));
  });
});
