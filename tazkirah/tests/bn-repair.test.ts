/**
 * The repairs every Bengali source text goes through (scripts/data/errata.ts), and the corpus built with
 * them (run `npm run data:build` first).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { repairBnMarks } from "../scripts/data/errata";
import { corpus } from "@/server/corpus";

test("Assamese letters become the Bengali ones meant", () => {
  // ৰ and ৱ for র, wherever they stand
  assert.equal(repairBnMarks("গ্ৰহণ"), "গ্রহণ");
  assert.equal(repairBnMarks("আবূ হুৱায়রা (রাঃ)"), "আবূ হুরায়রা (রাঃ)");
  assert.equal(repairBnMarks("সৰ্প"), "সর্প");
  // the listed words, where the letter stood for a ব or a ন্ব
  assert.equal(repairBnMarks("আৰূ ঈসা ৰলেন"), "আবূ ঈসা বলেন");
  assert.equal(repairBnMarks("ওয়াল জুৱ্\u200Cনি"), "ওয়াল জুব্\u200Cনি");
  assert.equal(repairBnMarks("রাগাৱিত ব্যক্তির"), "রাগান্বিত ব্যক্তির");
  assert.equal(repairBnMarks("(অাৰু হানীফ"), "(আবু হানীফ");
  // a listed word inside a longer one is left to the letter rule
  assert.equal(repairBnMarks("এৰংও"), "এরংও");
  // the danda, and অ + া for আ
  assert.equal(repairBnMarks("গুনাহ৷"), "গুনাহ।");
  assert.equal(repairBnMarks("অাল্লাহ"), "আল্লাহ");
});

test("the repairs are idempotent and leave clean text alone", () => {
  const clean = "নিশ্চয় আল্লাহ ধৈর্যশীলদের সাথে আছেন।";
  assert.equal(repairBnMarks(clean), clean);
  for (const s of ["গ্ৰহণ", "আৰূ ঈসা", "জুৱ্\u200Cনি", "অাৰু", "৷"]) {
    const once = repairBnMarks(s);
    assert.equal(repairBnMarks(once), once);
  }
});

test("no Bengali text in the corpus keeps an Assamese letter", () => {
  const db = corpus();
  const like = (col: string) => `instr(${col}, char(2544)) OR instr(${col}, char(2545)) OR instr(${col}, char(2551)) OR instr(${col}, char(2437, 2494))`;
  const ayahs = db.prepare(`SELECT COUNT(*) n FROM ayah WHERE ${like("bn_zakaria")} OR ${like("bn_taisirul")} OR ${like("bn_muhiuddin")}`).get() as { n: number };
  const hadith = db.prepare(`SELECT COUNT(*) n FROM hadith WHERE ${like("bn")}`).get() as { n: number };
  assert.equal(ayahs.n, 0);
  assert.equal(hadith.n, 0);
  // and the words they hid are found: the Isra ayah, and a common word search used to miss
  const isra = db.prepare(`SELECT bn_zakaria FROM ayah WHERE surah = 17 AND ayah = 1`).get() as { bn_zakaria: string };
  assert.match(isra.bn_zakaria, /রাতে ভ্রমণ করালেন/);
  const found = db.prepare(`SELECT COUNT(*) n FROM ayah WHERE instr(bn_zakaria, 'গ্রহণ')`).get() as { n: number };
  assert.ok(found.n >= 45);
});

test("an Assamese ৰ read as র never names the Prophet ﷺ 'নারী' (woman)", () => {
  const db = corpus();
  const bn = (c: string, r: string) => (db.prepare(`SELECT bn FROM hadith WHERE collection = ? AND ref = ?`).get(c, r) as { bn: string }).bn.normalize("NFC");
  assert.ok(bn("tirmidhi", "781").includes("নবী সাল্লাল্লাহু".normalize("NFC")));
  assert.ok(bn("tirmidhi", "1046").includes("নবী সাল্লাল্লাহু".normalize("NFC")));
  assert.ok(bn("tirmidhi", "3404").includes("নায়ীর".normalize("NFC")), "الروض النضير");
  assert.ok(bn("muslim", "1555c").includes("নবী সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম বলেছেনঃ".normalize("NFC")));
  const woman = (db.prepare(`SELECT collection, ref, bn FROM hadith WHERE instr(bn, 'নারী')`).all() as { collection: string; ref: string; bn: string }[])
    .filter((h) => /নারী\s*\(?\s*(?:সাল্লাল্লাহু|সাঃ|সা\.)/u.test(h.bn.normalize("NFC")));
  assert.deepEqual(woman.map((h) => `${h.collection}:${h.ref}`), []);
});

test("a merged number keeps the gradings the source gave under any of its numbers", () => {
  const db = corpus();
  const row = (c: string, r: string) => db.prepare(`SELECT grade_class, grades FROM hadith WHERE collection = ? AND ref = ?`).get(c, r) as { grade_class: string; grades: string };
  const nasai4939 = row("nasai", "4939");
  assert.equal(nasai4939.grade_class, "sahih");
  assert.ok(JSON.parse(nasai4939.grades).some((g: { name: string }) => g.name === "Al-Albani"));
  assert.ok(JSON.parse(row("nasai", "353").grades).length >= 3);
});
