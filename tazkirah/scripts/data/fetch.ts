/**
 * Downloads the raw Quran and hadith corpora into data/raw/.
 *
 * Sources (all public, attributed in the app's "উৎস" page):
 *  - Quran text & translations: Quran.com API v4 (Uthmani + Imlaei script,
 *    Bengali: Abu Bakr Zakaria, Taisirul Quran; English: Saheeh International)
 *  - Bengali Quran (Muhiuddin Khan): fawazahmed0/quran-api
 *  - Hadith (Arabic / Bengali / English + grades): fawazahmed0/hadith-api
 *  - Additional hadith books (Arabic / English): AhmedBaset/hadith-json (sunnah.com)
 *
 * Usage: npm run data:fetch  [-- --force]
 */
import { mkdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";

const RAW = path.resolve("data/raw");
const FORCE = process.argv.includes("--force");

const QURAN_API = "https://api.quran.com/api/v4";
const QURAN_CDN = "https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/editions";
const HADITH_CDN = "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions";
const EXTRA = "https://raw.githubusercontent.com/AhmedBaset/hadith-json/v1.2.0/db/by_book";

/** Collections served by fawazahmed0/hadith-api, with the languages we pull. */
export const HADITH_EDITIONS: Record<string, string[]> = {
  bukhari: ["ara", "ben", "eng"],
  muslim: ["ara", "ben", "eng"],
  abudawud: ["ara", "ben", "eng"],
  tirmidhi: ["ara", "ben", "eng"],
  nasai: ["ara", "ben", "eng"],
  ibnmajah: ["ara", "ben", "eng"],
  malik: ["ara", "ben", "eng"],
  nawawi: ["ara", "ben", "eng"],
  qudsi: ["ara", "eng"],
  dehlawi: ["ara", "eng"],
};

/** Extra books (Arabic + English only) from AhmedBaset/hadith-json. */
export const EXTRA_BOOKS: Record<string, string> = {
  ahmad: "the_9_books/ahmed",
  darimi: "the_9_books/darimi",
  riyadussalihin: "other_books/riyad_assalihin",
  adab: "other_books/aladab_almufrad",
  bulugh: "other_books/bulugh_almaram",
  shamail: "other_books/shamail_muhammadiyah",
  mishkat: "other_books/mishkat_almasabih",
};

type Job = { url: string; out: string };

const jobs: Job[] = [
  { url: `${QURAN_API}/chapters?language=en`, out: "quran/chapters-en.json" },
  { url: `${QURAN_API}/juzs`, out: "quran/juzs.json" },
  { url: `${QURAN_API}/quran/verses/uthmani`, out: "quran/uthmani.json" },
  { url: `${QURAN_API}/quran/verses/imlaei`, out: "quran/imlaei.json" },
  { url: `${QURAN_API}/quran/translations/213`, out: "quran/bn-zakaria.json" },
  { url: `${QURAN_API}/quran/translations/161`, out: "quran/bn-taisirul.json" },
  { url: `${QURAN_API}/quran/translations/20`, out: "quran/en-sahih.json" },
  { url: `${QURAN_CDN}/ben-muhiuddinkhan.min.json`, out: "quran/bn-muhiuddin.json" },
];

for (const [slug, langs] of Object.entries(HADITH_EDITIONS)) {
  for (const lang of langs) {
    jobs.push({ url: `${HADITH_CDN}/${lang}-${slug}.min.json`, out: `hadith/${slug}/${lang}.json` });
  }
}
for (const [slug, file] of Object.entries(EXTRA_BOOKS)) {
  jobs.push({ url: `${EXTRA}/${file}.json`, out: `extra/${slug}.json` });
}

async function exists(p: string) {
  try {
    return (await stat(p)).size > 0;
  } catch {
    return false;
  }
}

async function download(job: Job) {
  const dest = path.join(RAW, job.out);
  if (!FORCE && (await exists(dest))) return "cached";
  await mkdir(path.dirname(dest), { recursive: true });
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(job.url, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.text();
      JSON.parse(body); // refuse to store anything that is not valid JSON
      await writeFile(dest, body);
      return `${(body.length / 1e6).toFixed(1)} MB`;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw new Error(`Failed ${job.url}: ${String(lastErr)}`);
}

async function main() {
  console.log(`Downloading ${jobs.length} files into ${RAW}`);
  const queue = [...jobs];
  const workers = Array.from({ length: 3 }, async () => {
    while (queue.length) {
      const job = queue.shift()!;
      const result = await download(job);
      console.log(`  ✓ ${job.out.padEnd(32)} ${result}`);
    }
  });
  await Promise.all(workers);
  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
