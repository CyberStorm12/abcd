import type { Metadata } from "next";
import { QuranDuaIndex } from "@/components/duas";
import { getDuas } from "@/server/duas";

export const metadata: Metadata = { title: "কুরআনের দোয়া" };

/** কুরআনের দোয়া: ayahs that are themselves supplications, whole, from the bundled Quran. */
export default function QuranDuaPage() {
  return <QuranDuaIndex items={getDuas().quran} />;
}
