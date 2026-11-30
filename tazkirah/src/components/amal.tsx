"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DEED_BY_ID } from "@/content/deeds";
import { update, updateSettings, useAppState, type AppState } from "@/lib/store";
import { TRANSLATIONS, type Translation } from "@/lib/settings";
import { bn } from "@/lib/bn";
import { Channels, DeedPicker, PlacePicker, TonePicker, type ToneExample } from "./settings-parts";
import dynamic from "next/dynamic";
import { IS_APP } from "@/lib/target";

const UpcomingReminders = dynamic(() => import("./app-notify-ui").then((m) => m.UpcomingReminders), { ssr: false });

type InboxItem = { at: number; deed: string; ref: string; title: string; url: string };

function Section({ id, title, sub, children }: { id: string; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20">
      <h2 id={`${id}-h`} className="display text-[1.4rem] text-ink">
        {title}
      </h2>
      {sub && <p className="mt-1 mb-4 text-[0.92rem] text-ink-3">{sub}</p>}
      <div className={sub ? "" : "mt-4"}>{children}</div>
    </section>
  );
}

export function Amal({ examples }: { examples: Record<"warning" | "virtue", ToneExample | null> }) {
  const app = useAppState();
  const params = useSearchParams();
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);

  // pick up email verification state from the server (link opened in the mail app)
  useEffect(() => {
    if (!app || IS_APP) return;
    const flag = params.get("email");
    if (flag === "verified") setNotice("ইমেইল যাচাই সম্পন্ন — এখন থেকে রিমাইন্ডার ইমেইলেও আসবে।");
    if (flag === "invalid") setNotice("যাচাই লিংকটি আর কার্যকর নয়। নতুন লিংক পাঠান।");
    fetch(`/api/profile?id=${app.id}`)
      .then((r) => r.json())
      .then((d: { exists?: boolean; email?: string | null; emailStatus?: AppState["emailStatus"]; devices?: number }) => {
        if (!d.exists) return;
        update((s) => ({ ...s, email: d.email ?? s.email, emailStatus: d.emailStatus ?? s.emailStatus }));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app?.id]);

  if (!app) return <div className="min-h-dvh" aria-busy />;
  if (!app.onboarded) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="display text-[1.8rem]">এখনো কোনো আমল বাছাই করা হয়নি</h1>
        <p className="mt-3 text-ink-2">কয়েকটি ধাপে আমল, এলাকা আর নোটিফিকেশন ঠিক করে নিন।</p>
        <Link href="/start" className="btn btn-primary mt-8 px-8">
          শুরু করুন
        </Link>
      </div>
    );
  }
  const s = app.settings;

  const wipe = async () => {
    if (!confirm("এই ডিভাইসের সব তথ্য ও সার্ভারে থাকা রিমাইন্ডার সেটিংস মুছে ফেলা হবে। নিশ্চিত?")) return;
    if (IS_APP) await import("@capacitor/local-notifications").then(async ({ LocalNotifications }) => {
      const { notifications } = await LocalNotifications.getPending();
      if (notifications.length) await LocalNotifications.cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
    }).catch(() => {});
    else await fetch("/api/profile", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: app.id }) }).catch(() => {});
    localStorage.removeItem("tazkirah:v1");
    router.push("/");
    location.reload();
  };

  return (
    <div className="rise mx-auto max-w-2xl space-y-12 px-4 pt-8 sm:px-6">
      <header>
        <p className="eyebrow">আমার আমল</p>
        <h1 className="display mt-1 text-[2rem] text-ink">রিমাইন্ডার ও সেটিংস</h1>
        <nav className="mt-4 flex flex-wrap gap-2 text-[0.88rem]" aria-label="এই পাতায়">
          {[
            ["#deeds", "আমল"],
            ["#tone", "ধরন"],
            ["#location", "এলাকা"],
            ["#channels", "নোটিফিকেশন"],
            ["#reading", "পড়ার সেটিংস"],
            ["#history", IS_APP ? "আগামী রিমাইন্ডার" : "পাঠানো রিমাইন্ডার"],
          ].map(([h, l]) => (
            <a key={h} href={h} className="chip !min-h-8">
              {l}
            </a>
          ))}
        </nav>
      </header>

      {notice && <p className="rounded-xl bg-green-wash px-4 py-3 text-[0.92rem] text-green">{notice}</p>}

      <Section id="deeds" title="আমল" sub={`${bn(s.deeds.length)}টি আমল চালু আছে।`}>
        <DeedPicker settings={s} />
        <TimeOverrides app={app} />
      </Section>

      <Section id="tone" title="রিমাইন্ডারের ধরন">
        <TonePicker tone={s.tone} examples={examples} />
        <label className="mt-4 flex items-start gap-3 rounded-xl bg-paper-sunk p-4">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-[var(--green)]"
            checked={s.followUp}
            onChange={(e) => updateSettings({ followUp: e.target.checked })}
          />
          <span className="text-[0.92rem] leading-6 text-ink-2">
            নামাজে টিক না দিলে ওয়াক্ত শেষ হওয়ার {bn(20)} মিনিট আগে আরেকবার মনে করাবে
          </span>
        </label>
      </Section>

      <Section id="location" title="এলাকা ও নামাজের সময়">
        <PlacePicker settings={s} />
        <label className="mt-5 block">
          <span className="eyebrow mb-1 block">হিজরি তারিখ সমন্বয় (চাঁদ দেখা অনুযায়ী)</span>
          <select className="field" value={s.hijriAdjust} onChange={(e) => updateSettings({ hijriAdjust: Number(e.target.value) })}>
            {[-2, -1, 0, 1, 2].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "কোনো সমন্বয় নেই (উম্মুল কুরা)" : `${n > 0 ? "+" : "−"}${bn(Math.abs(n))} দিন`}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <Section id="channels" title={IS_APP ? "নোটিফিকেশন" : "নোটিফিকেশন ও ইমেইল"}>
        <Channels app={app} />
      </Section>

      <Section id="reading" title="পড়ার সেটিংস">
        <div className="space-y-5">
          <label className="block">
            <span className="eyebrow mb-1 block">কুরআনের বাংলা অনুবাদ</span>
            <select className="field" value={s.translation} onChange={(e) => updateSettings({ translation: e.target.value as Translation })}>
              {(Object.keys(TRANSLATIONS) as Translation[]).map((t) => (
                <option key={t} value={t}>
                  {TRANSLATIONS[t].label} — {TRANSLATIONS[t].by}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="eyebrow mb-1 flex justify-between">
              <span>আরবি লেখার আকার</span>
              <span>{bn(Math.round(s.arScale * 100))}%</span>
            </span>
            <input
              type="range"
              min={0.8}
              max={1.6}
              step={0.1}
              value={s.arScale}
              onChange={(e) => updateSettings({ arScale: Number(e.target.value) })}
              className="w-full accent-[var(--green)]"
            />
            <p className="ar-quran mt-1 !text-center" style={{ ["--ar-scale" as string]: s.arScale }} lang="ar">
              بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
            </p>
          </label>
          <button
            type="button"
            role="switch"
            aria-checked={s.showEnglish}
            onClick={() => updateSettings({ showEnglish: !s.showEnglish })}
            className="flex w-full items-center justify-between gap-4 text-left"
          >
            <span>
              <span className="block font-medium text-ink">ইংরেজি অনুবাদও দেখান</span>
              <span className="text-[0.85rem] text-ink-3">কুরআন: Saheeh International · হাদিস: sunnah.com</span>
            </span>
            <span className="switch" aria-checked={s.showEnglish} />
          </button>
        </div>
      </Section>

      <Section id="history" title={IS_APP ? "আগামী রিমাইন্ডার" : "পাঠানো রিমাইন্ডার"}>
        {IS_APP ? <UpcomingReminders /> : <Inbox id={app.id} />}
      </Section>

      <section className="border-t border-rule pt-8 pb-6 text-[0.9rem] text-ink-3">
        <p>
          {IS_APP
            ? "সব তথ্য শুধু এই ফোনেই থাকে — কোনো সার্ভারে যায় না। নাম, ফোন নম্বর বা অ্যাকাউন্ট লাগে না।"
            : "এই ডিভাইসের পরিচয়: একটি এলোমেলো কোড। নাম, ফোন নম্বর বা অ্যাকাউন্ট লাগে না।"}{" "}
          <Link href="/about" className="link">
            নীতিমালা ও উৎস
          </Link>
        </p>
        <button type="button" onClick={wipe} className="btn btn-text mt-3 !px-0 !text-madder">
          আমার সব তথ্য মুছে ফেলুন
        </button>
      </section>
    </div>
  );
}

function TimeOverrides({ app }: { app: AppState }) {
  const s = app.settings;
  const timed = s.deeds.map((id) => DEED_BY_ID[id]).filter((d) => d && (d.schedule.type === "time" || d.schedule.type === "monthly"));
  if (!timed.length) return null;
  return (
    <div className="mt-6">
      <h3 className="eyebrow mb-2">রিমাইন্ডারের সময়</h3>
      <ul className="leaf divide-y divide-rule !shadow-none">
        {timed.map((d) => {
          const def = d.schedule.type === "time" || d.schedule.type === "monthly" ? d.schedule.time : "09:00";
          return (
            <li key={d.id} className="flex items-center justify-between gap-4 px-4 py-2.5">
              <label htmlFor={`t-${d.id}`} className="text-[0.95rem] text-ink">
                {d.title}
              </label>
              <input
                id={`t-${d.id}`}
                type="time"
                className="field !min-h-10 !w-auto"
                value={s.times[d.id] ?? def}
                onChange={(e) => updateSettings({ times: { ...s.times, [d.id]: e.target.value } })}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Inbox({ id }: { id: string }) {
  const [items, setItems] = useState<InboxItem[] | null>(null);
  useEffect(() => {
    fetch(`/api/inbox?id=${id}`)
      .then((r) => r.json())
      .then((d: { items: InboxItem[] }) => setItems(d.items))
      .catch(() => setItems([]));
  }, [id]);
  if (!items) return <p className="text-ink-3">…</p>;
  if (!items.length) return <p className="sunk px-4 py-5 text-[0.92rem] text-ink-3">এখনো কোনো রিমাইন্ডার পাঠানো হয়নি।</p>;
  const fmt = new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <ul className="leaf divide-y divide-rule !shadow-none">
      {items.map((it) => (
        <li key={`${it.at}-${it.ref}`}>
          <Link href={it.url} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-paper-sunk/60">
            <span>
              <span className="block font-medium text-ink">{it.title}</span>
              <span className="text-[0.82rem] text-ink-3">{DEED_BY_ID[it.deed]?.title}</span>
            </span>
            <span className="shrink-0 text-[0.8rem] text-ink-3">{fmt.format(new Date(it.at))}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
