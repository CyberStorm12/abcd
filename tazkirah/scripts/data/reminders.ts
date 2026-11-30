/**
 * Validates the deed catalog against the corpus and writes the verbatim
 * reminder library to src/content/generated/library.json.
 *
 * Fails the build if any passage:
 *   - does not exist in the corpus,
 *   - is a hadith not graded sahih/hasan, graded weak by as many scholars as sound (or very
 *     weak / fabricated by any), or has no Bengali translation,
 *   - has an excerpt that is not an exact substring of the Bengali source text
 *     (hadith always need one: it is what the lock screen shows),
 *   - repeats inside its deed: the same ref, another lettered chain of the same
 *     hadith (muslim:82a / muslim:82b) or an overlapping Quran range,
 *   - (full run) shows the same text as a passage of another deed, so someone who
 *     picks several deeds never gets the same quote twice.
 * Hadith whose Arabic text largely matches another listed hadith are reported
 * for a human look (same narration in two collections), without failing.
 *
 *   npm run data:reminders                     write the library + short report
 *   REPORT=full npm run data:reminders         print every text for human review
 *   DEEDS=salah,jamaah npx tsx scripts/data/reminders.ts   check only these deeds, write nothing
 *
 * Passages come from src/content/passages/<deed>.json (references only).
 *   npx tsx scripts/data/reminders.ts --check  check everything, write nothing
 */
import { writeFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DEEDS, type Passage } from "@/content/deeds";
import { resolveRef } from "@/server/corpus";
import { citeBn } from "@/lib/citation";
import { normalizeArabic, toArabicDigits } from "@/lib/arabic";
import type { LibraryPassage, Library } from "@/content/library-types";

const MIN_EXCERPT = 20;
const MAX_EXCERPT = 320;
/** Quran passages longer than this need an excerpt for the lock screen. */
const LONG_QURAN = 450;
const SIMILAR = 0.6;
const WEAK = /da.?if|weak/i;
const SEVERE = /very\s*da.?if|mawdu|fabricat|munkar|ba+til/i;

const errors: string[] = [];
const notes: string[] = [];
const library: Library = { generatedAt: new Date().toISOString(), deeds: {} };
const full = process.env.REPORT === "full";
const nfc = (s: string) => s.normalize("NFC");

const only = process.env.DEEDS ? new Set(process.env.DEEDS.split(",")) : null;
const checkOnly = process.argv.includes("--check");
if (only) for (const id of only) if (!DEEDS.some((d) => d.id === id)) errors.push(`unknown deed "${id}"`);

/** Passages of a deed: content/passages/<deed>.json (and <deed>.<part>.json, if split). */
const PASSAGES_DIR = path.resolve(process.env.PASSAGES_DIR ?? "src/content/passages");
const passageFiles = readdirSync(PASSAGES_DIR).filter((f) => f.endsWith(".json")).sort();
for (const f of passageFiles) {
  const id = f.replace(/\.json$/, "").split(".")[0];
  if (!DEEDS.some((d) => d.id === id)) errors.push(`content/passages/${f}: no deed "${id}"`);
}
function passagesOf(deedId: string): Passage[] {
  const out: Passage[] = [];
  for (const f of passageFiles.filter((f) => f.replace(/\.json$/, "").split(".")[0] === deedId)) {
    try {
      const list = JSON.parse(readFileSync(path.join(PASSAGES_DIR, f), "utf8"));
      if (!Array.isArray(list)) throw new Error("not an array");
      for (const p of list) {
        const ok =
          p && typeof p.ref === "string" && ["warning", "virtue", "guidance"].includes(p.tone) &&
          (p.excerpt === undefined || typeof p.excerpt === "string") &&
          (p.prayers === undefined || (Array.isArray(p.prayers) && p.prayers.length > 0)) &&
          Object.keys(p).every((k) => ["ref", "tone", "excerpt", "prayers"].includes(k));
        if (ok) out.push(p);
        else errors.push(`content/passages/${f}: malformed entry ${JSON.stringify(p).slice(0, 120)}`);
      }
    } catch (err) {
      errors.push(`content/passages/${f}: ${(err as Error).message}`);
    }
  }
  return out;
}

