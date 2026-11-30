import { IS_APP } from "./target";

/**
 * Internal links. The web app has a route per hadith; the offline app has a
 * fixed set of static pages and passes the hadith as query parameters.
 */
export const hadithHref = (collection: string, ref: string) =>
  IS_APP ? `/hadith/view/?c=${collection}&r=${encodeURIComponent(ref)}` : `/hadith/${collection}/${ref}`;

export const chapterHref = (collection: string, num: number) =>
  IS_APP ? `/hadith/chapter/?c=${collection}&n=${num}` : `/hadith/${collection}/book/${num}`;

export const quranHref = (surah: number, ayah?: number) => `/quran/${surah}${IS_APP ? "/" : ""}${ayah ? `#${ayah}` : ""}`;

/** Data endpoints: API routes on the web, bundled JSON files in the app. */
export const surahDataUrl = (surah: number, fields: string[]) =>
  IS_APP ? `/data/quran/${surah}.json` : `/api/quran/${surah}?fields=${fields.join(",")}`;
export const ayahHadithUrl = (ayahId: number) => (IS_APP ? `/data/ayah/${ayahId}.json` : `/api/ayah/${ayahId}/hadith`);
