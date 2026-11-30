import type { Metadata } from "next";
import Link from "next/link";
import { parseJump, searchHadith, searchQuran, splitSnippet } from "@/server/search";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { GRADE_CLASS_BN } from "@/lib/grades";
import { bnHadithNumber } from "@/lib/citation";
import { bn } from "@/lib/bn";
import { IconArrowUpRight, IconSearch } from "@/components/icons";

export const metadata: Metadata = { title: "খুঁজুন" };

const TOPICS = [
  "নামাজ", "রোজা", "যাকাত", "হজ", "পিতামাতা", "ধৈর্য", "তাওবা", "দান", "গীবত", "মিথ্যা",
  "সুদ", "প্রতিবেশী", "জান্নাত", "জাহান্নাম", "কবর", "কিয়ামত", "দোয়া", "অহংকার", "ইয়াতীম", "শোকর",
];
const PER = 15;

function Snippet({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={className}>
      {splitSnippet(text).map((seg, i) =>
        seg.hit ? (
          <mark key={i} className="hit">
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </span>
  );
}

type Search = Promise<{ q?: string; tab?: string; page?: string; sahih?: string }>;

export default async function SearchPage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 120);
  const tab = sp.tab === "quran" || sp.tab === "hadith" ? sp.tab : "all";
  const page = Math.max(1, Number(sp.page) || 1);
  const acceptedOnly = sp.sahih === "1";
  const jump = q ? parseJump(q) : null;

  const quran = q && tab !== "hadith" ? searchQuran(q, tab === "quran" ? PER : 6, tab === "quran" ? (page - 1) * PER : 0) : null;
  const hadith = q && tab !== "quran" ? searchHadith(q, { limit: tab === "hadith" ? PER : 8, offset: tab === "hadith" ? (page - 1) * PER : 0, acceptedOnly }) : null;
  const href = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q, tab, sahih: acceptedOnly ? "1" : undefined, ...o };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "tab" && v === "all")) p.set(k, v);
    return `/search?${p}`;
  };

  return (
    <div className="rise mx-auto max-w-3xl px-4 pt-8 sm:px-6">
      <h1 className="display text-[2rem] text-ink">খুঁজুন</h1>
      <p className="mt-1 text-[0.92rem] text-ink-3">কুরআন ও হাদিসে — বাংলা, ইংরেজি বা আরবিতে। শুধু মূল পাঠ দেখানো হয়, কোনো ব্যাখ্যা নয়।</p>

      <form action="/search" className="relative mt-6" role="search">
        <IconSearch size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-3" />
        <input
          name="q"
          defaultValue={q}
          className="field !min-h-14 !rounded-2xl !pl-12 !text-[1.05rem]"
          placeholder="যেমন: নামাজ ছেড়ে দেওয়া, ২:২৫৫, বুখারী ৫২৭"
          autoFocus={!q}
          aria-label="খোঁজার শব্দ"
        />
        {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
      </form>

      {!q && (
        <section className="mt-8">
          <h2 className="eyebrow mb-3">বিষয় ধরে খুঁজুন</h2>
          <div className="flex flex-wrap gap-2">
            {TOPICS.map((t) => (
              <Link key={t} href={`/search?q=${encodeURIComponent(t)}`} className="chip">
                {t}
              </Link>
            ))}
          </div>
          <p className="mt-8 text-[0.88rem] leading-7 text-ink-3">
            সরাসরি যেতে লিখুন: <span className="font-medium text-ink-2">২:২৫৫</span> (সূরা:আয়াত), <span className="font-medium text-ink-2">বুখারী ৫২৭</span>,{" "}
            <span className="font-medium text-ink-2">muslim 82a</span>, <span className="font-medium text-ink-2">তিরমিযী ২৬২১</span>
          </p>
        </section>
      )}

      {q && (
        <>
          {jump && (
            <Link href={jump.href} className="leaf mt-6 flex items-center justify-between p-4 !shadow-none hover:!border-rule-strong">
              <span>
                <span className="eyebrow block">সরাসরি যান</span>
                <span className="font-semibold text-ink">{jump.label}</span>
              </span>
              <IconArrowUpRight className="text-green-2" />
            </Link>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-rule pb-4">
            {(["all", "quran", "hadith"] as const).map((t) => (
              <Link key={t} href={href({ tab: t, page: undefined })} className="chip" aria-current={tab === t ? "page" : undefined}>
                {t === "all" ? "সব" : t === "quran" ? `কুরআন${quran && tab !== "hadith" ? ` · ${bn(quran.total)}` : ""}` : `হাদিস${hadith ? ` · ${bn(hadith.total)}` : ""}`}
              </Link>
            ))}
            {tab !== "quran" && (
              <Link href={href({ sahih: acceptedOnly ? undefined : "1", page: undefined })} className="chip ml-auto" aria-pressed={acceptedOnly}>
                শুধু সহীহ ও হাসান
              </Link>
            )}
          </div>

          {quran && (
            <section className="mt-6" aria-labelledby="rq">
              {tab === "all" && (
                <h2 id="rq" className="display mb-2 text-[1.2rem]">
                  কুরআন <span className="text-[0.9rem] text-ink-3">· {bn(quran.total)}টি আয়াত</span>
                </h2>
              )}
              {quran.total === 0 && <p className="py-4 text-ink-3">কুরআনে মেলেনি।</p>}
              <ul className="divide-y divide-rule">
                {quran.hits.map((a) => (
                  <li key={a.id}>
                    <Link href={`/quran/${a.surah}#${a.ayah}`} className="group block py-4">
                      <span className="text-[0.82rem] font-semibold text-green-2">
                        সূরা {SURAH_NAMES_BN[a.surah - 1]} {bn(a.surah)}:{bn(a.ayah)}
                      </span>
                      <Snippet text={a.snippet} className="bn-text mt-1 block group-hover:text-ink" />
                    </Link>
                  </li>
                ))}
              </ul>
              {tab === "all" && quran.total > quran.hits.length && (
                <Link href={href({ tab: "quran" })} className="btn btn-text !px-0">
                  কুরআনের সব {bn(quran.total)}টি ফলাফল
                </Link>
              )}
            </section>
          )}

          {hadith && (
            <section className="mt-8" aria-labelledby="rh">
              {tab === "all" && (
                <h2 id="rh" className="display mb-2 text-[1.2rem]">
                  হাদিস <span className="text-[0.9rem] text-ink-3">· {bn(hadith.total)}টি</span>
                </h2>
              )}
              {hadith.total === 0 && <p className="py-4 text-ink-3">হাদিসে মেলেনি।</p>}
              <ul className="divide-y divide-rule">
                {hadith.hits.map((h) => (
                  <li key={h.id}>
                    <Link href={`/hadith/${h.collection}/${h.ref}`} className="group block py-4">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-[0.82rem] font-semibold text-green-2">
                          {COLLECTION_BY_SLUG[h.collection]?.bn} {bnHadithNumber(h.ref)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[0.7rem] font-semibold ${
                            h.grade_class === "sahih" || h.grade_class === "hasan" ? "bg-green-wash text-green" : h.grade_class === "daif" ? "bg-madder-wash text-madder" : "bg-paper-sunk text-ink-3"
                          }`}
                        >
                          {GRADE_CLASS_BN[h.grade_class]}
                        </span>
                      </span>
                      <Snippet text={h.snippet} className={`mt-1 block ${h.has_bn ? "bn-text" : "en-text"}`} />
                    </Link>
                  </li>
                ))}
              </ul>
              {tab === "all" && hadith.total > hadith.hits.length && (
                <Link href={href({ tab: "hadith" })} className="btn btn-text !px-0">
                  হাদিসের সব {bn(hadith.total)}টি ফলাফল
                </Link>
              )}
            </section>
          )}

          {tab !== "all" && (
            <nav className="mt-8 flex justify-between" aria-label="পাতা">
              {page > 1 ? (
                <Link className="btn btn-quiet" href={href({ page: String(page - 1) })}>
                  আগের পাতা
                </Link>
              ) : (
                <span />
              )}
              {((tab === "quran" && quran && quran.total > page * PER) || (tab === "hadith" && hadith && hadith.total > page * PER)) && (
                <Link className="btn btn-quiet" href={href({ page: String(page + 1) })}>
                  পরের পাতা
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
