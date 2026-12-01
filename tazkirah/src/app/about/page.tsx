import type { Metadata } from "next";
import Link from "next/link";
import { CATEGORY_LABELS, DEEDS, type DeedCategory } from "@/content/deeds";
import { getLibrary } from "@/server/library";
import { refHref } from "@/lib/citation";
import { bn } from "@/lib/bn";
import { Divider, Mark } from "@/components/ornament";
import { IconChevron } from "@/components/icons";

export const metadata: Metadata = { title: "নীতিমালা ও উৎস" };

const SOURCES = [
  { name: "কুরআনের আরবি পাঠ (উসমানি) ও অনুবাদ", detail: "Quran.com API — ড. আবু বকর মুহাম্মাদ যাকারিয়া, তাইসীরুল কুরআন (তাওহীদ পাবলিকেশন্স), Saheeh International", href: "https://quran.com" },
  { name: "মাওলানা মুহিউদ্দীন খানের অনুবাদ", detail: "fawazahmed0/quran-api", href: "https://github.com/fawazahmed0/quran-api" },
  { name: "হাদিস: আরবি, বাংলা, ইংরেজি ও মান-নির্ণয়", detail: "fawazahmed0/hadith-api — বুখারী, মুসলিম, আবু দাউদ, তিরমিযী, নাসাঈ, ইবনে মাজাহ, মুয়াত্তা ও চল্লিশ হাদিস", href: "https://github.com/fawazahmed0/hadith-api" },
  { name: "অন্যান্য হাদিস গ্রন্থ (আরবি ও ইংরেজি)", detail: "AhmedBaset/hadith-json (sunnah.com থেকে সংকলিত) — মুসনাদে আহমাদ, দারিমী, রিয়াদুস সালেহীন, আদাবুল মুফরাদ, বুলুগুল মারাম, মিশকাত, শামায়েল", href: "https://github.com/AhmedBaset/hadith-json" },
  { name: "তিলাওয়াত", detail: "মিশারি রাশিদ আল-আফাসি — everyayah.com; না পেলে একই রেকর্ডিং cdn.islamic.network, verses.quran.com বা quranicaudio.com থেকে", href: "https://everyayah.com" },
  { name: "নামাজের সময়ের হিসাব", detail: "adhan-js (জ্যোতির্বিজ্ঞানভিত্তিক হিসাব)", href: "https://github.com/batoulapps/adhan-js" },
];

