/**
 * The search's own sections (search ১১, ২৮), the same in both builds: the verified library first, a book
 * number's record, the near spellings ("কাছাকাছি মিল") and a pasted text's check. Plain markup with links:
 * the web page renders them on the server, the app's search in the client.
 */
import Link from "next/link";
import type { Script, Seg } from "@/lib/search-shared";
import { GRADE_CLASS_BN, type GradeClass } from "@/lib/grades";
import { PASTE_MAX, pasteStrong, shareFives, shareLabel } from "@/lib/search-fuzzy";
import { bn } from "@/lib/bn";
import { IconArrowUpRight } from "./icons";

const TEXT_CLASS: Record<Script, string> = { bn: "bn-text", en: "en-text", ar: "ar-hadith" };

export function HitText({ segs, script }: { segs: Seg[]; script: Script }) {
  if (!segs.length) return null;
  return (
    <span className={`mt-1 block ${TEXT_CLASS[script]}`} lang={script === "bn" ? undefined : script} dir={script === "ar" ? "rtl" : undefined}>
      {segs.map((s, i) =>
        s.hit ? (
          <mark key={i} className="hit">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </span>
  );
}

export function GradePill({ g }: { g: GradeClass }) {
  const ok = g === "sahih" || g === "hasan";
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-[0.95rem] font-semibold ${ok ? "bg-green-wash text-green" : g === "daif" ? "bg-madder-wash text-madder" : "bg-paper-sunk text-ink-3"}`}>
      {GRADE_CLASS_BN[g]}
    </span>
  );
}

/** One result: where it is, its grade, the matched words; for a pasted text, how much of it. */
export type Row = {
  key: string;
  href: string;
  title: string;
  /** A hadith's grade (none for the Quran). */
  grade?: GradeClass | null;
  /** Where in the app (the verified library's entries). */
  place?: string;
  segs: Seg[];
  /** A pasted text: how much of it this record holds in one place, and the words it doesn't. */
  share?: number;
  missing?: string[];
};

function RowItem({ r, script }: { r: Row; script: Script }) {
  const strong = r.share === undefined || pasteStrong(r.share);
  return (
    <li>
      <Link href={r.href} className="group block py-4">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[0.95rem] font-semibold text-green-2">{r.title}</span>
          {r.grade && strong && <GradePill g={r.grade} />}
          {r.place && <span className="text-[0.95rem] text-ink-3">{r.place}</span>}
        </span>
        {r.share !== undefined && (
          <span className="mt-1 block text-[0.95rem] font-medium text-ink-2">আপনার লেখার প্রায় {shareLabel(r.share)}% শব্দ এখানে আছে</span>
        )}
        {/* a pasted text's partial match: the record's grade, said to be the record's, not the text's */}
        {r.grade && !strong && (
          <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[0.95rem] text-ink-2">
            এই হাদিসের মান: <GradePill g={r.grade} />
          </span>
        )}
        <HitText segs={r.segs} script={script} />
        {r.share !== undefined && strong && r.missing && r.missing.length > 0 && (
          <span className="mt-1 block text-[0.95rem] leading-7 text-ink-3">
            এখানে নেই: {r.missing.join(", ")}
          </span>
        )}
      </Link>
    </li>
  );
}

/** A list of results, the first `show` open and the rest behind "আরও". */
export function RowList({ rows, script, show = rows.length, more = "আরও" }: { rows: Row[]; script: Script; show?: number; more?: string }) {
  const head = rows.slice(0, show);
  const rest = rows.slice(show);
  return (
    <>
      <ul className="divide-y divide-rule">
        {head.map((r) => (
          <RowItem key={r.key} r={r} script={script} />
        ))}
      </ul>
      {rest.length > 0 && (
        // 8px from the last row above and from the first row it opens (a row's tap must not land on it)
        <details className="group mt-2">
          <summary className="btn btn-text !px-0 list-none">
            <span className="group-open:hidden">
              {more} ({bn(rest.length)}টি)
            </span>
            <span className="hidden group-open:inline">কম দেখান</span>
          </summary>
          <ul className="mt-2 divide-y divide-rule border-t border-rule">
            {rest.map((r) => (
              <RowItem key={r.key} r={r} script={script} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** The verified library's results, first, under their own heading. */
export function LibrarySection({ rows, script }: { rows: Row[]; script: Script }) {
  if (!rows.length) return null;
  return (
    <section className="mt-6" aria-labelledby="rl">
      <h2 id="rl" className="display mb-1 text-[1.2rem]">
        যাচাই করা পাঠ <span className="text-[0.95rem] text-ink-3">· {bn(rows.length)}টি</span>
      </h2>
      <p className="text-[0.95rem] leading-7 text-ink-3">এই অ্যাপের রিমাইন্ডার ও দোয়ার পাতায় যা আছে</p>
      <RowList rows={rows} script={script} show={4} more="আরও যাচাই করা পাঠ" />
    </section>
  );
}

/** "বুখারী আধুনিক ৬৯৫": the record (or the records, when the book's hadith is several here), or that it is not known. */
export function BookSection({
  label,
  rows,
  fewNumbers,
}: {
  /** "সহীহ বুখারী, আধুনিক প্রকাশনী ৬৯৫" */
  label: string;
  rows: { key: string; href: string; title: string }[];
  /** Bukhari in ইসলামিক ফাউন্ডেশন: the sources give few of its numbers. */
  fewNumbers: boolean;
}) {
  if (rows.length === 1) {
    return (
      <Link href={rows[0].href} className="leaf mt-6 flex items-center justify-between gap-3 p-4 !shadow-none hover:!border-rule-strong">
        <span>
          <span className="eyebrow block">{label}</span>
          <span className="font-semibold text-ink">{rows[0].title}</span>
        </span>
        <IconArrowUpRight className="shrink-0 text-green-2" />
      </Link>
    );
  }
  if (rows.length > 1) {
    return (
      <section className="leaf mt-6 p-4 !shadow-none" aria-label={label}>
        <p className="eyebrow">{label}</p>
        <p className="mt-1 text-[0.95rem] leading-7 text-ink-3">বইয়ের এই হাদিসটি এই অ্যাপে {bn(rows.length)}টি নম্বরে আছে:</p>
        <ul className="mt-1 space-y-2">
          {rows.map((r) => (
            <li key={r.key}>
              <Link href={r.href} className="flex min-h-12 items-center justify-between gap-3 font-semibold text-ink hover:text-green">
                {r.title}
                <IconArrowUpRight size={18} className="shrink-0 text-green-2" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  return (
    <div className="leaf mt-6 p-4 !shadow-none">
      <p className="text-ink">{label}: এই নম্বরটি এই অ্যাপের তথ্যে পাওয়া যায়নি।</p>
      {fewNumbers && <p className="mt-1 text-[0.95rem] leading-7 text-ink-3">বুখারীর ইসলামিক ফাউন্ডেশন নম্বর আমাদের উৎসে অল্প কয়েকটি হাদিসেই আছে।</p>}
      <p className="mt-1 text-[0.95rem] leading-7 text-ink-3">নিচে লেখার মধ্যে খোঁজার ফল দেখুন।</p>
    </div>
  );
}

/**
 * The near spellings' results, and the spelling to search for: after the exact ones, or (`first`) in their
 * place when this spelling found nothing at all.
 */
export function NearSection({
  typed,
  words,
  searchHref,
  exactNone,
  first = false,
  children,
}: {
  typed: string;
  /** The spelling the near results are for. */
  words: string;
  searchHref: string;
  exactNone: boolean;
  /** Shown first, the exact search's empty lists left out. */
  first?: boolean;
  children: React.ReactNode;
}) {
  const other = words.trim() !== typed.trim().toLowerCase();
  return (
    <section className={first ? "mt-6" : "mt-8 border-t border-rule pt-6"} aria-labelledby="rn">
      <h2 id="rn" className="display mb-1 text-[1.2rem]">
        কাছাকাছি মিল
      </h2>
      <p className="text-[0.95rem] leading-7 text-ink-3">
        {exactNone ? "হুবহু এই বানানে পাওয়া যায়নি।" : "হুবহু এই বানানে খুব কম পাওয়া গেছে।"} কাছাকাছি বানানে যা পাওয়া গেল:
      </p>
      {other && (
        <Link href={searchHref} className="chip mt-3 mb-2">
          “{words}” লিখে খুঁজুন
        </Link>
      )}
      {children}
    </section>
  );
}

/**
 * A pasted text's records as one list: the most of the text first, wherever in the collection it is; at
 * the same shown share (shareLabel), the verified library first, then the Quran, then the hadith.
 */
export function pasteList(library: Row[], quran: Row[], hadith: Row[]): Row[] {
  return [library, quran, hadith]
    .flatMap((rows, group) => rows.map((r, i) => ({ r, group, i, fives: shareFives(r.share ?? 0) })))
    .sort((a, b) => b.fives - a.fives || a.group - b.group || (b.r.share ?? 0) - (a.r.share ?? 0) || a.i - b.i)
    .map((x) => x.r);
}

/**
 * A pasted text's check: what it is, the note when no record holds (nearly) all of it, and when only its
 * start was checked (`long`: it reached PASTE_MAX). Never a verdict.
 */
export function PasteIntro({ strong, any, long }: { strong: boolean; any: boolean; long: boolean }) {
  return (
    <section className="mt-6" aria-labelledby="rp">
      <h2 id="rp" className="display mb-1 text-[1.2rem]">
        লেখাটি মিলিয়ে দেখা
      </h2>
      {any && (
        <p className="text-[0.95rem] leading-7 text-ink-3">
          এই অ্যাপের সংগ্রহে যে পাঠগুলোতে আপনার লেখার সবচেয়ে বেশি শব্দ এক জায়গায় আছে। শতাংশ মানে: আপনার লেখার কত ভাগ শব্দ সেখানে আছে।
        </p>
      )}
      {long && (
        <p className="mt-2 text-[0.95rem] leading-7 text-ink-2">
          লেখাটি লম্বা, তাই শুধু প্রথম {bn(PASTE_MAX)} অক্ষর মেলানো হলো। বাকি অংশ মেলাতে সেটুকু আলাদা করে বসিয়ে খুঁজুন।
        </p>
      )}
      {!strong && (
        <div className="leaf mt-4 p-4 !shadow-none">
          <p className="text-ink">{any ? "লেখাটির প্রায় পুরোটা (৮০% বা বেশি শব্দ) কোনো একটি পাঠে এক জায়গায় পাওয়া যায়নি।" : "এই অ্যাপের সংগ্রহে লেখাটি পাওয়া যায়নি।"}</p>
          <p className="mt-2 text-[0.95rem] leading-7 text-ink-2">
            এখানে কুরআন ও কয়েকটি হাদিসগ্রন্থের অনুবাদ আছে, সব হাদিস বা সব অনুবাদ নেই। তাই এখানে না পাওয়া মানেই লেখাটি ভিত্তিহীন নয়। লেখাটি সম্পর্কে জানতে একজন আলেমকে
            জিজ্ঞেস করুন।
          </p>
        </div>
      )}
    </section>
  );
}
