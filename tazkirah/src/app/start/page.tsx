import type { Metadata } from "next";
import { Onboarding } from "@/components/onboarding";
import { getLibrary } from "@/server/library";
import { shortQuote } from "@/lib/message";

export const metadata: Metadata = { title: "শুরু করুন" };

export default function StartPage() {
  const salah = getLibrary().deeds.salah ?? [];
  const pick = (tone: "warning" | "virtue") => {
    const p = salah.find((x) => x.tone === tone && x.kind === "hadith" && x.excerpt) ?? salah.find((x) => x.tone === tone);
    return p ? { text: shortQuote(p, "zakaria", 150), citation: p.citation } : null;
  };
  return <Onboarding examples={{ warning: pick("warning"), virtue: pick("virtue") }} />;
}
