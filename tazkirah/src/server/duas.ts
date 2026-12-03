import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { Duas } from "@/content/duas-types";

const FILE = path.join(process.cwd(), "src", "content", "generated", "duas.json");
let cache: { mtime: number; duas: Duas } | null = null;

/** The dua pages' data, verified against the corpus (written by `npx tsx scripts/data/duas.ts`). */
export function getDuas(): Duas {
  try {
    const mtime = statSync(FILE).mtimeMs;
    if (!cache || cache.mtime !== mtime) cache = { mtime, duas: JSON.parse(readFileSync(FILE, "utf8")) };
    return cache.duas;
  } catch {
    return { generatedAt: "", occasions: [], adhkar: [], quran: [] };
  }
}