const ayahKeys = (ref: string) => {
  const m = /^q:(\d+):(\d+)(?:-(\d+))?$/.exec(ref);
  if (!m) return [];
  const [s, a, b] = [Number(m[1]), Number(m[2]), Number(m[3] ?? m[2])];
  return Array.from({ length: b - a + 1 }, (_, i) => `${s}:${a + i}`);
};
/** muslim:82a and muslim:82b are two chains of one hadith. */
const hadithBase = (ref: string) => /^([a-z]+):(\d+)/.exec(ref)?.slice(1, 3).join(":") ?? ref;
/** Word 4-grams of the latter part of the Arabic text, where the wording (not the chain) is. */
function matnGrams(ar: string) {
  const w = normalizeArabic(ar).split(" ").filter(Boolean);
  const out = new Set<string>();
  for (let i = Math.floor(w.length * 0.4); i + 4 <= w.length; i++) out.add(w.slice(i, i + 4).join(" "));
  return out;
}
function overlap(a: Set<string>, b: Set<string>) {
  const [s, l] = a.size < b.size ? [a, b] : [b, a];
  if (s.size < 6) return 0;
  let k = 0;
  for (const g of s) if (l.has(g)) k++;
  return k / s.size;
}

type Shown = { deed: string; ref: string; ayahs: string[]; base: string | null; excerpt: string | null; grams: Set<string> | null };
const shown: Shown[] = [];

for (const deed of DEEDS) {
  if (only && !only.has(deed.id)) continue;
  const out: LibraryPassage[] = [];
  if (full) console.log(`\n══════ ${deed.id} — ${deed.title}`);
  const mine: Shown[] = [];
  const sc = deed.schedule;
  for (const p of passagesOf(deed.id)) {
    const where = `${deed.id}: ${p.ref}`;
    const r = resolveRef(p.ref);
    if (!r) {
      errors.push(`${where} not found in corpus`);
      continue;
    }
    if (p.prayers?.length) {
      if (sc.type !== "prayer") errors.push(`${where} has prayer tags, but ${deed.id} is not reminded at prayer times`);
      else for (const pr of p.prayers) if (!sc.prayers.includes(pr)) errors.push(`${where} is tagged ${pr}, which ${deed.id} is never reminded at`);
    }
    if (p.excerpt !== undefined && (p.excerpt.length < MIN_EXCERPT || p.excerpt.length > MAX_EXCERPT)) {
      errors.push(`${where} excerpt is ${p.excerpt.length} characters (keep it ${MIN_EXCERPT}–${MAX_EXCERPT})`);
    }
    let item: LibraryPassage;
    let me: Shown;
    if (r.kind === "quran") {
      const bnText = r.ayahs.map((a) => a.bn_zakaria).join(" ");
      if (p.excerpt && !nfc(bnText).includes(nfc(p.excerpt))) errors.push(`${where} excerpt is not verbatim`);
      if (!p.excerpt && bnText.length > LONG_QURAN) errors.push(`${where} is ${bnText.length} characters; give it an excerpt`);
      item = {
        ref: p.ref,
        kind: "quran",
        tone: p.tone,
        prayers: p.prayers,
        citation: citeBn(p.ref),
        ar: r.ayahs.map((a) => `${a.ar} ۝${toArabicDigits(a.ayah)}`).join(" "),
        bn: bnText,
        bnAyahs: r.ayahs.map((a) => ({ n: a.ayah, ar: a.ar, bn: a.bn_zakaria, bnTaisirul: a.bn_taisirul, bnMuhiuddin: a.bn_muhiuddin, en: a.en_sahih })),
        en: r.ayahs.map((a) => a.en_sahih).join(" "),
        excerpt: p.excerpt ?? null,
        grade: null,
      };
      me = { deed: deed.id, ref: p.ref, ayahs: ayahKeys(p.ref), base: null, excerpt: p.excerpt ?? null, grams: null };
    } else {
      const h = r.hadith;
      if (!(h.grade_class === "sahih" || h.grade_class === "hasan")) {
        errors.push(`${where} is graded "${h.grade_class}" (${h.grades.map((g) => `${g.name}: ${g.grade}`).join("; ")})`);
      } else if (h.grades.length) {
        // a reminder states it as the Prophet's ﷺ words: the scholars who grade it sound must outnumber
        // those who grade it weak, and none may call it very weak, fabricated or munkar
        const severe = h.grades.filter((g) => SEVERE.test(g.grade));
        const weak = h.grades.filter((g) => WEAK.test(g.grade) || SEVERE.test(g.grade)).length;
        if (severe.length || weak >= h.grades.length - weak) {
          errors.push(`${where} is graded weak by as many scholars as sound (${h.grades.map((g) => `${g.name}: ${g.grade}`).join("; ")}) — not used`);
        }
      }
      if (!h.bn) errors.push(`${where} has no Bengali translation`);
      if (!p.excerpt) errors.push(`${where} needs an excerpt (the sentence the notification shows)`);
      else if (!nfc(h.bn ?? "").includes(nfc(p.excerpt))) errors.push(`${where} excerpt is not verbatim`);
      item = {
        ref: p.ref,
        kind: "hadith",
        tone: p.tone,
        prayers: p.prayers,
        citation: citeBn(p.ref),
        ar: h.ar ?? "",
        bn: h.bn ?? "",
        en: h.en ?? "",
        excerpt: p.excerpt ?? null,
        grade: { class: h.grade_class, by: h.grades },
      };
      me = { deed: deed.id, ref: p.ref, ayahs: [], base: hadithBase(p.ref), excerpt: p.excerpt ?? null, grams: matnGrams(h.ar ?? "") };
    }

    // the same text twice in one deed
    for (const o of mine) {
      if (o.ref === me.ref) errors.push(`${where} is listed twice`);
      else if (me.base && o.base === me.base) errors.push(`${where} is another chain of ${o.ref} (same hadith number)`);
      else if (me.ayahs.some((a) => o.ayahs.includes(a))) errors.push(`${where} overlaps ${o.ref}`);
      else if (me.grams && o.grams) {
        const sim = overlap(me.grams, o.grams);
        if (sim >= SIMILAR) notes.push(`${where} may be the same narration as ${o.ref} (${Math.round(sim * 100)}% of the Arabic wording matches)`);
      }
    }
    mine.push(me);
    out.push(item);
    if (full) {
      console.log(`\n■ ${p.ref} [${p.tone}${item.grade ? ", " + item.grade.class : ""}${p.prayers ? ", " + p.prayers.join("/") : ""}] ${item.citation}`);
      console.log(`  ${item.excerpt ? "EXCERPT: " + item.excerpt + "\n  FULL: " : ""}${item.bn}`);
    }
  }
  shown.push(...mine);
  library.deeds[deed.id] = out;
  const count = (t: string) => out.filter((x) => x.tone === t).length;
  if (!full) console.log(`${deed.id.padEnd(16)} ${String(out.length).padStart(3)} passages (${count("warning")} warning, ${count("virtue")} virtue, ${count("guidance")} guidance)`);
}

