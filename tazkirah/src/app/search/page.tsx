import type { Metadata } from "next";
import Link from "next/link";
import { nearSearch, parseJump, pasteSearch, searchHadith, searchLibraryFor, searchQuran, splitSnippet } from "@/server/search";
import { findByBookNumber } from "@/server/corpus";
import { TOPICS, detectScript, splitQuery, type Script } from "@/lib/search-shared";
import { FEW, PASTE_MAX, isPaste, pasteStrong } from "@/lib/search-fuzzy";
import { libraryHref } from "@/lib/search-library";
import { bookQueryLabel, parseBookQuery } from "@/lib/book-numbers";
import { COLLECTION_BY_SLUG } from "@/content/collections";
import { SURAH_NAMES_BN } from "@/content/surah-names";
import { GRADE_CLASS_BN } from "@/lib/grades";
import { bnHadithNumber } from "@/lib/citation";
import { hadithHref, quranHref } from "@/lib/hrefs";
import { bn } from "@/lib/bn";
import { IconArrowUpRight, IconSearch } from "@/components/icons";
import { BookSection, LibrarySection, NearSection, PasteIntro, RowList, pasteList, type Row } from "@/components/search-parts";

export const metadata: Metadata = { title: "খুঁজুন" };

const PER = 15;
const TEXT_CLASS: Record<Script, string> = { bn: "bn-text", en: "en-text", ar: "ar-hadith" };

