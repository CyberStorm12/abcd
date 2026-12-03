import type { Metadata } from "next";
import Link from "next/link";
import { listCollections } from "@/server/corpus";
import { bn } from "@/lib/bn";

export const metadata: Metadata = { title: "হাদিস গ্রন্থসমূহ" };

const GROUPS = [
  { key: "sihah", title: "সিহাহ সিত্তাহ", sub: "ছয়টি প্রধান হাদিস গ্রন্থ" },
  { key: "other", title: "অন্যান্য প্রসিদ্ধ গ্রন্থ", sub: "মুয়াত্তা, মুসনাদ, সংকলন ও আদব" },
  { key: "forty", title: "চল্লিশ হাদিস", sub: "সংক্ষিপ্ত সংকলন" },
] as const;

export default function HadithIndex() {
  const cols = listCollections();
  return (
    <div className="rise mx-auto max-w-4xl gutter pt-8 sm:px-6">
      <header className="mb-10">
        <h1 className="display text-[2.2rem] text-ink">হাদিস</h1>
      </header>
      <div className="space-y-10">
        {GROUPS.map((g) => (
          <section key={g.key} aria-labelledby={`g-${g.key}`}>
            <div className="mb-3 flex flex-wrap items-baseline gap-x-2">
              <h2 id={`g-${g.key}`} className="display text-[1.3rem]">
                {g.title}
              </h2>
              <span className="text-[0.95rem] text-ink-3">{g.sub}</span>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {cols
                .filter((c) => c.grp === g.key)
                .map((c) => (
                  <li key={c.slug}>
                    {/* with a large font the Arabic name goes under the Bengali, rather than squeezing it */}
                    <Link href={`/hadith/${c.slug}`} className="leaf group flex h-full flex-wrap items-center gap-x-4 gap-y-1 gutter py-4 !shadow-none transition hover:!border-rule-strong">
                      <span className="min-w-0 flex-1 basis-[10rem]">
                        <span className="block font-semibold text-ink group-hover:text-green">{c.name_bn}</span>
                        <span className="mt-0.5 block text-[0.95rem] text-ink-3">
                          {bn(c.total.toLocaleString("en-US"))} হাদিস · {c.has_bn ? "বাংলা অনুবাদসহ" : c.has_en ? "আরবি ও ইংরেজি" : "শুধু আরবি"}
                        </span>
                      </span>
                      <span className="ml-auto font-arabic text-[1.25rem] text-ink-2" lang="ar" dir="rtl">
                        {c.name_ar}
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
