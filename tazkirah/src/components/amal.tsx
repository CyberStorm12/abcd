"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { DEED_BY_ID } from "@/content/deeds";
import { update, updateSettings, useAppState, type AppState } from "@/lib/store";
import { TRANSLATIONS, type Translation } from "@/lib/settings";
import { hijriLabel, hijriOf } from "@/lib/hijri";
import { zoneFormat } from "@/lib/time";
import { bn, bnClock } from "@/lib/bn";
import { Channels, DeedPicker, PauseRow, PlacePicker, TonePicker, deedCostLine, type ToneExample } from "./settings-parts";
import { QadaSettings } from "./qada";
import { localToday } from "@/lib/pause";
import { alarmPrefs } from "@/lib/wake-plan";
import dynamic from "next/dynamic";
import { IS_APP } from "@/lib/target";
import { Credit } from "./credit";
import { IconChevron } from "./icons";
import { AreaExtras } from "./area-settings";
import { UndoBar } from "./undo-bar";
// setup, parent preset, backup: the status page's row and the backup (status-page.tsx, backup-ui.tsx)
import { BackupCard } from "./backup-ui";
import { DuaRow, QIBLA_HREF } from "./dua-links";

const UpcomingReminders = dynamic(() => import("./app-notify-ui").then((m) => m.UpcomingReminders), { ssr: false });
// voice control's choices and what the phone can do for them (the app's only)
const VoiceSettings = dynamic(() => import("./voice/voice-settings").then((m) => m.VoiceSettings), { ssr: false });

type InboxItem = { at: number; deed: string; ref: string; title: string; url: string };

/** What "delete all my data" deletes: in the app everything is on the phone; the website also keeps reminder settings on its server. */
export const WIPE_TEXT = {
  app: "এই ফোনে রাখা সব তথ্য মুছে যাবে: বাছাই করা আমল, সময়, এলাকা, নামাজের হিসাব, কাযা হিসাব, বুকমার্ক, খতমের পরিকল্পনা আর সাজানো রিমাইন্ডার। এটি আর ফেরানো যাবে না।",
  web: "এই ডিভাইসের সব তথ্য (কাযা হিসাবসহ) আর সার্ভারে রাখা রিমাইন্ডার সেটিংস মুছে যাবে। এটি আর ফেরানো যাবে না।",
};

/** The moon-sighting adjustment's choices; Bangladesh usually begins the months a day after Umm al-Qura. */
export function hijriAdjustLabel(n: number): string {
  if (n === 0) return "কোনো সমন্বয় নেই (উম্মুল কুরা)";
  return `${n > 0 ? "+" : "−"}${bn(Math.abs(n))} দিন${n === -1 ? " (বাংলাদেশে সাধারণত)" : ""}`;
}

const THEMES: { id: AppState["theme"]; label: string }[] = [
  { id: "system", label: "ফোনের মতো" },
  { id: "light", label: "আলো" },
  { id: "dark", label: "অন্ধকার" },
];

function Section({ id, title, sub, children }: { id: string; title: string; sub?: string; children: React.ReactNode }) {
  return (
    // a jump here stops under the header by itself (globals.css: html's scroll-padding-top)
    <section id={id} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="display text-[1.4rem] text-ink">
        {title}
      </h2>
      {sub && <p className="mt-1 mb-4 text-[0.95rem] text-ink-3">{sub}</p>}
      <div className={sub ? "" : "mt-4"}>{children}</div>
    </section>
  );
}

