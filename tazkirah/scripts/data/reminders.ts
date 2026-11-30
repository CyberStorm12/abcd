/**
 * Validates the deed catalog against the corpus and writes the verbatim
 * reminder library to src/content/generated/library.json.
 *
 * Fails the build if any passage:
 *   - does not exist in the corpus,
 *   - is a hadith not graded sahih/hasan,
 *   - has an excerpt that is not an exact substring of the Bengali source text.
 *
 *   npm run data:reminders            (write library + short report)
 *   REPORT=full npm run data:reminders (print every text for human review)
 */
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { DEEDS } from "@/content/deeds";
import { resolveRef } from "@/server/corpus";
import { citeBn } from "@/lib/citation";
import { toArabicDigits } from "@/lib/arabic";
import type { LibraryPassage, Library } from "@/content/library-types";

const errors: string[] = [];
const library: Library = { generatedAt: new Date().toISOString(), deeds: {} };
const full = process.env.REPORT === "full";
const nfc = (s: string) => s.normalize("NFC");

for (const deed of DEEDS) {
  const out: LibraryPassage[] = [];
  if (full) console.log(`\n══════ ${deed.id} — ${deed.title}`);
  const seen = new Set<string>();
  for (const p of deed.passages) {
    if (seen.has(p.ref)) errors.push(`${deed.id}: duplicate ${p.ref}`);
    seen.add(p.ref);
    const r = resolveRef(p.ref);
    if (!r) {
      errors.push(`${deed.id}: ${p.ref} not found in corpus`);
      continue;
    }
    let item: LibraryPassage;
    if (r.kind === "quran") {
      const bnText = r.ayahs.map((a) => a.bn_zakaria).join(" ");
      if (p.excerpt && !nfc(bnText).includes(nfc(p.excerpt))) errors.push(`${deed.id}: ${p.ref} excerpt is not verbatim`);
      item = {
        ref: p.ref,
        kind: "quran",
        tone: p.tone,
        prayers: p.prayers,
        citation: citeBn(p.ref),
        ar: r.ayahs.map((a) => `${a.ar} \u06DD${toArabicDigits(a.ayah)}`).join(" "),
        bn: bnText,
        bnAyahs: r.ayahs.map((a) => ({ n: a.ayah, ar: a.ar, bn: a.bn_zakaria, bnTaisirul: a.bn_taisirul, bnMuhiuddin: a.bn_muhiuddin, en: a.en_sahih })),
        en: r.ayahs.map((a) => a.en_sahih).join(" "),
        excerpt: p.excerpt ?? null,
        grade: null,
      };
    } else {
      const h = r.hadith;
      if (!(h.grade_class === "sahih" || h.grade_class === "hasan")) {
        errors.push(`${deed.id}: ${p.ref} is graded "${h.grade_class}" (${h.grades.map((g) => `${g.name}: ${g.grade}`).join("; ")})`);
      }
      if (!h.bn) errors.push(`${deed.id}: ${p.ref} has no Bengali translation`);
      if (p.excerpt && !nfc(h.bn ?? "").includes(nfc(p.excerpt))) errors.push(`${deed.id}: ${p.ref} excerpt is not verbatim`);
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
    }
    out.push(item);
    if (full) {
      console.log(`\n■ ${p.ref} [${p.tone}${item.grade ? ", " + item.grade.class : ""}] ${item.citation}`);
      console.log(`  ${item.excerpt ? "EXCERPT: " + item.excerpt + "\n  FULL: " : ""}${item.bn}`);
    }
  }
  library.deeds[deed.id] = out;
  const w = out.filter((x) => x.tone === "warning").length;
  if (!full) console.log(`${deed.id.padEnd(16)} ${out.length} passages (${w} warning, ${out.length - w} virtue)`);
}

if (errors.length) {
  console.error(`\n✗ ${errors.length} problem(s):\n  ` + errors.join("\n  "));
  process.exit(1);
}
const dest = path.resolve("src/content/generated/library.json");
mkdirSync(path.dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify(library, null, 1));
console.log(`\n✓ All passages verified. Wrote ${path.relative(process.cwd(), dest)}`);
