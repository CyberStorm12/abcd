/**
 * The pages a voice answer opens, built the way lib/hrefs.ts builds its links: the Android app's static export
 * wants the trailing slash ("/amal/#location"), the website doesn't ("/amal#location"). The dua pages' and the
 * qibla page's own constants live in components/dua-links.tsx, a client component, so they are mirrored here.
 */
import { IS_APP } from "@/lib/target";
import { KHATM_HREF } from "@/lib/khatm";
import type { DuaOccasion, VoicePageId } from "./types";

/** A page's path as this build links it: "/quran/" in the app, "/quran" on the website. */
const page = (path: string) => (IS_APP ? `${path}/` : path);

export const HOME_HREF = "/";
export const QURAN_HREF = page("/quran");
export const HADITH_HREF = page("/hadith");
export const SEARCH_HREF = page("/search");
export const AMAL_HREF = page("/amal");
export const RAMADAN_HREF = page("/ramadan");
export const VOICE_HELP_HREF = page("/voice");
export const ABOUT_HREF = page("/about");
export const PRIVACY_HREF = page("/privacy");
export const STATUS_HREF = page("/status");
/** As components/dua-links.tsx has them. */
export const DUA_HREF = page("/dua");
export const ADHKAR_HREF = page("/adhkar");
export const QURAN_DUAS_HREF = page("/dua/quran");
export const QIBLA_HREF = page("/qibla");

/** The Amal page's sections (components/amal.tsx Section ids). */
export const AREA_HREF = `${AMAL_HREF}#location`;
export const QADA_HREF = `${AMAL_HREF}#qada`;
export const DEEDS_HREF = `${AMAL_HREF}#deeds`;
/** The voice settings (the app's only): the answers' language and voice, and getting a voice the phone lacks. */
export const VOICE_SETTINGS_HREF = `${AMAL_HREF}#voice`;
/** The backup card; the button that erases everything is right under it. */
export const BACKUP_HREF = `${AMAL_HREF}#backup`;
/** The Quran page's list of bookmarks (components/quran-index.tsx; shown once there is one). */
export const BOOKMARKS_HREF = `${QURAN_HREF}#bookmarks-h`;
/**
 * The dua page with a plain counter opened over it (the UI reads `count=1`), at its "সালাতের পরে" section, whose
 * dhikr is what people count most. Counting stays a tap on the screen: voice only opens it.
 */
export const COUNTER_HREF = `${DUA_HREF}?count=1#salah`;

/** The search page looking up `q`. */
export const searchHref = (q: string) => `${SEARCH_HREF}?q=${encodeURIComponent(q)}`;

/** Each page that can be opened by name. */
export const PAGE_HREF: Record<VoicePageId, string> = {
  home: HOME_HREF,
  quran: QURAN_HREF,
  hadith: HADITH_HREF,
  search: SEARCH_HREF,
  amal: AMAL_HREF,
  qibla: QIBLA_HREF,
  ramadan: RAMADAN_HREF,
  dua: DUA_HREF,
  adhkar: ADHKAR_HREF,
  quranDuas: QURAN_DUAS_HREF,
  khatm: KHATM_HREF,
  qada: QADA_HREF,
  bookmarks: BOOKMARKS_HREF,
  voiceHelp: VOICE_HELP_HREF,
  about: ABOUT_HREF,
  privacy: PRIVACY_HREF,
  status: STATUS_HREF,
};

/**
 * Where each occasion's duas are on the dua page: a section of src/content/duas/occasions.ts ("salah", "sleep",
 * "home", "eating", "toilet", "travel", "distress") or one dua in it ("masjid-enter", "iftar", "wudu", "adhan",
 * "anger", "rain", "sayyid-istighfar").
 */
export const DUA_ANCHOR: Record<DuaOccasion, string> = {
  salah: "salah",
  sleep: "sleep",
  home: "home",
  masjid: "masjid-enter",
  eating: "eating",
  iftar: "iftar",
  toilet: "toilet",
  travel: "travel",
  distress: "distress",
  wudu: "wudu",
  adhan: "adhan",
  anger: "anger",
  rain: "rain",
  istighfar: "sayyid-istighfar",
};

export const duaHref = (o: DuaOccasion) => `${DUA_HREF}#${DUA_ANCHOR[o]}`;
/** The morning and evening amal's sections (src/content/duas/adhkar.ts): Ayat al-Kursi, the three Quls. */
export const KURSI_HREF = `${ADHKAR_HREF}#kursi`;
export const QUL_HREF = `${ADHKAR_HREF}#qul`;