export default function AboutPage() {
  const lib = getLibrary();
  const cats = Object.keys(CATEGORY_LABELS) as DeedCategory[];
  const totalPassages = Object.values(lib.deeds).reduce((n, l) => n + l.length, 0);
  return (
    <div className="rise mx-auto max-w-2xl px-4 pt-8 sm:px-6">
      <h1 className="display text-[2.1rem] text-ink">নীতিমালা ও উৎস</h1>

      <section className="mt-8 space-y-6">
        {[
          ["শুধু কুরআন ও হাদিস", "অ্যাপে দেখানো প্রতিটি ধর্মীয় বক্তব্য কুরআনের আয়াত বা হাদিসের মূল পাঠ থেকে হুবহু নেওয়া, রেফারেন্সসহ। আমরা নিজেরা কোনো ধর্মীয় কথা, সারাংশ, ব্যাখ্যা বা ফতোয়া লিখি না; কোনো এআই দিয়েও লেখানো হয় না। অ্যাপের নিজের লেখা অংশ (যেমন “আসরের সময় হয়েছে”) শুধু সময় বা অ্যাপের কাজ বোঝায়।"],
          ["রিমাইন্ডারে শুধু সহীহ ও হাসান হাদিস", "সহীহ বুখারী ও সহীহ মুসলিমের হাদিস সহীহ হিসেবে গৃহীত। অন্যান্য গ্রন্থের ক্ষেত্রে উৎসে থাকা মুহাদ্দিসদের মান-নির্ণয় (প্রধানত শায়খ আলবানী) দেখানো হয়। যঈফ, মাওযূ বা মুনকার কোনো হাদিস রিমাইন্ডারে পাঠানো হয় না — বিল্ডের সময় স্বয়ংক্রিয়ভাবে যাচাই হয়।"],
          ["হুবহু উদ্ধৃতি, যন্ত্রে যাচাই করা", "নোটিফিকেশনের ছোট জায়গায় হাদিসের মূল বক্তব্যের অংশটুকু দেখানো হয়। সেই অংশ উৎসের বাংলা পাঠের হুবহু অংশ কি না, তা প্রতিবার বিল্ডের সময় প্রোগ্রাম মিলিয়ে দেখে; না মিললে অ্যাপ তৈরিই হয় না। পূর্ণ হাদিস সবসময় এক চাপ দূরে।"],
          ["একই উদ্ধৃতি বারবার নয়", "প্রতিটি আমলের উদ্ধৃতিগুলো একটি নির্দিষ্ট ক্রমে ঘুরে আসে: পুরো তালিকা দেখানো শেষ না হলে কোনোটি আবার আসে না, আর তালিকা যথেষ্ট বড় হলে এক মাসের মধ্যে কোনো পুনরাবৃত্তি হয় না। কোনো নির্দিষ্ট ওয়াক্তের হাদিস (যেমন আসর-সংক্রান্ত) শুধু সেই ওয়াক্তেই আসে।"],
          ["অনুবাদ", "কুরআনের অনুবাদগুলো পরিচিত আলেমদের করা; অনুবাদকের টীকা-চিহ্ন (ব্যাখ্যা) বাদ দেওয়া হয়েছে। অনুবাদ মূল আরবির অর্থ বোঝার সহায়ক — মূল সবসময় পাশে দেওয়া থাকে।"],
          ["“হাদিসে উদ্ধৃত আয়াত”", "কোনো হাদিসের আরবি পাঠে একটি আয়াতের শব্দাবলি হুবহু থাকলে প্রোগ্রাম তা মিলিয়ে দেখায়। এটি তাফসির বা ব্যাখ্যা নয় — শুধু দুই মূল পাঠের শাব্দিক মিল।"],
          ["গোপনীয়তা", "নাম, ফোন নম্বর বা অ্যাকাউন্ট লাগে না। ডিভাইসটি একটি এলোমেলো কোড দিয়ে চেনা হয়। এলাকা শুধু নামাজের সময় হিসাবের জন্য, আর ইমেইল শুধু যাচাইয়ের পর রিমাইন্ডার পাঠাতে ব্যবহৃত হয়। “আমল” পাতা থেকে সব তথ্য মুছে ফেলা যায়।"],
        ].map(([t, d]) => (
          <div key={t}>
            <h2 className="font-semibold text-ink">{t}</h2>
            <p className="mt-1 leading-8 text-ink-2">{d}</p>
          </div>
        ))}
        <p className="rounded-xl bg-madder-wash px-4 py-3 text-[0.92rem] leading-7 text-madder">
          রিমাইন্ডারের জন্য উদ্ধৃতিগুলো আমরা বেছে নিয়েছি ও মূল পাঠের সাথে মিলিয়েছি; তবু কোনো ভুল চোখে পড়লে জানাবেন। মাসআলা বা ফতোয়ার জন্য বিজ্ঞ আলেমের শরণাপন্ন হোন।
        </p>
      </section>

      <Divider className="my-10" />

      <section aria-labelledby="src">
        <h2 id="src" className="display text-[1.4rem]">
          উৎস
        </h2>
        <ul className="mt-4 space-y-4">
          {SOURCES.map((s) => (
            <li key={s.name}>
              <a href={s.href} target="_blank" rel="noreferrer" className="font-medium text-ink hover:text-green">
                {s.name}
              </a>
              <p className="text-[0.88rem] text-ink-3">{s.detail}</p>
            </li>
          ))}
        </ul>
      </section>

      <Divider className="my-10" />

      <section aria-labelledby="lib">
        <h2 id="lib" className="display text-[1.4rem]">
          রিমাইন্ডারে যা পাঠানো হয়
        </h2>
        <p className="mt-1 mb-6 text-[0.92rem] text-ink-3">
          {bn(DEEDS.length)}টি আমলের জন্য মোট {bn(totalPassages)}টি যাচাই করা উদ্ধৃতি — আমলে চাপ দিয়ে তালিকা খুলুন, যেকোনো উদ্ধৃতিতে চাপ দিয়ে মূল পাঠ দেখুন।
        </p>
        <div className="space-y-8">
          {cats.map((c) => (
            <div key={c}>
              <h3 className="eyebrow mb-3">{CATEGORY_LABELS[c].title}</h3>
              <div className="divide-y divide-rule border-y border-rule">
                {DEEDS.filter((d) => d.category === c).map((d) => {
                  const list = lib.deeds[d.id] ?? [];
                  const count = (t: string) => list.filter((p) => p.tone === t).length;
                  return (
                    <details key={d.id} className="group">
                      <summary className="flex cursor-pointer list-none items-baseline gap-3 py-3 [&::-webkit-details-marker]:hidden">
                        <IconChevron size={15} className="shrink-0 self-center text-ink-3 transition-transform group-open:rotate-90" />
                        <span className="font-semibold text-ink">{d.title}</span>
                        <span className="ml-auto shrink-0 text-[0.8rem] text-ink-3">
                          {bn(list.length)}টি · <span className="text-madder">{bn(count("warning"))} সতর্কবাণী</span> ·{" "}
                          <span className="text-green">{bn(count("virtue"))} ফজিলত</span>
                          {count("guidance") > 0 && <> · {bn(count("guidance"))} নির্দেশনা</>}
                        </span>
                      </summary>
                      <div className="flex flex-wrap gap-1.5 pb-4 pl-7">
                        {list.map((p) => (
                          <Link
                            key={p.ref}
                            href={refHref(p.ref)}
                            className={`rounded-full border px-2.5 py-0.5 text-[0.78rem] transition hover:border-ink-3 ${
                              p.tone === "warning"
                                ? "border-madder/30 text-madder"
                                : p.tone === "virtue"
                                  ? "border-green/30 text-green"
                                  : "border-rule-strong text-ink-2"
                            }`}
                          >
                            {p.citation}
                          </Link>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      <Divider className="my-10" />

      <section aria-labelledby="maker" className="pb-10">
        <h2 id="maker" className="display text-[1.4rem]">
          নির্মাতা
        </h2>
        <div className="leaf mt-4 flex items-center gap-4 p-5 !shadow-none">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-green-wash text-green">
            <Mark size={26} />
          </span>
          <div>
            <p className="text-ink-2">
              তাযকিরাহ তৈরি করেছে <span className="font-semibold tracking-[0.08em] text-ink">QBEXEL</span>
            </p>
            <p className="mt-0.5 text-[0.9rem] text-ink-3">প্রতিষ্ঠাতা · Alvy Riad</p>
          </div>
        </div>
      </section>
    </div>
  );
}
