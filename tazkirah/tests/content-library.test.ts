/**
 * The reminder library (src/content/generated/library.json) against its sources: the passage lists,
 * the reviewed corrections of scripts/data/errata.ts and the deed catalog. Needs data/corpus.db.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Library, LibraryPassage } from "@/content/library-types";
import { DEEDS } from "@/content/deeds";
import { resolveRef } from "@/server/corpus";
import { BN_ERRATA, applyBnErrata, repairBnMarks } from "../scripts/data/errata";

const lib: Library = JSON.parse(readFileSync("src/content/generated/library.json", "utf8"));
const DIR = "src/content/passages";
const all = Object.entries(lib.deeds).flatMap(([deed, ps]) => ps.map((p) => ({ deed, p })));
const find = (deed: string, ref: string) => lib.deeds[deed]?.find((p) => p.ref === ref);

/** Every Bengali text a reminder can show for a passage. */
function shownTexts(p: LibraryPassage): [string, string][] {
  const out: [string, string][] = [["bn", p.bn]];
  if (p.excerpt) out.push(["excerpt", p.excerpt]);
  for (const a of p.bnAyahs ?? []) out.push([`${a.n} Zakaria`, a.bn], [`${a.n} Taisirul`, a.bnTaisirul], [`${a.n} Muhiuddin`, a.bnMuhiuddin]);
  return out;
}

test("a correction applies once, and applying it again changes nothing", () => {
  const src = "আর আপনি তেদের জন্য দো’আ করুন। আপনার দো’আ তো তোদের জন্য প্রশান্তি কর। ‘সদকা’ গ্রহন করুন।";
  const fixed = applyBnErrata("zakaria:9:103", src);
  assert.equal(fixed, "আর আপনি তাদের জন্য দো’আ করুন। আপনার দো’আ তো তাদের জন্য প্রশান্তিকর। ‘সদকা’ গ্রহণ করুন।");
  assert.equal(applyBnErrata("zakaria:9:103", fixed), fixed);
  assert.throws(() => applyBnErrata("zakaria:9:103", fixed, true), /no longer matches/); // the build always starts from the source
  assert.throws(() => applyBnErrata("zakaria:9:103", "অন্য কোনো লেখা"), /no longer matches/);
  assert.equal(applyBnErrata("zakaria:1:1", src), src);
  for (const [key, pairs] of Object.entries(BN_ERRATA)) {
    for (const [wrong, right] of pairs) assert.ok(!right.includes(wrong), `${key}: "${right}" contains "${wrong}"`);
  }
});

test("signs typed in an impossible order are repaired without changing a letter", () => {
  const cases: [string, string][] = [
    ["তার নাম অনুুগত বান্দাদের", "তার নাম অনুগত বান্দাদের"],
    ["তুমি মিথ্যা বলছাে।", "তুমি মিথ্যা বলছো।"],
    ["রুকূ‘ ও সিজদা্ ঠিকমত", "রুকূ‘ ও সিজদা ঠিকমত"],
    ["সিজদাা্য়", "সিজদায়"],
    ["তোমরা চক্রবৃ্দ্ধি হারে", "তোমরা চক্রবৃদ্ধি হারে"],
    ["তিনি বললেন ঃ মুশরিকদের", "তিনি বললেনঃ মুশরিকদের"],
    ["ইল্লি\u{AD}ন-এ", "ইল্লিন-এ"],
  ];
  for (const [broken, fixed] of cases) {
    assert.equal(repairBnMarks(broken), fixed);
    assert.equal(repairBnMarks(fixed), fixed);
  }
  const clean = "রাসূলুল্লাহ সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম বলেছেনঃ যে ব্যক্তি সিংহের মত সাহসী, সে যাঁতা ঘোরায়। (বুখারী ৫৯৭)";
  assert.equal(repairBnMarks(clean), clean);
});

test("the library is generated from the passage lists (npm run data:reminders)", () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".json"));
  const deeds = new Set(files.map((f) => f.replace(/\.json$/, "").split(".")[0]));
  assert.deepEqual([...deeds].sort(), Object.keys(lib.deeds).sort());
  for (const deed of deeds) {
    const listed = files
      .filter((f) => f.replace(/\.json$/, "").split(".")[0] === deed)
      .sort()
      .flatMap((f) => JSON.parse(readFileSync(path.join(DIR, f), "utf8")) as { ref: string; tone: string; excerpt?: string }[]);
    const built = lib.deeds[deed];
    assert.deepEqual(
      built.map((p) => [p.ref, p.tone, p.excerpt]),
      listed.map((p) => [p.ref, p.tone, p.excerpt?.normalize("NFC") ?? null]),
      `${deed}: regenerate the library`,
    );
  }
});

