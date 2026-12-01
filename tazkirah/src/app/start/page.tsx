import type { Metadata } from "next";
import { Onboarding } from "@/components/onboarding";
import { getLibrary } from "@/server/library";
import { resolveRef } from "@/server/corpus";
import { citeBn } from "@/lib/citation";
import { shortQuote } from "@/lib/message";

export const metadata: Metadata = { title: "শুরু করুন" };

/** The ayah the app is named after (al-Muzzammil 73:19), on the setup's first screen. */
const EPIGRAPH = "q:73:19";

export default function StartPage() {
  const salah = getLibrary().deeds.salah ?? [];
  const pick = (tone: "warning" | "virtue") => {
    const p = salah.find((x) => x.tone === tone && x.kind === "hadith" && x.excerpt) ?? salah.find((x) => x.tone === tone);
    return p ? { text: shortQuote(p, "zakaria", 150), citation: p.citation } : null;
  };
  const ep = resolveRef(EPIGRAPH);
  const epigraph = ep?.kind === "quran" ? { ar: ep.ayahs[0].ar, bn: ep.ayahs[0].bn_zakaria, citation: citeBn(EPIGRAPH) } : null;
  return <Onboarding examples={{ warning: pick("warning"), virtue: pick("virtue") }} epigraph={epigraph} />;
}
