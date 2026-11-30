import { notFound } from "next/navigation";
import { getSurah } from "@/server/corpus";
import { MobileSurah } from "@/components/mobile/surah";

export { generateStaticParams, generateMetadata } from "./page";

type Params = Promise<{ surah: string }>;

/** App build: a light shell per surah; the text is read from the bundled data on the phone. */
export default async function SurahPage({ params }: { params: Params }) {
  const s = getSurah(Number((await params).surah));
  if (!s) notFound();
  return (
    <MobileSurah surah={{ id: s.id, name_ar: s.name_ar, name_bn: s.name_bn, revelation: s.revelation, ayah_count: s.ayah_count, bismillah: s.bismillah }} />
  );
}
