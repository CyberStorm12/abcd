import { FAST_KINDS, type FastKind, type Occasion } from "@/content/deeds";
import type { LibraryPassage } from "@/content/library-types";
import { PRAYER_BN, PRAYER_BN_OF, type Settings } from "./settings";
import { bn } from "./bn";
import { deedOf, FOLLOW_UP_MIN, type Occurrence } from "./schedule";
import { IS_APP } from "./target";
import { parseYmd, weekday } from "./time";

/** What a reminder is, for its title and link: an occurrence, or what a reminder's link says of one. */
export type ReminderOf = Pick<Occurrence, "deedId" | "prayer" | "kind"> & {
  occasion?: Occasion;
  /** The Hijri day it is for (an Ashura fast's, a Ramadan night's), when its title names it. */
  hijri?: { day: number };
  day?: string;
};

/** A voluntary fast's reminder: which fast. */
export const FAST_TITLES: Record<FastKind, string> = {
  monthu: "সোম ও বৃহস্পতিবারের রোজা",
  white: "আইয়ামে বীযের রোজা",
  arafah: "আরাফার দিনের রোজা",
  ashura: "আশুরার রোজা",
  shawwal: "শাওয়ালের ছয় রোজা",
};

/** Occasions a reminder's link can carry (`o`), and the Hijri day (`n`) its title names. */
export const OCCASIONS: readonly Occasion[] = [...FAST_KINDS, "tarawih", "qadr"];

/** A reminder link's `o` and `n` as ReminderOf takes them; anything else is left out. */
export function linkOccasion(o: string | null | undefined, n: string | null | undefined): Pick<ReminderOf, "occasion" | "hijri"> {
  const occasion = OCCASIONS.find((x) => x === o);
  const day = n && /^\d{1,2}$/.test(n) ? Number(n) : 0;
  return occasion ? { occasion, ...(day >= 1 && day <= 30 ? { hijri: { day } } : {}) } : {};
}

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

/**
 * Notification title — describes the moment, never a religious claim. The Ramadan deed's say which of its
 * moments (sehri, tarawih, an odd night: "২৭তম রাত শুরু হচ্ছে", never calling one of them the Night of
 * Qadr); a voluntary fast's, which fast. Without its occasion one of those is the deed's own title. The
 * jamaah reminder at Dhuhr on a Friday (by its `day`) is for Jumu'ah.
 */
export function reminderTitle(o: ReminderOf): string {
  const deed = deedOf(o.deedId);
  const p = o.prayer;
  const title = deed?.title ?? "তাযকিরাহ";
  if (o.deedId === "salah" && p) {
    if (o.kind !== "followup") return `${PRAYER_BN_OF[p]} সময় হয়েছে`;
    // Isha's follow-up comes before half the night; not every school ends Isha's time there, so say only that
    return p === "isha"
      ? `${PRAYER_BN[p]} — রাতের অর্ধেক হতে ${bn(FOLLOW_UP_MIN)} মিনিট বাকি`
      : `${PRAYER_BN_OF[p]} ওয়াক্ত শেষ হতে ${bn(FOLLOW_UP_MIN)} মিনিট বাকি`;
  }
  if (o.deedId === "jamaah" && p) {
    // on a Friday, the mosque's prayer at Dhuhr's time is Jumu'ah (schedule.ts times it so)
    if (p === "dhuhr" && o.day && /^\d{4}-\d{2}-\d{2}$/.test(o.day) && weekday(parseYmd(o.day)) === 5) return "মসজিদে জুমার নামাজ";
    return `মসজিদে ${PRAYER_BN_OF[p]} জামাত`;
  }
  if (o.deedId === "jumuah") return "আজ জুমার দিন";
  if (o.deedId === "ramadan") {
    if (o.occasion === "tarawih") return "তারাবিহর সময়";
    if (o.occasion === "qadr") return o.hijri ? `${bn(o.hijri.day)}তম রাত শুরু হচ্ছে` : "শেষ দশকের বেজোড় রাত";
    // the sehri reminder is at Fajr's time (its link says so: p=fajr)
    return p === "fajr" ? "সাহরির সময়" : title;
  }
  if (o.deedId === "fasting-sunnah" && o.occasion && Object.prototype.hasOwnProperty.call(FAST_TITLES, o.occasion)) {
    const fast = FAST_TITLES[o.occasion as FastKind];
    return o.occasion === "ashura" && o.hijri ? `${fast} (${bn(o.hijri.day)} মুহাররম)` : fast;
  }
  if (o.deedId === "adhkar") return p === "fajr" ? "সকালের যিকির" : "সন্ধ্যার যিকির";
  if (o.deedId === "tahajjud") return "রাতের শেষ তৃতীয়াংশ";
  return title;
}

/**
 * The reminder page for an occurrence. Its link carries the day it belongs to (`day=YYYY-MM-DD`,
 * Occurrence.day), so "prayed" marks that day even when Isha or its follow-up comes after midnight, and
 * "আজ করেছি" on a late evening's reminder opened after midnight never marks the new day's (client-bits.tsx
 * doneDay). An occasion's link carries it (`o`) and the Hijri day it is for (`n`), so its page has the same title.
 */
export function reminderUrl(o: ReminderOf, ref: string): string {
  const q = new URLSearchParams({ d: o.deedId, ref });
  if (o.prayer) q.set("p", o.prayer);
  if (o.kind === "followup") q.set("k", "followup");
  if (o.day) q.set("day", o.day);
  if (o.occasion) {
    q.set("o", o.occasion);
    if (o.hijri) q.set("n", String(o.hijri.day));
  }
  return `/r${IS_APP ? "/" : ""}?${q.toString()}`;
}
