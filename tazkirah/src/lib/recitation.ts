/**
 * Mishary Rashid al-Afasy, ayah by ayah. The same recording (byte-identical files) is on several
 * servers; the reader tries them in this order, the second being on separate infrastructure from the
 * rest, so one unreachable network doesn't silence the recitation.
 */
import { AYAH_COUNTS } from "@/content/surah-names";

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
