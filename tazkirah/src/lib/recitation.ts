/**
 * Mishary Rashid al-Afasy, ayah by ayah. The same recording (byte-identical files) is on several
 * servers; the reader tries them in this order, the second being on separate infrastructure from the
 * rest, so one unreachable network doesn't silence the recitation.
 */
const AYAH_COUNTS = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88,
  69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24,
  13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15,
  21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

/** Ayahs before each surah, for the server that numbers them 1–6236 straight through. */
const BEFORE = AYAH_COUNTS.map((_, i) => AYAH_COUNTS.slice(0, i).reduce((n, c) => n + c, 0));

const pad = (n: number) => String(n).padStart(3, "0");

export function recitationUrls(surah: number, ayah: number): string[] {
  const sa = `${pad(surah)}${pad(ayah)}`;
  return [
    `https://everyayah.com/data/Alafasy_128kbps/${sa}.mp3`,
    `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${BEFORE[surah - 1] + ayah}.mp3`,
    `https://verses.quran.com/Alafasy/mp3/${sa}.mp3`,
    `https://mirrors.quranicaudio.com/everyayah/Alafasy_128kbps/${sa}.mp3`,
  ];
}

/** A reminder passage's ayahs ("q:74:42-43"), each as its list of servers; nothing for a hadith. */
export function recitationOf(ref: string): string[][] {
  const m = /^q:(\d+):(\d+)(?:-(\d+))?$/.exec(ref);
  if (!m) return [];
  const surah = Number(m[1]);
  const from = Number(m[2]);
  const to = m[3] ? Number(m[3]) : from;
  const out: string[][] = [];
  for (let a = from; a <= to; a++) out.push(recitationUrls(surah, a));
  return out;
}
