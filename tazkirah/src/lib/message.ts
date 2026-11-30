import { DEED_BY_ID } from "@/content/deeds";
import type { LibraryPassage } from "@/content/library-types";
import { PRAYER_BN_OF, type Settings } from "./settings";
import { bn } from "./bn";
import { FOLLOW_UP_MIN, type Occurrence } from "./schedule";
import { IS_APP } from "./target";

/** Bengali text of a passage in the user's chosen Quran translation. */
export function passageBn(p: LibraryPassage, translation: Settings["translation"]): string {
  if (p.kind === "quran" && p.bnAyahs && translation !== "zakaria") {
    return p.bnAyahs.map((a) => (translation === "taisirul" ? a.bnTaisirul : a.bnMuhiuddin)).join(" ");
  }
  return p.bn;
}

/** Cut at a word boundary; the ellipsis marks the omission (text stays verbatim). */
export function clip(text: string, max = 170): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${cut.slice(0, at > max * 0.6 ? at : max).replace(/[,;:।\s]+$/, "")} …`;
}

/** The quote shown where space is short: verified excerpt, else clipped text. */
export function shortQuote(p: LibraryPassage, translation: Settings["translation"], max = 170): string {
  const useExcerpt = p.excerpt && (p.kind === "hadith" || translation === "zakaria");
  return useExcerpt ? clip(p.excerpt!, max + 70) : clip(passageBn(p, translation), max);
}

/**
 * The whole quote for an expanded notification, so a warning's consequence — often
 * at the end of an ayah or narration — is never cut off.
 */
export function fullQuote(p: LibraryPassage, translation: Settings["translation"], max = 900): string {
  const useExcerpt = p.excerpt && (p.kind === "hadith" || translation === "zakaria");
  return clip(useExcerpt ? p.excerpt! : passageBn(p, translation), max);
}

/** Notification title — describes the moment, never a religious claim. */
export function reminderTitle(o: Pick<Occurrence, "deedId" | "prayer" | "kind">): string {
  const deed = DEED_BY_ID[o.deedId];
  const p = o.prayer;
  if (o.deedId === "salah" && p) {
    return o.kind === "followup"
      ? `${PRAYER_BN_OF[p]} ওয়াক্ত শেষ হতে ${bn(FOLLOW_UP_MIN)} মিনিট বাকি`
      : `${PRAYER_BN_OF[p]} সময় হয়েছে`;
  }
  if (o.deedId === "jamaah" && p) return `মসজিদে ${PRAYER_BN_OF[p]} জামাত`;
  if (o.deedId === "jumuah") return "আজ জুমার দিন";
  if (o.deedId === "ramadan") return "সাহরির সময়";
  if (o.deedId === "adhkar") return p === "fajr" ? "সকালের যিকির" : "সন্ধ্যার যিকির";
  if (o.deedId === "tahajjud") return "রাতের শেষ তৃতীয়াংশ";
  return deed?.title ?? "তাযকিরাহ";
}

export function reminderUrl(o: Pick<Occurrence, "deedId" | "prayer" | "kind">, ref: string): string {
  const q = new URLSearchParams({ d: o.deedId, ref });
  if (o.prayer) q.set("p", o.prayer);
  if (o.kind === "followup") q.set("k", "followup");
  return `/r${IS_APP ? "/" : ""}?${q.toString()}`;
}