function Snippet({ text, script, className = "" }: { text: string; script: Script; className?: string }) {
  return (
    <span className={`${TEXT_CLASS[script]} ${className}`} lang={script === "bn" ? undefined : script} dir={script === "ar" ? "rtl" : undefined}>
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

/** A repeated parameter (?q=a&q=b) arrives as an array: take the first. */
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function SearchPage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  // long enough for a pasted text to check (search-fuzzy.ts isPaste), short enough for the address (PASTE_MAX)
  const asked = first(sp.q).trim();
  const q = asked.slice(0, PASTE_MAX);
  const tabParam = first(sp.tab);
  const tab = tabParam === "quran" || tabParam === "hadith" ? tabParam : "all";
  const page = Math.max(1, Math.floor(Number(first(sp.page))) || 1);
  const acceptedOnly = first(sp.sahih) === "1";
  // "বুখারী আধুনিক ৬৯৫" is the printed book's number, never the app's own ৬৯৫
  const book = q ? parseBookQuery(q) : null;
  const jump = q && !book ? parseJump(q) : null;
  const script = detectScript(q);
  const words = q ? [...new Set(splitQuery(q, script).map((w) => w.raw))] : [];

  // "বুখারী আধুনিক ৬৯৫": the printed book's number (book-numbers.ts); found, it is shown alone
  const bookHits = book ? (findByBookNumber(book) ?? []) : null;
  const bookOnly = Boolean(bookHits?.length);
  // a pasted text is checked word by word (pasteSearch), not searched for all its words
  const paste = words.length > 0 && !bookOnly && isPaste(q, script);
  const searching = words.length > 0 && !bookOnly && !paste;

  const library = searching && tab === "all" && page === 1 ? searchLibraryFor(q) : [];
  const quran = searching && tab !== "hadith" ? searchQuran(q, tab === "quran" ? PER : 6, tab === "quran" ? (page - 1) * PER : 0) : null;
  const hadith = searching && tab !== "quran" ? searchHadith(q, { limit: tab === "hadith" ? PER : 8, offset: tab === "hadith" ? (page - 1) * PER : 0, acceptedOnly }) : null;
  // "মুসলিম ৮২ক" finds no text, only its jump: show that alone
  const onlyJump = Boolean(jump) && tab === "all" && quran?.total === 0 && hadith?.total === 0 && !acceptedOnly;
  const exactCount = library.length + (quran?.total ?? 0) + (hadith?.total ?? 0);
  // almost nothing in this spelling: the near spellings too ("কাছাকাছি মিল"), after what was found
  const near =
    searching && tab === "all" && !onlyJump && quran && hadith && exactCount < FEW
      ? nearSearch(q, {
          acceptedOnly,
          skipAyahs: quran.hits.map((a) => a.id),
          skipHadith: hadith.hits.map((h) => h.id),
          skipLibrary: library.map((h) => `${h.e.kind}:${h.e.id}`),
        })
      : null;
  const nothing = !jump && !near && tab === "all" && words.length > 1 && quran?.total === 0 && hadith?.total === 0 && !acceptedOnly;
  const pasted = paste ? pasteSearch(q) : null;
  // a pasted text's records, as one list, the most of it first (search-parts.tsx pasteList)
  const pastedRows: Row[] = pasted
    ? pasteList(
        pasted.library.map((h) => ({
          key: `${h.e.kind}:${h.e.id}`,
          href: libraryHref(h.e),
          title: h.e.citation,
          grade: h.e.grade,
          place: h.e.place,
          segs: h.segs,
          share: h.share,
          missing: h.missing,
        })),
        pasted.quran.map((a) => ({
          key: `q${a.id}`,
          href: quranHref(a.surah, a.ayah),
          title: `সূরা ${SURAH_NAMES_BN[a.surah - 1]} ${bn(a.surah)}:${bn(a.ayah)}${a.to ? `–${bn(a.to)}` : ""}`,
          segs: a.segs,
          share: a.share,
          missing: a.missing,
        })),
        pasted.hadith.map((h) => ({
          key: `h${h.id}`,
          href: hadithHref(h.collection, h.ref),
          title: `${COLLECTION_BY_SLUG[h.collection]?.bn ?? h.collection} ${bnHadithNumber(h.ref)}`,
          grade: h.grade_class,
          segs: h.segs,
          share: h.share,
          missing: h.missing,
        })),
      )
    : [];
  // nothing in this spelling, something in a near one: that first, without the empty lists
  const nearFirst = Boolean(near) && exactCount === 0;
  const nearPart = near && (
    <NearSection typed={q} words={near.words.join(" ")} searchHref={`/search?q=${encodeURIComponent(near.words.join(" "))}`} exactNone={exactCount === 0} first={nearFirst}>
      <RowList
        script={script}
        rows={[
          ...near.library.map((h) => ({
            key: `${h.e.kind}:${h.e.id}`,
            href: libraryHref(h.e),
            title: h.e.citation,
            grade: h.e.grade,
            place: h.e.place,
            segs: h.segs,
          })),
          ...near.quran.hits.map((a) => ({
            key: `q${a.id}`,
            href: quranHref(a.surah, a.ayah),
            title: `সূরা ${SURAH_NAMES_BN[a.surah - 1]} ${bn(a.surah)}:${bn(a.ayah)}`,
            segs: script === "ar" ? [] : splitSnippet(a.snippet),
          })),
          ...near.hadith.hits.map((h) => ({
            key: `h${h.id}`,
            href: hadithHref(h.collection, h.ref),
            title: `${COLLECTION_BY_SLUG[h.collection]?.bn ?? h.collection} ${bnHadithNumber(h.ref)}`,
            grade: h.grade_class,
            segs: script === "ar" ? [] : splitSnippet(h.snippet),
          })),
        ] satisfies Row[]}
      />
    </NearSection>
  );
  const href = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q, tab, sahih: acceptedOnly ? "1" : undefined, ...o };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "tab" && v === "all")) p.set(k, v);
    return `/search?${p}`;
  };

  return (
    <div className="rise mx-auto max-w-3xl gutter pt-8 sm:px-6">
      <h1 className="display text-[2rem] text-ink">খুঁজুন</h1>

      <form action="/search" className="relative mt-6" role="search">
        <IconSearch size={20} className="pointer-events-none absolute top-1/2 left-[14px] -translate-y-1/2 text-ink-3" />
        <input
          name="q"
          defaultValue={q}
          className="field !min-h-14 !rounded-2xl !pl-[44px] !text-[1.05rem]"
          placeholder="যেমন: নামাজ ছেড়ে দেওয়া, ২:২৫৫, বুখারী ৫২৭"
          autoFocus={!q}
          aria-label="খোঁজার শব্দ"
          maxLength={PASTE_MAX}
        />
        {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
        {acceptedOnly && <input type="hidden" name="sahih" value="1" />}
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
          <p className="mt-8 text-[0.95rem] leading-7 text-ink-3">
            সরাসরি যেতে লিখুন: <span className="font-medium text-ink-2">২:২৫৫</span> (সূরা:আয়াত), <span className="font-medium text-ink-2">বুখারী ৫২৭</span>,{" "}
            <span className="font-medium text-ink-2">মুসলিম ৮২ক</span>, <span className="font-medium text-ink-2">তিরমিযী ২৬২১</span>; বাংলা বইয়ের নম্বরে:{" "}
            <span className="font-medium text-ink-2">বুখারী আধুনিক ৬৯৫</span>, <span className="font-medium text-ink-2">মুসলিম ইফা ১২২৫</span>
          </p>
          <p className="mt-3 text-[0.95rem] leading-7 text-ink-3">কোথাও পাওয়া কোনো হাদিস বা আয়াতের লেখা মিলিয়ে দেখতে পুরো লেখাটি এখানে বসিয়ে খুঁজুন।</p>
        </section>
      )}

      {book && bookHits && (
        <BookSection
          label={bookQueryLabel(book, book.collection ? COLLECTION_BY_SLUG[book.collection]?.bn : undefined)}
          rows={bookHits.map((h) => ({
            key: `${h.collection}:${h.ref}`,
            href: hadithHref(h.collection, h.ref),
            title: `${COLLECTION_BY_SLUG[h.collection]?.bn ?? h.collection} ${bnHadithNumber(h.ref)}${h.part ? ` (${h.part})` : ""}`,
          }))}
          fewNumbers={book.edition === "if" && book.collection !== "muslim"}
        />
      )}

      {q && jump && (
        <Link href={jump.href} className="leaf mt-6 flex items-center justify-between p-4 !shadow-none hover:!border-rule-strong">
          <span>
            <span className="eyebrow block">সরাসরি যান</span>
            <span className="font-semibold text-ink">{jump.label}</span>
          </span>
          <IconArrowUpRight className="text-green-2" />
        </Link>
      )}

      {q && !words.length && !jump && <p className="mt-6 text-ink-3">খোঁজার মতো কোনো শব্দ পাওয়া যায়নি। একটি শব্দ লিখে আবার খুঁজুন।</p>}

      {pasted && (
        <>
          <PasteIntro strong={pastedRows.some((r) => pasteStrong(r.share ?? 0))} any={pastedRows.length > 0} long={asked.length >= PASTE_MAX} />
          {pastedRows.length > 0 && (
            <div className="mt-4">
              <RowList script={script} rows={pastedRows} show={8} more="আরও মিল" />
            </div>
          )}
        </>
      )}

      {searching && (
        <>
          <LibrarySection
            script={script}
            rows={library.map((h) => ({ key: `${h.e.kind}:${h.e.id}`, href: libraryHref(h.e), title: h.e.citation, grade: h.e.grade, place: h.e.place, segs: h.segs }))}
          />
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

          {nearFirst && nearPart}

          {nothing && (
            <div className="mt-6">
              <p className="text-ink-3">সব শব্দ একসাথে কোথাও মেলেনি। আলাদা করে খুঁজে দেখুন:</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {words.map((w) => (
                  <Link key={w} href={`/search?q=${encodeURIComponent(w)}`} className="chip">
                    {w}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {quran && !onlyJump && !nearFirst && (
            <section className="mt-6" aria-labelledby="rq">
              {tab === "all" && (
                <h2 id="rq" className="display mb-2 text-[1.2rem]">
                  কুরআন <span className="text-[0.95rem] text-ink-3">· {bn(quran.total)}টি আয়াত</span>
                </h2>
              )}
              {quran.total === 0 && <p className="py-4 text-ink-3">কুরআনে মেলেনি।</p>}
              <ul className="divide-y divide-rule">
                {quran.hits.map((a) => (
                  <li key={a.id}>
                    <Link href={`/quran/${a.surah}#${a.ayah}`} className="group block py-4">
                      <span className="text-[0.95rem] font-semibold text-green-2">
                        সূরা {SURAH_NAMES_BN[a.surah - 1]} {bn(a.surah)}:{bn(a.ayah)}
                      </span>
                      {script === "ar" ? (
                        // the search's Arabic is a plain form (no harakat, letters folded): show the ayah itself
                        <span lang="ar" dir="rtl" className="ar-hadith mt-1 line-clamp-2">
                          {a.ar}
                        </span>
                      ) : (
                        <Snippet text={a.snippet} script={script} className="mt-1 block group-hover:text-ink" />
                      )}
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

          {hadith && !onlyJump && !nearFirst && (
            <section className="mt-8" aria-labelledby="rh">
              {tab === "all" && (
                <h2 id="rh" className="display mb-2 text-[1.2rem]">
                  হাদিস <span className="text-[0.95rem] text-ink-3">· {bn(hadith.total)}টি</span>
                </h2>
              )}
              {hadith.total === 0 && <p className="py-4 text-ink-3">{acceptedOnly ? "সহীহ বা হাসান হাদিসে মেলেনি।" : "হাদিসে মেলেনি।"}</p>}
              <ul className="divide-y divide-rule">
                {hadith.hits.map((h) => (
                  <li key={h.id}>
                    <Link href={`/hadith/${h.collection}/${h.ref}`} className="group block py-4">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-[0.95rem] font-semibold text-green-2">
                          {COLLECTION_BY_SLUG[h.collection]?.bn} {bnHadithNumber(h.ref)}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[0.95rem] font-semibold ${
                            h.grade_class === "sahih" || h.grade_class === "hasan" ? "bg-green-wash text-green" : h.grade_class === "daif" ? "bg-madder-wash text-madder" : "bg-paper-sunk text-ink-3"
                          }`}
                        >
                          {GRADE_CLASS_BN[h.grade_class]}
                        </span>
                      </span>
                      {script !== "ar" && <Snippet text={h.snippet} script={script} className="mt-1 block" />}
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

          {near && !nearFirst && nearPart}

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