// the same text in two deeds (only meaningful when every deed is checked)
if (!only) {
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      const a = shown[i];
      const b = shown[j];
      if (a.deed === b.deed) continue;
      const pair = `${a.deed}: ${a.ref} / ${b.deed}: ${b.ref}`;
      if (a.ayahs.some((x) => b.ayahs.includes(x))) errors.push(`${pair} — the same ayah in two deeds`);
      else if (a.base && a.base === b.base) {
        const ea = a.excerpt ?? "";
        const eb = b.excerpt ?? "";
        if (!ea || !eb || ea.includes(eb) || eb.includes(ea)) errors.push(`${pair} — the same hadith text in two deeds`);
      } else if (a.grams && b.grams) {
        const sim = overlap(a.grams, b.grams);
        if (sim >= SIMILAR) notes.push(`${pair} may be the same narration (${Math.round(sim * 100)}% of the Arabic wording matches)`);
      }
    }
  }
}

if (notes.length) console.log(`\n! ${notes.length} to look at (not errors):\n  ` + notes.join("\n  "));
if (errors.length) {
  console.error(`\n✗ ${errors.length} problem(s):\n  ` + errors.join("\n  "));
  process.exit(1);
}
if (checkOnly || only) {
  console.log(`\n✓ All checked passages verified${only ? ` (${[...only].join(", ")})` : ""}. Nothing written.`);
  process.exit(0);
}
const dest = path.resolve("src/content/generated/library.json");
mkdirSync(path.dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify(library, null, 1));
console.log(`\n✓ All passages verified. Wrote ${path.relative(process.cwd(), dest)}`);