test("reminders show no broken Bengali, glosses or uncorrected slips", () => {
  for (const { deed, p } of all) {
    for (const [field, text] of shownTexts(p)) {
      const where = `${deed} ${p.ref} ${field}`;
      assert.equal(text, text.normalize("NFC"), where);
      assert.doesNotMatch(text, /[\u{9BE}-\u{9CC}\u{9D7}][\u{9BE}-\u{9CD}\u{9D7}]/u, `${where}: signs out of order`);
      assert.doesNotMatch(text, /(?:^|[\s(‘“"'])[\u{981}-\u{983}\u{9BC}\u{9BE}-\u{9CD}\u{9D7}]/u, `${where}: a word starts with a sign`);
      assert.doesNotMatch(text, /\d{3,5};|&#?\w+;|\u{AD}/u, `${where}: encoding debris`);
      assert.doesNotMatch(text, /\((?:[\u{980}-\u{9E5}\u{9F0}-\u{9FF}]+\/)+[\u{980}-\u{9E5}\u{9F0}-\u{9FF}]+\)/u, `${where}: spelling gloss`);
    }
  }
  // every reviewed correction that concerns a reminder passage is in the library
  for (const [key, pairs] of Object.entries(BN_ERRATA)) {
    const [a, b, c] = key.split(":");
    const texts = /^(zakaria|taisirul|muhiuddin)$/.test(a)
      ? all.flatMap(({ p }) => (p.bnAyahs ?? []).filter((x) => p.ref.startsWith(`q:${b}:`) && x.n === Number(c)).map((x) => (a === "zakaria" ? x.bn : a === "taisirul" ? x.bnTaisirul : x.bnMuhiuddin)))
      : all.filter(({ p }) => p.ref === `${a}:${b}`).map(({ p }) => p.bn);
    for (const text of texts) for (const [wrong, right] of pairs) {
      assert.ok(!text.includes(wrong) && text.includes(right), `${key}: "${wrong}" → "${right}"`);
    }
  }
});

test("reminders cite the number a narration is held under, never a merged one", () => {
  for (const { deed, p } of all) {
    if (p.kind !== "hadith") continue;
    const r = resolveRef(p.ref);
    assert.ok(r && r.kind === "hadith", `${deed} ${p.ref}`);
    assert.equal(r.hadith.alias, undefined, `${deed} ${p.ref} is merged into ${r.hadith.ref}`);
  }
});

test("the audited passages stay as reviewed", () => {
  // Muhiuddin 37:33: punishment, not peace (في العذاب); 37:35 no stray vowel sign
  const q37 = find("arrogance", "q:37:33-35")!;
  assert.match(q37.bnAyahs![0].bnMuhiuddin, /শাস্তিতে/);
  assert.match(q37.bnAyahs![2].bnMuhiuddin, /উপাস্য নেই/);
  // a companion's own words name the companion
  assert.match(find("salawat", "tirmidhi:486")!.excerpt!, /^উমার ইবনুল খাত্তাব \(রাঃ\)/);
  assert.match(find("hijab", "bukhari:4758")!.excerpt!, /^‘আয়িশাহ \(রাঃ\)/);
  // a stated consequence is a warning; a ruling with a benefit is not
  for (const [deed, ref] of [["gaze", "q:41:20"], ["jamaah", "muslim:438a"], ["adhkar", "abudawud:4855"]]) assert.equal(find(deed, ref)?.tone, "warning", ref);
  assert.equal(find("intoxicants", "q:2:219")?.tone, "guidance");
  // off-topic, unattributed or misleadingly cut passages stay out
  const removed: [string, string][] = [
    ["backbiting", "abudawud:4908"], ["tahajjud", "q:3:113"], ["fasting-sunnah", "bukhari:2006"], ["fasting-sunnah", "abudawud:2431"],
    ["salah", "tirmidhi:2653"], ["arrogance", "abudawud:5116"], ["istighfar", "bukhari:6306"],
  ];
  for (const [deed, ref] of removed) assert.equal(find(deed, ref), undefined, `${deed} ${ref}`);
});

test("deed descriptions use Bengali digits and promise only what the schedule does", () => {
  const WEEKDAYS: Record<string, number> = { রবিবার: 0, সোমবার: 1, মঙ্গলবার: 2, বুধবার: 3, বৃহস্পতিবার: 4, শুক্রবার: 5, শনিবার: 6 };
  for (const d of DEEDS) {
    for (const text of [d.title, d.blurb, d.note ?? ""]) {
      assert.doesNotMatch(text, /[0-9]|\b(?:AM|PM)\b/i, `${d.id}: ${text}`);
      assert.doesNotMatch(text, /জোহর/, `${d.id}: the app spells it যোহর`);
    }
    const days = d.schedule.type === "prayer" || d.schedule.type === "time" ? d.schedule.days : undefined;
    for (const [name, day] of Object.entries(WEEKDAYS)) {
      if (d.blurb.includes(name)) assert.ok(days?.includes(day), `${d.id}: "${d.blurb}" names ${name}, but the schedule has no such day`);
    }
  }
});

test("the reminder validator passes on the passage lists and the corpus", () => {
  const run = spawnSync(process.execPath, ["--import", "tsx", "scripts/data/reminders.ts", "--check"], { encoding: "utf8" });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`.slice(-3000));
});
