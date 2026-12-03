import { WebHome } from "@/components/today";
import { getLibrary, passageOfTheDay } from "@/server/library";
import { resolveRef } from "@/server/corpus";
import { citeBn, refHref } from "@/lib/citation";
import { dhakaDayIndex } from "@/lib/daily";
import { DEED_BY_ID } from "@/content/deeds";
import { slimLibrary } from "@/lib/home";

export const revalidate = 3600;

export default function HomePage() {
  // the reader's own day (WebHome picks it) is at most one day either side of Dhaka's, even with the 1 h ISR lag
  const base = dhakaDayIndex();
  const dailies = [base - 1, base, base + 1].flatMap((day) => {
    const pick = passageOfTheDay(day);
    return pick
      ? [{ day, deedTitle: DEED_BY_ID[pick.deedId]?.title ?? "", passage: pick.passage, citation: citeBn(pick.passage.ref), href: refHref(pick.passage.ref) }]
      : [];
  });

  // 73:19 — the word تَذْكِرَة (tadhkirah) that gives the app its name
  const EPIGRAPH = "q:73:19";
  const ep = resolveRef(EPIGRAPH);
  const epigraph =
    ep?.kind === "quran"
      ? { ar: ep.ayahs[0].ar, bn: ep.ayahs[0].bn_zakaria, citation: citeBn(EPIGRAPH), href: refHref(EPIGRAPH) }
      : null;

  // the reminder library's refs (some 24 kB), so each of the day's reminders opens the passage it brings
  return <WebHome dailies={dailies} epigraph={epigraph} refs={slimLibrary(getLibrary().deeds)} />;
}
