/**
 * Look up references exactly as the app will show them.
 *   npm run ref -- bukhari:527 muslim:82a q:19:59 q:17:23-24
 *   npm run ref -- --search "সালাত পরিত্যাগ"        (hadith search)
 *   npm run ref -- --quran "সালাত নষ্ট"              (Quran search)
 */
import { resolveRef } from "@/server/corpus";
import { searchHadith, searchQuran } from "@/server/search";

const args = process.argv.slice(2);
const cut = (s: string | null | undefined, n: number) => (s ? (s.length > n ? s.slice(0, n) + "…" : s) : "—");
const LEN = Number(process.env.LEN ?? 420);

if (args[0] === "--search" || args[0] === "--quran") {
  const q = args.slice(1).join(" ");
  if (args[0] === "--search") {
    const { total, hits } = searchHadith(q, { limit: Number(process.env.LIMIT ?? 15), acceptedOnly: process.env.ALL ? false : true });
    console.log(`${total} hadith (sahih/hasan only unless ALL=1)`);
    for (const h of hits) console.log(`  ${h.collection}:${h.ref} [${h.grade_class}] ${h.snippet.replace(/[\u0001\u0002]/g, "")}`);
  } else {
    const { total, hits } = searchQuran(q, Number(process.env.LIMIT ?? 15));
    console.log(`${total} ayahs`);
    for (const a of hits) console.log(`  q:${a.surah}:${a.ayah} ${a.snippet.replace(/[\u0001\u0002]/g, "")}`);
  }
} else {
  for (const key of args) {
    const r = resolveRef(key);
    if (!r) {
      console.log(`✗ ${key}: NOT FOUND`);
      continue;
    }
    if (r.kind === "quran") {
      console.log(`■ ${key} — সূরা ${r.surah.name_bn}`);
      for (const a of r.ayahs) {
        console.log(`  [${a.surah}:${a.ayah}] BN: ${cut(a.bn_zakaria, LEN)}`);
        if (process.env.EN) console.log(`           EN: ${cut(a.en_sahih, LEN)}`);
      }
    } else {
      const h = r.hadith;
      const grades = h.grades.map((g) => `${g.name}: ${g.grade}`).join("; ");
      const merged = h.alias ? ` (merged into ${h.ref} in the source)` : h.merged ? ` (holds ${h.merged.join(", ")})` : "";
      console.log(`■ ${key}${merged} — ${r.collectionName} [${h.grade_class}] ${grades}`);
      console.log(`  BN: ${cut(h.bn, LEN)}`);
      if (process.env.EN || !h.bn) console.log(`  EN: ${cut(h.en, LEN)}`);
    }
  }
}
