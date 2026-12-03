import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCollection, listChapters } from "@/server/corpus";
import { IconBack } from "@/components/icons";
import { bn, fromBnDigits } from "@/lib/bn";
import { parseHadithNumber } from "@/lib/citation";

type Params = Promise<{ collection: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const c = getCollection((await params).collection);
  return { title: c?.name_bn ?? "হাদিস" };
}

export default async function CollectionPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { collection } = await params;
  const c = getCollection(collection);
  if (!c) notFound();
  const sp = (await searchParams).n;
  const n = (Array.isArray(sp) ? sp[0] : sp)?.trim(); // ?n=1&n=2 arrives as an array
  if (n) redirect(`/hadith/${collection}/${encodeURIComponent(parseHadithNumber(n) ?? fromBnDigits(n).toLowerCase())}`);
  const chapters = listChapters(collection);
  return (
    <div className="rise mx-auto max-w-3xl gutter pt-6 sm:px-6">
      <Link href="/hadith" className="inline-flex min-h-12 items-center gap-1 text-[0.95rem] text-ink-2 hover:text-ink">
        <IconBack size={16} /> সব গ্রন্থ
      </Link>
      <header className="mt-5 mb-8">
        <p className="font-arabic text-[1.8rem] text-ink-2" lang="ar" dir="rtl">
          {c.name_ar}
        </p>
        <h1 className="display text-[2rem] text-ink">{c.name_bn}</h1>
        <p className="mt-1 text-[0.95rem] text-ink-3">
          {c.name_en} · {bn(c.total.toLocaleString("en-US"))} হাদিস · {bn(chapters.length)}টি অধ্যায়
        </p>
        <form className="mt-5 flex max-w-sm flex-wrap gap-2" action={`/hadith/${collection}`}>
          <input
            name="n"
            className="field min-w-[min(12rem,100%)] flex-1"
            placeholder="হাদিস নম্বর, যেমন ৫২৭"
            inputMode={collection === "muslim" ? "text" : "numeric"}
            aria-label="হাদিস নম্বর"
          />
          <button className="btn btn-quiet shrink-0" type="submit">
            যান
          </button>
        </form>
      </header>
      <ol className="divide-y divide-rule border-y border-rule">
        {chapters.map((ch) => (
          <li key={ch.num}>
            <Link href={`/hadith/${collection}/book/${ch.num}`} className="group flex items-center gap-4 py-3.5">
              <span className="w-9 shrink-0 text-right font-semibold text-ink-3 tabular-nums">{bn(ch.num)}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-ink group-hover:text-green">{ch.name_bn || ch.name_en || ch.name_ar}</span>
                {!ch.name_bn && ch.name_ar && ch.name_en && (
                  <span className="block truncate font-arabic text-[1.02rem] text-ink-3" lang="ar" dir="rtl">
                    {ch.name_ar}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-[0.95rem] text-ink-3">{bn(ch.count)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
