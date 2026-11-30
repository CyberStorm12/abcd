import type { Metadata } from "next";
import { listJuz, listSurahs } from "@/server/corpus";
import { QuranIndex } from "@/components/quran-index";
import { bn } from "@/lib/bn";

export const metadata: Metadata = { title: "আল-কুরআন" };

export default function QuranPage() {
  const surahs = listSurahs();
  const items = surahs.map((s) => ({ id: s.id, bn: s.name_bn, ar: s.name_ar, en: s.name_en, ayahs: s.ayah_count, makki: s.revelation === "makkah" }));
  const juz = listJuz().map((j) => ({ id: j.id, surah: j.start_surah, ayah: j.start_ayah, surahBn: surahs[j.start_surah - 1].name_bn }));
  return (
    <div className="rise mx-auto max-w-4xl px-4 pt-8 sm:px-6">
      <header className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className="display text-[2.2rem] text-ink">আল-কুরআন</h1>
          <p className="mt-1 text-[0.95rem] text-ink-3">
            {bn(114)}টি সূরা · {bn("6,236")} আয়াত · আরবি, তিনটি বাংলা অনুবাদ ও ইংরেজি
          </p>
        </div>
        <p className="font-quran hidden text-[2.4rem] text-gold sm:block" lang="ar" dir="rtl">
          القرآن الكريم
        </p>
      </header>
      <QuranIndex surahs={items} juz={juz} />
    </div>
  );
}
