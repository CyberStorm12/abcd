import { Today } from "@/components/today";
import { passageOfTheDay } from "@/server/library";
import { resolveRef } from "@/server/corpus";
import { citeBn, refHref } from "@/lib/citation";
import { DEED_BY_ID } from "@/content/deeds";

export const revalidate = 3600;

export default function HomePage() {
  const dayIndex = Math.floor((Date.now() + 6 * 3600_000) / 86_400_000); // Asia/Dhaka calendar day
  const pick = passageOfTheDay(dayIndex);
  const daily = pick
    ? {
        deedTitle: DEED_BY_ID[pick.deedId]?.title ?? "",
        passage: pick.passage,
        citation: citeBn(pick.passage.ref),
        href: refHref(pick.passage.ref),
      }
    : null;

  // 73:19 — the word تَذْكِرَة (tadhkirah) that gives the app its name
  const EPIGRAPH = "q:73:19";
  const ep = resolveRef(EPIGRAPH);
  const epigraph =
    ep?.kind === "quran"
      ? { ar: ep.ayahs[0].ar, bn: ep.ayahs[0].bn_zakaria, citation: citeBn(EPIGRAPH), href: refHref(EPIGRAPH) }
      : null;

  return <Today daily={daily} epigraph={epigraph} />;
}
