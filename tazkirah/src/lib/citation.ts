import { bn } from "./bn";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { parseRef } from "./refs";
import { hadithHref, quranHref } from "./hrefs";

const BN_LETTERS = ["ক", "খ", "গ", "ঘ", "ঙ", "চ", "ছ", "জ", "ঝ", "ঞ", "ট", "ঠ", "ড", "ঢ", "ণ", "ত", "থ", "দ", "ধ", "ন"];

/** "82a" → "৮২ক", "527" → "৫২৭" */
export function bnHadithNumber(ref: string): string {
  const m = /^(\d+)([a-z]?)$/.exec(ref);
  if (!m) return bn(ref);
  return bn(m[1]) + (m[2] ? BN_LETTERS[m[2].charCodeAt(0) - 97] ?? m[2] : "");
}

/** Human citation in Bengali: "সূরা মারইয়াম ১৯:৫৯" / "সহীহ মুসলিম ৮২ক". */
export function citeBn(key: string): string {
  const r = parseRef(key);
  if (r.kind === "quran") {
    const range = r.from === r.to ? bn(r.from) : `${bn(r.from)}–${bn(r.to)}`;
    return `সূরা ${SURAH_NAMES_BN[r.surah - 1]} ${bn(r.surah)}:${range}`;
  }
  return `${COLLECTION_BY_SLUG[r.collection]?.bn ?? r.collection} ${bnHadithNumber(r.number)}`;
}

export function refHref(key: string): string {
  const r = parseRef(key);
  if (r.kind === "quran") return quranHref(r.surah, r.from);
  return hadithHref(r.collection, r.number);
}

/** sunnah.com permalink (their numbering is what we cite). */
export function sunnahUrl(collection: string, ref: string): string | null {
  const map: Record<string, string> = {
    bukhari: "bukhari", muslim: "muslim", abudawud: "abudawud", tirmidhi: "tirmidhi", nasai: "nasai",
    ibnmajah: "ibnmajah", malik: "malik", ahmad: "ahmad", darimi: "darimi", riyadussalihin: "riyadussalihin",
    adab: "adab", bulugh: "bulugh", mishkat: "mishkat", shamail: "shamail", nawawi: "nawawi40", qudsi: "qudsi40",
    dehlawi: "shahwaliullah40",
  };
  const slug = map[collection];
  return slug ? `https://sunnah.com/${slug}:${ref}` : null;
}
