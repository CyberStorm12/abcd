"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { DEED_BY_ID } from "@/content/deeds";
import { syncProfile, update, useAppState } from "@/lib/store";
import { occurrencesOn } from "@/lib/schedule";
import { reminderTitle } from "@/lib/message";
import { ymdIn } from "@/lib/time";
import { bn, bnClock } from "@/lib/bn";
import { Channels, DeedPicker, PlacePicker, TonePicker, type ToneExample } from "./settings-parts";
import { IconBack } from "./icons";
import { Mark } from "./ornament";
import { IS_APP } from "@/lib/target";

const STEPS = [
  { key: "deeds", title: "কোন আমলগুলো নিয়মিত করতে চান?", sub: "যেগুলো বাদ পড়ছে বা নতুন শুরু করতে চান — বেছে নিন। পরে যেকোনো সময় বদলানো যাবে।" },
  { key: "tone", title: "কী দিয়ে মনে করাবো?", sub: "প্রতিটি রিমাইন্ডারে থাকবে কুরআনের আয়াত বা সহীহ/হাসান হাদিস — হুবহু, রেফারেন্সসহ।" },
  { key: "place", title: "আপনার এলাকা", sub: "নামাজের সময় এলাকা অনুযায়ী হিসাব হয়। লোকেশন শুধু এই হিসাবের কাজে লাগে।" },
  { key: "channels", title: "কোথায় পৌঁছাবে?", sub: IS_APP ? "এই ফোনে নোটিফিকেশন — ইন্টারনেট ছাড়াও নির্দিষ্ট সময়ে আসবে।" : "এই ফোনে নোটিফিকেশন, ইমেইল — বা দুটোই।" },
  { key: "done", title: "প্রস্তুত", sub: "আজ থেকে যে রিমাইন্ডারগুলো আসবে:" },
] as const;

export function Onboarding({ examples }: { examples: Record<"warning" | "virtue", ToneExample | null> }) {
  const app = useAppState();
  const router = useRouter();
  const [step, setStep] = useState(0);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  const today = useMemo(() => {
    if (!app?.settings.place) return [];
    return occurrencesOn(app.settings, ymdIn(new Date(), app.settings.place.tz));
  }, [app?.settings]);

  if (!app) return <div className="min-h-dvh" aria-busy />;
  const s = app.settings;
  const current = STEPS[step];
  const canNext =
    (current.key === "deeds" && s.deeds.length > 0) ||
    current.key === "tone" ||
    (current.key === "place" && Boolean(s.place)) ||
    current.key === "channels" ||
    current.key === "done";

  const finish = async () => {
    update((st) => ({ ...st, onboarded: true }));
    await syncProfile(true);
    router.push("/");
  };

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-3.5rem)] max-w-xl flex-col px-4 sm:px-6">
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-4 bg-paper/90 px-4 pt-4 pb-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex items-center gap-3">
          {step > 0 ? (
            <button type="button" onClick={() => setStep(step - 1)} className="grid size-9 place-items-center rounded-full hover:bg-paper-sunk" aria-label="আগের ধাপ">
              <IconBack size={20} />
            </button>
          ) : (
            <Link href="/" className="grid size-9 place-items-center rounded-full hover:bg-paper-sunk" aria-label="ফিরে যান">
              <IconBack size={20} />
            </Link>
          )}
          <ol className="flex flex-1 gap-1.5" aria-label={`ধাপ ${bn(step + 1)} / ${bn(STEPS.length)}`}>
            {STEPS.map((x, i) => (
              <li key={x.key} className={`h-1 flex-1 rounded-full transition-colors ${i <= step ? "bg-green" : "bg-rule"}`} />
            ))}
          </ol>
          <span className="w-10 text-right text-[0.8rem] text-ink-3 tabular-nums">
            {bn(step + 1)}/{bn(STEPS.length)}
          </span>
        </div>
      </div>

      <div key={current.key} className="rise flex-1 pt-4 pb-32">
        <h1 className="display text-[1.75rem] leading-snug text-ink">{current.title}</h1>
        <p className="mt-2 mb-7 text-[0.98rem] leading-7 text-ink-2">{current.sub}</p>

        {current.key === "deeds" && <DeedPicker settings={s} />}
        {current.key === "tone" && (
          <>
            <TonePicker tone={s.tone} examples={examples} />
            <label className="mt-6 flex items-start gap-3 rounded-xl bg-paper-sunk p-4" aria-checked={s.followUp}>
              <input
                type="checkbox"
                className="mt-1 size-4 accent-[var(--green)]"
                checked={s.followUp}
                onChange={(e) => update((st) => ({ ...st, settings: { ...st.settings, followUp: e.target.checked } }), { sync: true })}
              />
              <span className="text-[0.92rem] leading-6 text-ink-2">
                নামাজ আদায় করে টিক না দিলে ওয়াক্ত শেষ হওয়ার {bn(20)} মিনিট আগে আরেকবার মনে করাবে
              </span>
            </label>
          </>
        )}
        {current.key === "place" && <PlacePicker settings={s} />}
        {current.key === "channels" && <Channels app={app} />}
        {current.key === "done" && (
          <div className="space-y-6">
            {today.length ? (
              <ol className="leaf divide-y divide-rule !shadow-none">
                {today.map((o) => (
                  <li key={o.slot} className="flex items-center gap-4 px-4 py-3">
                    <span className="w-24 shrink-0 text-[0.88rem] text-ink-3 tabular-nums">{bnClock(o.at, s.place!.tz)}</span>
                    <span>
                      <span className="block font-medium text-ink">{reminderTitle(o)}</span>
                      <span className="text-[0.82rem] text-ink-3">{DEED_BY_ID[o.deedId]?.title}</span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="sunk p-4 text-[0.92rem] text-ink-3">আজ আর কোনো রিমাইন্ডার নেই; কাল থেকে নির্ধারিত সময়ে আসবে।</p>
            )}
            {!app.push && app.emailStatus === "none" && (
              <p className="rounded-xl bg-madder-wash px-4 py-3 text-[0.9rem] text-madder">
                {IS_APP ? "নোটিফিকেশন চালু না করলে রিমাইন্ডার আসবে না।" : "নোটিফিকেশন বা ইমেইল চালু না করলে রিমাইন্ডার পৌঁছাবে না।"} পরে “আমল” পাতা থেকে চালু করা যাবে।
              </p>
            )}
            <div className="flex items-center gap-3 text-ink-3">
              <Mark size={18} className="text-gold" />
              <p className="text-[0.88rem]">প্রতিটি উদ্ধৃতি কুরআন বা হাদিসের মূল পাঠ থেকে, রেফারেন্সসহ।</p>
            </div>
          </div>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <span className="text-[0.85rem] text-ink-3">
            {current.key === "deeds" && (s.deeds.length ? `${bn(s.deeds.length)}টি আমল বাছাই করা হয়েছে` : "অন্তত একটি বেছে নিন")}
            {current.key === "place" && !s.place && "এলাকা বেছে নিন"}
            {current.key === "channels" && !app.push && app.emailStatus === "none" && "পরেও চালু করা যাবে"}
          </span>
          {current.key === "done" ? (
            <button type="button" className="btn btn-primary px-8" onClick={finish}>
              শুরু করুন
            </button>
          ) : (
            <button type="button" className="btn btn-primary px-8" disabled={!canNext} onClick={() => setStep(step + 1)}>
              পরের ধাপ
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
