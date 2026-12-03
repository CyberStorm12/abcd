/**
 * Recitations, ayah by ayah. Mishary Rashid al-Afasy for reminders and by default in the reader; the
 * reader can choose a teaching recitation instead (store.ts `reciter`). The same recording
 * (byte-identical files) is on several servers; they are tried in this order, so one unreachable
 * network doesn't silence the recitation. A server is listed only once a few of its files were checked
 * to be byte-identical with the first one's.
 *
 * Each server is a template: {sa} is the surah and ayah as six digits ("002255"), {n} the ayah's number
 * counted through the whole Quran (1–6236). The phone's own player fills the same templates
 * (RecitationService, SurahDownloads), for the next surah and for downloads.
 */
import { AYAH_COUNTS } from "@/content/surah-names";

export type ReciterId = "alafasy" | "husary_muallim" | "minshawi_teacher";

export type Reciter = {
  /** The reciter's name, as the reader and the About page show it. */
  name: string;
  /** What kind of recitation, when it isn't the usual one. */
  note?: string;
  servers: readonly string[];
};

export const RECITERS: Record<ReciterId, Reciter> = {
  alafasy: {
    name: "মিশারি রাশিদ আল-আফাসি",
    servers: [
      "https://everyayah.com/data/Alafasy_128kbps/{sa}.mp3",
      "https://cdn.islamic.network/quran/audio/128/ar.alafasy/{n}.mp3",
      "https://verses.quran.com/Alafasy/mp3/{sa}.mp3",
      "https://mirrors.quranicaudio.com/everyayah/Alafasy_128kbps/{sa}.mp3",
    ],
  },
  // byte-identical on both (checked: 001001, 002255, 114006)
  husary_muallim: {
    name: "মাহমুদ খলিল আল-হুসারি",
    note: "মুআল্লিম, শেখার জন্য ধীরে",
    servers: ["https://everyayah.com/data/Husary_Muallim_128kbps/{sa}.mp3", "https://mirrors.quranicaudio.com/everyayah/Husary_Muallim_128kbps/{sa}.mp3"],
  },
  // only everyayah has it (the quranicaudio mirror answers 404)
  minshawi_teacher: {
    name: "মুহাম্মাদ সিদ্দিক আল-মিনশাভি",
    note: "শেখার জন্য",
    servers: ["https://everyayah.com/data/Minshawy_Teacher_128kbps/{sa}.mp3"],
  },
};

export const RECITER_IDS = Object.keys(RECITERS) as ReciterId[];

/** A saved choice as a reciter; anything else (missing, or from a newer or older version) is Alafasy. */
export function reciterOf(v: unknown): ReciterId {
  return typeof v === "string" && (RECITER_IDS as string[]).includes(v) ? (v as ReciterId) : "alafasy";
}

/** Ayahs before each surah, for the server that numbers them 1–6236 straight through. */
const BEFORE = AYAH_COUNTS.map((_, i) => AYAH_COUNTS.slice(0, i).reduce((n, c) => n + c, 0));

const pad = (n: number) => String(n).padStart(3, "0");

/** One server's address for an ayah. */
export function fillServer(template: string, surah: number, ayah: number): string {
  return template.replace("{sa}", `${pad(surah)}${pad(ayah)}`).replace("{n}", String(BEFORE[surah - 1] + ayah));
}

export function recitationUrls(surah: number, ayah: number, reciter: ReciterId = "alafasy"): string[] {
  return RECITERS[reciter].servers.map((t) => fillServer(t, surah, ayah));
}

/** A reminder passage's ayahs ("q:74:42-43"), each as its list of servers; nothing for a hadith. Always Alafasy. */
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
