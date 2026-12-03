/**
 * Writes src/content/generated/duas.json, the data of the dua pages, from the lists in src/content/duas/*.ts —
 * after every check in scripts/data/duas-check.ts passes (the same checks `npm test` runs).
 *
 *   npx tsx scripts/data/duas.ts            check and write
 *   npx tsx scripts/data/duas.ts --check    check only
 *   REPORT=full npx tsx scripts/data/duas.ts --check   also print every card's texts, for review
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildDuas } from "./duas-check";

const { duas, errors, quranAyahs } = buildDuas();

if (process.env.REPORT === "full") {
  for (const page of [duas.occasions, duas.adhkar]) {
    for (const s of page) {
      console.log(`\n══════ ${s.title}`);
      for (const it of s.items) {
        if (it.kind === "hadith") {
          console.log(`\n■ ${it.id} — ${it.citation} [${it.grade.class}]${it.label ? ` · ${it.label}` : ""}${it.count ? ` · ${it.count}×` : ""}`);
          if (it.note) console.log(`  NOTE: ${it.note}`);
          console.log(`  AR: ${it.ar.join(" / ")}\n  BN: ${it.bn.join(" / ")}`);
        } else {
          console.log(`\n■ ${it.id} — ${it.passages.map((p) => p.citation).join(", ")}`);
          for (const src of it.sources) console.log(`  ← ${src.citation} [${src.grade.class}] ${src.label}`);
        }
      }
    }
  }
  console.log(`\n══════ কুরআনের দোয়া`);
  for (const q of duas.quran) console.log(`  ${q.passages[0]?.citation ?? q.id}`);
}

const hadithCards = [...duas.occasions, ...duas.adhkar].flatMap((s) => s.items).length;
console.log(`${hadithCards} cards in দোয়া ও যিকির and সকাল-সন্ধ্যার আমল; ${duas.quran.length} Quranic supplications (${quranAyahs} ayahs)`);

if (errors.length) {
  console.error(`\n✗ ${errors.length} problem(s):\n  ` + errors.join("\n  "));
  process.exit(1);
}
if (process.argv.includes("--check")) {
  console.log("✓ Every dua verified. Nothing written.");
  process.exit(0);
}
const dest = path.resolve("src/content/generated/duas.json");
mkdirSync(path.dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify(duas, null, 1) + "\n");
console.log(`✓ Wrote ${path.relative(process.cwd(), dest)}`);