export function Amal({ examples }: { examples: Record<"warning" | "virtue", ToneExample | null> }) {
  const app = useAppState();
  const params = useSearchParams();
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [wiping, setWiping] = useState(false);

  // pick up email verification state from the server (link opened in the mail app)
  useEffect(() => {
    if (!app || IS_APP) return;
    const flag = params.get("email");
    if (flag === "verified") setNotice("ইমেইল যাচাই হয়েছে। এখন থেকে রিমাইন্ডার ইমেইলেও আসবে।");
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

  // what the chosen deeds bring a day, by the full-screen choice (a week of reminders worked out: kept until they change)
  const settings = app?.settings;
  const screen = app ? { overlay: app.overlay, screen: app.screen } : null;
  const costLine = useMemo(
    () => (settings ? deedCostLine(settings, screen, new Date()) : ""),
    [settings, screen?.overlay, screen?.screen], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!app) return <div className="min-h-dvh" aria-busy />;
  if (!app.onboarded) {
    return (
      <div className="mx-auto max-w-xl gutter py-16 text-center">
        <h1 className="display text-[1.8rem]">এখনো কোনো আমল বাছাই করা হয়নি</h1>
        <p className="mt-3 text-ink-2">কয়েকটি ধাপে আমল, এলাকা আর নোটিফিকেশন ঠিক করে নিন।</p>
        <Link href="/start" className="btn btn-primary mt-8 px-8">
          শুরু করুন
        </Link>
      </div>
    );
  }
  const s = app.settings;
  const tz = s.place?.tz;

  // asked for in the page itself: the WebView's own confirm() has English buttons
  const wipe = async () => {
    setWiping(true);
    if (IS_APP) {
      // the phone's own reminders (ReminderStore), then what version 1.0.9 left with LocalNotifications
      await import("@/lib/overlay").then(({ ReminderOverlay }) => ReminderOverlay.clear()).catch(() => {});
      await import("@capacitor/local-notifications")
        .then(async ({ LocalNotifications }) => {
          const { notifications } = await LocalNotifications.getPending();
          if (notifications.length) await LocalNotifications.cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
        })
        .catch(() => {});
    } else {
      await fetch("/api/profile", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: app.id }) }).catch(() => {});
    }
    try {
      localStorage.removeItem("tazkirah:v1");
    } catch {
      /* storage unavailable: nothing was kept */
    }
    // a full load of home: a reload would stay on /amal, which the setup's gate then keeps for after the setup
    location.replace("/");
  };

  return (
    <div className="rise mx-auto max-w-2xl space-y-12 gutter pt-8 sm:px-6">
      <header>
        <h1 className="display text-[2rem] text-ink">রিমাইন্ডার ও সেটিংস</h1>
        <nav className="mt-4 flex flex-wrap gap-2" aria-label="এই পাতায়">
          {[
            ["#deeds", "আমল"],
            ["#tone", "ধরন"],
            ["#location", "এলাকা"],
            ["#channels", "নোটিফিকেশন"],
            // the app's alarm and jamaat-silence cards, at the end of the notification section
            ...(IS_APP
              ? [
                  ["#alarm", "অ্যালার্ম"],
                  ["#quiet", "জামাতে নীরব"],
                ]
              : []),
            ["#reading", "পড়ার সেটিংস"],
            ...(IS_APP ? [["#voice", "ভয়েস"]] : []),
            ["#qada", "কাযা হিসাব"],
            ["#history", IS_APP ? "আগামী রিমাইন্ডার" : "পাঠানো রিমাইন্ডার"],
            ["#backup", "ব্যাকআপ"],
          ].map(([h, l]) => (
            <a key={h} href={h} className="chip">
              {l}
            </a>
          ))}
        </nav>
      </header>

      {notice && <p className="rounded-xl bg-green-wash px-4 py-3 text-[0.95rem] text-green">{notice}</p>}

      {/* "সব ঠিক আছে কি না" (status-page.tsx): whether the reminders will come, at any time */}
      <Link href="/status" className="leaf flex min-h-14 items-center justify-between gap-4 gutter py-4 !shadow-none hover:bg-paper-sunk/60">
        <span>
          <span className="block font-semibold text-ink">সব ঠিক আছে কি না</span>
          <span className="block text-[0.95rem] text-ink-3">রিমাইন্ডার ঠিকমতো আসবে কি না, এক নজরে</span>
        </span>
        <IconChevron size={18} className="shrink-0 text-ink-3" />
      </Link>

      <Section id="deeds" title="আমল" sub={costLine}>
        <PauseRow settings={s} sehriAlarm={IS_APP && alarmPrefs(app.alarm).sehri.on} />
        <DeedPicker settings={s} />
      </Section>

      <Section id="tone" title="রিমাইন্ডারের ধরন">
        <TonePicker tone={s.tone} examples={examples} />
      </Section>

      <Section id="location" title="এলাকা ও নামাজের সময়">
        <PlacePicker settings={s} full />
        <label className="mt-5 block">
          <span className="eyebrow mb-1 block">হিজরি তারিখ সমন্বয় (চাঁদ দেখা অনুযায়ী)</span>
          <select className="field" value={s.hijriAdjust} onChange={(e) => updateSettings({ hijriAdjust: Number(e.target.value) })}>
            {[-2, -1, 0, 1, 2].map((n) => (
              <option key={n} value={n}>
                {hijriAdjustLabel(n)}
              </option>
            ))}
          </select>
        </label>
        {tz && (
          <p className="mt-1.5 text-[0.95rem] text-ink-3">
            এই হিসাবে আজ {hijriLabel(hijriOf(new Date(), tz, s.hijriAdjust))}। রমজান, নফল রোজা ও যাকাতের রিমাইন্ডারও এই তারিখ ধরে আসে।
          </p>
        )}
        <AreaExtras settings={s} />
        {/* the qibla from the place above (qibla.tsx) */}
        <div className="mt-5">
          <DuaRow href={QIBLA_HREF} label="কিবলার দিক" />
        </div>
      </Section>

      <Section id="channels" title={IS_APP ? "নোটিফিকেশন" : "নোটিফিকেশন ও ইমেইল"}>
        <Channels app={app} />
      </Section>

      <Section id="reading" title="পড়ার সেটিংস">
        <div className="space-y-5">
          <label className="block">
            <span className="eyebrow mb-1 block">কুরআনের বাংলা অনুবাদ</span>
            {/* the translator only: with the publisher too, the choice was cut off on a phone */}
            <select className="field" value={s.translation} onChange={(e) => updateSettings({ translation: e.target.value as Translation })}>
              {(Object.keys(TRANSLATIONS) as Translation[]).map((t) => (
                <option key={t} value={t}>
                  {TRANSLATIONS[t].label}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[0.95rem] text-ink-3">{TRANSLATIONS[s.translation]?.by}</span>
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
              className="h-12 w-full accent-[var(--green)]"
            />
            <p className="ar-quran mt-1 !text-center" style={{ ["--ar-scale" as string]: s.arScale }} lang="ar">
              بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
            </p>
          </label>
          <BnScale scale={s.bnScale} sample={examples.virtue ?? examples.warning} />
          <button
            type="button"
            role="switch"
            aria-checked={s.showEnglish}
            onClick={() => updateSettings({ showEnglish: !s.showEnglish })}
            className="flex min-h-12 w-full items-center justify-between gap-4 text-left"
          >
            <span>
              <span className="block font-medium text-ink">ইংরেজি অনুবাদও দেখান</span>
              <span className="text-[0.95rem] text-ink-3">কুরআন: Saheeh International · হাদিস: sunnah.com</span>
            </span>
            <span className="switch shrink-0" aria-checked={s.showEnglish} />
          </button>
          <div>
            <p id="theme-l" className="eyebrow mb-1.5">
              থিম
            </p>
            {/* the header's button switches between light and dark; following the phone again is chosen here */}
            <div role="group" aria-labelledby="theme-l" className="flex flex-wrap gap-2">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={app.theme === t.id}
                  onClick={() => update((st) => ({ ...st, theme: t.id }))}
                  className="chip"
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Section>

      {/* the Android app's only: the website has no mic */}
      {IS_APP && (
        <Section id="voice" title="ভয়েস" sub="মাইক বোতাম চেপে বলুন কী চান। অ্যাপ কাজটা করে দেয়, পর্দায় দেখায়, আর চাইলে মুখেও বলে।">
          <VoiceSettings app={app} />
        </Section>
      )}

      <Section id="qada" title="কাযা হিসাব">
        <QadaSettings app={app} today={localToday(s, new Date())} />
      </Section>

      <Section id="history" title={IS_APP ? "আগামী রিমাইন্ডার" : "পাঠানো রিমাইন্ডার"}>
        {IS_APP ? <UpcomingReminders /> : <Inbox id={app.id} tz={tz} />}
      </Section>

      <Section id="backup" title="ব্যাকআপ">
        <BackupCard />
      </Section>

      <section className="space-y-4 border-t border-rule pt-8 pb-6 text-[0.95rem] text-ink-3">
        <Link href="/about" className="leaf flex min-h-14 items-center justify-between gap-4 gutter py-4 !shadow-none hover:bg-paper-sunk/60">
          <span>
            <span className="block font-semibold text-ink">নীতিমালা ও উৎস</span>
            <span className="block text-[0.95rem] text-ink-3">উদ্ধৃতির উৎস, হাদিসের মান ও গোপনীয়তা</span>
          </span>
          <IconChevron size={18} className="shrink-0 text-ink-3" />
        </Link>
        <p>
          {IS_APP
            ? "সব তথ্য শুধু এই ফোনেই থাকে, কোনো সার্ভারে যায় না। নাম, ফোন নম্বর বা অ্যাকাউন্ট লাগে না।"
            : "এই ডিভাইসের পরিচয়: একটি এলোমেলো কোড। নাম, ফোন নম্বর বা অ্যাকাউন্ট লাগে না।"}
        </p>
        <div className="flex flex-wrap items-center gap-x-6">
          <Link href="/start" className="btn btn-text !px-0">
            শুরুর সেটআপ আবার করুন
          </Link>
          {!confirming && (
            <button type="button" onClick={() => setConfirming(true)} className="btn btn-text !px-0 !text-madder">
              আমার সব তথ্য মুছে ফেলুন
            </button>
          )}
        </div>
        {confirming && (
          <div className="rounded-xl bg-madder-wash p-4 text-[0.95rem] leading-7 text-madder" role="group" aria-labelledby="wipe-q">
            <p id="wipe-q">{IS_APP ? WIPE_TEXT.app : WIPE_TEXT.web}</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button type="button" className="btn !bg-madder !text-on-green hover:opacity-90" onClick={() => void wipe()} disabled={wiping}>
                {wiping ? "মোছা হচ্ছে…" : "হ্যাঁ, মুছে ফেলুন"}
              </button>
              {/* focus comes here, the safe choice, when the question opens */}
              <button type="button" className="btn btn-quiet" onClick={() => setConfirming(false)} disabled={wiping} autoFocus>
                বাতিল
              </button>
            </div>
          </div>
        )}
        <Credit className="mt-12" />
      </section>
      {/* "আগের মতো করুন" after a change of any setting on this page; fixed to the screen (the page's entrance
          animation fills backwards only, globals.css .rise, so it doesn't hold the bar to the foot of the page) */}
      <UndoBar />
    </div>
  );
}

/**
 * "বাংলা লেখার আকার": the passages' Bengali and English text (Settings.bnScale, 90–160%), beside the Arabic
 * one; the app's own words keep their size. The sample is the tone's example this page already shows (a
 * verified excerpt with its citation), in the passages' own style.
 */
function BnScale({ scale, sample }: { scale: number; sample: ToneExample | null }) {
  const value = Number.isFinite(scale) ? scale : 1;
  return (
    <label className="block">
      <span className="eyebrow mb-1 flex justify-between">
        <span>বাংলা লেখার আকার</span>
        <span>{bn(Math.round(value * 100))}%</span>
      </span>
      <input
        type="range"
        min={0.9}
        max={1.6}
        step={0.1}
        value={value}
        onChange={(e) => updateSettings({ bnScale: Number(e.target.value) })}
        className="h-12 w-full accent-[var(--green)]"
      />
      <span className="mt-1 block" style={{ ["--bn-scale" as string]: value }}>
        {sample ? (
          <>
            <span className="bn-text block">“{sample.text}”</span>
            <span className="cite mt-1 block text-[0.95rem] text-ink-3">— {sample.citation}</span>
          </>
        ) : (
          <span className="bn-text block">কুরআনের অর্থ ও হাদিসের বাংলা এই আকারে দেখাবে।</span>
        )}
      </span>
    </label>
  );
}

/** "২ ডিসে, রাত ৮:৩০": when a reminder was sent, where the user lives (no AM/PM). */
export function sentAt(at: Date, tz?: string): string {
  return `${bn(zoneFormat("bn-BD", tz, { day: "numeric", month: "short" }).format(at))}, ${bnClock(at, tz)}`;
}

function Inbox({ id, tz }: { id: string; tz?: string }) {
  const [items, setItems] = useState<InboxItem[] | null>(null);
  useEffect(() => {
    fetch(`/api/inbox?id=${id}`)
      .then((r) => r.json())
      .then((d: { items: InboxItem[] }) => setItems(d.items))
      .catch(() => setItems([]));
  }, [id]);
  if (!items) return <p className="text-ink-3">…</p>;
  if (!items.length) return <p className="sunk px-4 py-5 text-[0.95rem] text-ink-3">এখনো কোনো রিমাইন্ডার পাঠানো হয়নি।</p>;
  return (
    <ul className="leaf divide-y divide-rule !shadow-none">
      {items.map((it) => (
        <li key={`${it.at}-${it.ref}`}>
          <Link href={it.url} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gutter py-3 hover:bg-paper-sunk/60">
            <span>
              <span className="block font-medium text-ink">{it.title}</span>
              <span className="text-[0.95rem] text-ink-3">{DEED_BY_ID[it.deed]?.title}</span>
            </span>
            <span className="max-w-full text-[0.95rem] text-ink-3">{sentAt(new Date(it.at), tz)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
