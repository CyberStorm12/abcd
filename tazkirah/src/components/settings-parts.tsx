"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { IS_APP } from "@/lib/target";
import { CATEGORY_LABELS, DEEDS, type DeedCategory, type PrayerName } from "@/content/deeds";
import { PLACES, type PlaceOption } from "@/content/places";
import { METHODS, dayTimes } from "@/lib/prayer";
import { PRAYERS, PRAYER_BN, type Settings, type Tone } from "@/lib/settings";
import { syncProfile, update, updateSettings, type AppState } from "@/lib/store";
import { enablePush, disablePush, PUSH_MESSAGES, isIos, isStandalone } from "@/lib/push";
import { ymdIn } from "@/lib/time";
import { bn, bnTime } from "@/lib/bn";
import { IconBell, IconCheck, IconMail, IconPin } from "./icons";

/* ───────────────────────────── deeds ───────────────────────────── */
export function DeedPicker({ settings }: { settings: Settings }) {
  const selected = new Set(settings.deeds);
  const toggle = (id: string) => {
    const deeds = selected.has(id) ? settings.deeds.filter((d) => d !== id) : [...settings.deeds, id];
    updateSettings({ deeds });
  };
  const categories = Object.keys(CATEGORY_LABELS) as DeedCategory[];
  return (
    <div className="space-y-8">
      {categories.map((cat) => (
        <section key={cat} aria-labelledby={`cat-${cat}`}>
          <div className="mb-2.5 flex items-baseline gap-2">
            <h3 id={`cat-${cat}`} className="display text-[1.15rem] text-ink">
              {CATEGORY_LABELS[cat].title}
            </h3>
            <span className="text-[0.82rem] text-ink-3">{CATEGORY_LABELS[cat].sub}</span>
          </div>
          <ul className="leaf divide-y divide-rule overflow-hidden !shadow-none">
            {DEEDS.filter((d) => d.category === cat).map((d) => {
              const on = selected.has(d.id);
              const picks = d.schedule.type === "prayer" && d.schedule.userPicksPrayers;
              const clock = d.schedule.type === "time" || d.schedule.type === "monthly" ? d.schedule.time : null;
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(d.id)}
                    className={`flex w-full items-center gap-4 px-4 py-3.5 text-left transition ${on ? "bg-green-wash/55" : "hover:bg-paper-sunk/60"}`}
                  >
                    <span className="flex-1">
                      <span className="flex flex-wrap items-baseline gap-x-2 font-semibold text-ink">
                        {d.title}
                        {d.note && <span className="text-[0.76rem] font-medium text-ink-3">({d.note})</span>}
                      </span>
                      <span className="mt-0.5 block text-[0.85rem] text-ink-3">{d.blurb}</span>
                    </span>
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-full border-[1.5px] transition ${
                        on ? "border-green bg-green text-on-green" : "border-rule-strong text-transparent"
                      }`}
                      aria-hidden
                    >
                      <IconCheck size={15} strokeWidth={2.4} />
                    </span>
                  </button>
                  {on && picks && <PrayerChips deedId={d.id} settings={settings} />}
                  {on && clock && <TimePick deedId={d.id} fallback={clock} settings={settings} />}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function PrayerChips({ deedId, settings }: { deedId: string; settings: Settings }) {
  const current = settings.prayers[deedId]?.length ? settings.prayers[deedId] : PRAYERS;
  const toggle = (p: PrayerName) => {
    const next = current.includes(p) ? current.filter((x) => x !== p) : [...current, p];
    if (!next.length) return;
    updateSettings({ prayers: { ...settings.prayers, [deedId]: PRAYERS.filter((x) => next.includes(x)) } });
  };
  return (
    <div className="bg-green-wash/55 px-4 pb-4">
      <p className="mb-2 text-[0.82rem] text-ink-2">কোন ওয়াক্তগুলোতে মনে করাবো?</p>
      <div className="flex flex-wrap gap-2">
        {PRAYERS.map((p) => (
          <button key={p} type="button" className="chip !min-h-9 aria-[pressed=false]:bg-leaf" aria-pressed={current.includes(p)} onClick={() => toggle(p)}>
            {PRAYER_BN[p]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The clock time of a deed reminded at a set time (its default until changed). */
function TimePick({ deedId, fallback, settings }: { deedId: string; fallback: string; settings: Settings }) {
  return (
    <div className="flex items-center justify-between gap-3 bg-green-wash/55 px-4 pb-3.5">
      <label htmlFor={`t-${deedId}`} className="text-[0.82rem] text-ink-2">
        কখন মনে করাবো?
      </label>
      <input
        id={`t-${deedId}`}
        type="time"
        className="field !min-h-9 !w-auto !py-1"
        value={settings.times[deedId] ?? fallback}
        onChange={(e) => e.target.value && updateSettings({ times: { ...settings.times, [deedId]: e.target.value } })}
      />
    </div>
  );
}

/* ───────────────────────────── tone ───────────────────────────── */
export type ToneExample = { text: string; citation: string };

export function TonePicker({ tone, examples }: { tone: Tone; examples: Record<"warning" | "virtue", ToneExample | null> }) {
  const options: { id: Tone; title: string; desc: string; ex?: ToneExample | null }[] = [
    { id: "warning", title: "সতর্কবাণী", desc: "আমলটি না করলে কী পরিণাম — কুরআন ও হাদিসে যা এসেছে", ex: examples.warning },
    { id: "virtue", title: "ফজিলত", desc: "আমলটি করলে কী পুরস্কার — কুরআন ও হাদিসে যা এসেছে", ex: examples.virtue },
    { id: "both", title: "সব ধরনের, পালাক্রমে", desc: "সতর্কবাণী, ফজিলত ও কুরআন-হাদিসের সরাসরি নির্দেশনা" },
  ];
  return (
    <div>
      <div className="space-y-3" role="radiogroup" aria-label="রিমাইন্ডারের ধরন">
        {options.map((o) => {
          const on = tone === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => updateSettings({ tone: o.id })}
              className={`leaf block w-full p-4 text-left !shadow-none transition ${on ? "!border-green ring-1 ring-green" : "hover:!border-rule-strong"}`}
            >
              <span className="flex items-center gap-3">
                <span className={`grid size-5 place-items-center rounded-full border-[1.5px] ${on ? "border-green" : "border-rule-strong"}`}>
                  {on && <span className="size-2.5 rounded-full bg-green" />}
                </span>
                <span className="font-semibold text-ink">{o.title}</span>
              </span>
              <span className="mt-1 block pl-8 text-[0.88rem] text-ink-3">{o.desc}</span>
              {o.ex && (
                <span className="mt-3 ml-8 block border-l-2 border-rule-strong pl-3">
                  <span className="bn-text block text-[0.95rem] leading-7 text-ink-2">“{o.ex.text}”</span>
                  <span className="mt-1 block text-[0.78rem] text-ink-3">— {o.ex.citation}</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-[0.82rem] leading-6 text-ink-3">
        সতর্কবাণী বেছে নিলে শুধু সেই আয়াত-হাদিসই আসবে যেখানে শাস্তি বা ভয়াবহ পরিণাম সরাসরি বলা আছে। কোনো আমলে এমন সহীহ
        বর্ণনা কম থাকলে সেগুলো কম দিন পরপর ঘুরে আসবে; যে নফল আমলে (যেমন তাহাজ্জুদ) প্রায় নেই, সেখানে তার ফজিলত আসবে।
      </p>
    </div>
  );
}

/* ───────────────────────────── place ───────────────────────────── */
function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function PlacePicker({ settings }: { settings: Settings }) {
  const [query, setQuery] = useState("");
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMethod, setShowMethod] = useState(false);

  const choose = (p: PlaceOption) => {
    updateSettings({ place: { lat: p.lat, lng: p.lng, label: p.label, tz: p.tz }, method: p.method ?? (p.group === "bd" ? "karachi" : settings.method) });
    setQuery("");
  };

  const locate = () => {
    if (!("geolocation" in navigator)) return setError("এই ডিভাইসে লোকেশন পাওয়া যাচ্ছে না।");
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here = { lat: Number(pos.coords.latitude.toFixed(4)), lng: Number(pos.coords.longitude.toFixed(4)) };
        const nearest = [...PLACES].sort((a, b) => distanceKm(here, a) - distanceKm(here, b))[0];
        const near = nearest && distanceKm(here, nearest) < 60;
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        updateSettings({
          place: { ...here, tz, label: near ? `${nearest.label} (বর্তমান অবস্থান)` : "বর্তমান অবস্থান" },
          method: near ? (nearest.method ?? (nearest.group === "bd" ? "karachi" : settings.method)) : settings.method,
        });
        setLocating(false);
      },
      () => {
        setError("লোকেশনের অনুমতি পাওয়া যায়নি। নিচের তালিকা থেকে জেলা বেছে নিন।");
        setLocating(false);
      },
      { timeout: 15000, maximumAge: 600_000 },
    );
  };

  const list = useMemo(() => {
    const q = query.trim();
    return q ? PLACES.filter((p) => p.label.includes(q)) : PLACES.slice(0, 10);
  }, [query]);

  const preview = useMemo(() => {
    if (!settings.place) return null;
    const t = dayTimes({ method: settings.method, madhab: settings.madhab, place: settings.place }, ymdIn(new Date(), settings.place.tz));
    return PRAYERS.map((p) => ({ p, time: bnTime(t[p], settings.place!.tz) }));
  }, [settings.place, settings.method, settings.madhab]);

  return (
    <div className="space-y-4">
      {settings.place && (
        <div className="leaf p-4 !shadow-none">
          <p className="flex items-center gap-2 font-semibold text-ink">
            <IconPin size={18} className="text-green" /> {settings.place.label}
          </p>
          {preview && (
            <dl className="mt-3 grid grid-cols-5 gap-1 text-center">
              {preview.map(({ p, time }) => (
                <div key={p}>
                  <dt className="text-[0.75rem] text-ink-3">{PRAYER_BN[p]}</dt>
                  <dd className="text-[0.88rem] font-semibold text-ink tabular-nums">{time}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      <button type="button" onClick={locate} className="btn btn-quiet w-full" disabled={locating}>
        <IconPin size={18} /> {locating ? "লোকেশন খোঁজা হচ্ছে…" : "বর্তমান লোকেশন ব্যবহার করুন"}
      </button>
      {error && <p className="text-[0.85rem] text-madder">{error}</p>}

      <div>
        <label htmlFor="place-q" className="eyebrow mb-1.5 block">
          অথবা জেলা / শহর খুঁজুন
        </label>
        <input
          id="place-q"
          className="field"
          placeholder="যেমন: সিলেট, রাজশাহী, দুবাই…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
        <ul className="mt-2 flex flex-wrap gap-2">
          {list.map((p) => (
            <li key={p.label}>
              <button
                type="button"
                className="chip"
                aria-pressed={settings.place?.label === p.label}
                onClick={() => choose(p)}
              >
                {p.label}
              </button>
            </li>
          ))}
          {query && list.length === 0 && <li className="text-[0.88rem] text-ink-3">পাওয়া যায়নি — বর্তমান লোকেশন ব্যবহার করুন।</li>}
        </ul>
      </div>

      <div>
        <button type="button" className="btn-text btn !px-0 text-[0.88rem]" onClick={() => setShowMethod((v) => !v)} aria-expanded={showMethod}>
          হিসাব পদ্ধতি: {METHODS[settings.method]?.label.split(" (")[0]} · আসর: {settings.madhab === "hanafi" ? "হানাফি" : "শাফেয়ি/অন্যান্য"}
        </button>
        {showMethod && (
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="eyebrow mb-1 block">পদ্ধতি</span>
              <select className="field" value={settings.method} onChange={(e) => updateSettings({ method: e.target.value })}>
                {Object.entries(METHODS).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="eyebrow mb-1 block">আসরের হিসাব</span>
              <select className="field" value={settings.madhab} onChange={(e) => updateSettings({ madhab: e.target.value as Settings["madhab"] })}>
                <option value="hanafi">হানাফি (দ্বিগুণ ছায়া)</option>
                <option value="shafi">শাফেয়ি, মালিকি, হাম্বলি (একগুণ ছায়া)</option>
              </select>
            </label>
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── delivery ───────────────────────────── */
const AppNotifications = dynamic(() => import("./app-notify-ui"), { ssr: false });

/** Where reminders arrive. In the app, `fullScreen={false}` leaves out the full-screen card (the setup gives it a step of its own). */
export function Channels({ app, fullScreen = true }: { app: AppState; fullScreen?: boolean }) {
  if (IS_APP) return <AppNotifications fullScreen={fullScreen} />;
  return <WebChannels app={app} />;
}

function WebChannels({ app }: { app: AppState }) {
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<"push" | "email" | "test" | null>(null);
  const [email, setEmail] = useState(app.email ?? "");
  const [emailMsg, setEmailMsg] = useState<string | null>(null);
  const [testMsg, setTestMsg] = useState<string | null>(null);

  const turnOnPush = async () => {
    setBusy("push");
    setPushMsg(null);
    await syncProfile(true);
    const r = await enablePush(app.id);
    if (r === "granted") update((s) => ({ ...s, push: true }));
    else setPushMsg(PUSH_MESSAGES[r]);
    setBusy(null);
  };
  const turnOffPush = async () => {
    setBusy("push");
    await disablePush();
    update((s) => ({ ...s, push: false }));
    setBusy(null);
  };

  const sendVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("email");
    setEmailMsg(null);
    await syncProfile(true);
    const res = await fetch("/api/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: app.id, email }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { status?: string; error?: string } | null;
    if (res?.ok && data?.status) {
      update((s) => ({ ...s, email, emailStatus: data.status === "verified" ? "verified" : "pending" }));
      setEmailMsg(data.status === "verified" ? "এই ইমেইল আগেই যাচাই করা হয়েছে।" : "যাচাই লিংক পাঠানো হয়েছে — ইনবক্স (বা স্প্যাম) দেখুন।");
    } else setEmailMsg(data?.error ?? "পাঠানো যায়নি, আবার চেষ্টা করুন।");
    setBusy(null);
  };

  const stopEmail = async () => {
    setBusy("email");
    await fetch("/api/email", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: app.id }) }).catch(() => null);
    update((s) => ({ ...s, emailStatus: "none" }));
    setBusy(null);
  };

  const sendTest = async () => {
    setBusy("test");
    setTestMsg(null);
    await syncProfile(true);
    const res = await fetch("/api/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: app.id }) }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { push?: number; email?: boolean; error?: string } | null;
    setTestMsg(
      res?.ok
        ? `পাঠানো হয়েছে — নোটিফিকেশন: ${bn(data?.push ?? 0)}টি ডিভাইসে${data?.email ? ", ইমেইল: ১টি" : ""}।`
        : data?.error ?? "পাঠানো যায়নি।",
    );
    setBusy(null);
  };

  const iosNeedsInstall = typeof window !== "undefined" && isIos() && !isStandalone();

  return (
    <div className="space-y-4">
      <div className="leaf p-4 !shadow-none">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-green-wash text-green">
            <IconBell size={19} />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-ink">এই ডিভাইসে নোটিফিকেশন</p>
            <p className="text-[0.86rem] text-ink-3">
              {app.push ? "চালু আছে। নির্ধারিত সময়ে এই ফোন/কম্পিউটারে আসবে।" : "নামাজের ওয়াক্তে ও বেছে নেওয়া সময়ে লক স্ক্রিনে আসবে।"}
            </p>
            {iosNeedsInstall && !app.push && <p className="mt-2 text-[0.84rem] text-madder">{PUSH_MESSAGES["ios-install"]}</p>}
            {pushMsg && <p className="mt-2 text-[0.84rem] text-madder">{pushMsg}</p>}
          </div>
        </div>
        <div className="mt-3 flex justify-end">
          {app.push ? (
            <button type="button" className="btn btn-quiet !min-h-10" onClick={turnOffPush} disabled={busy === "push"}>
              বন্ধ করুন
            </button>
          ) : (
            <button type="button" className="btn btn-primary !min-h-10" onClick={turnOnPush} disabled={busy === "push"}>
              {busy === "push" ? "চালু হচ্ছে…" : "চালু করুন"}
            </button>
          )}
        </div>
      </div>

      <div className="leaf p-4 !shadow-none">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-green-wash text-green">
            <IconMail size={19} />
          </span>
          <div className="flex-1">
            <p className="font-semibold text-ink">ইমেইল</p>
            <p className="text-[0.86rem] text-ink-3">
              {app.emailStatus === "verified"
                ? `${app.email} — যাচাই করা, চালু আছে।`
                : app.emailStatus === "pending"
                  ? `${app.email} — যাচাই লিংকে ক্লিক করার অপেক্ষায়।`
                  : "প্রতিটি রিমাইন্ডার পূর্ণ আয়াত/হাদিসসহ ইমেইলেও আসবে।"}
            </p>
          </div>
        </div>
        {app.emailStatus === "verified" ? (
          <div className="mt-3 flex justify-end">
            <button type="button" className="btn btn-quiet !min-h-10" onClick={stopEmail} disabled={busy === "email"}>
              ইমেইল বন্ধ করুন
            </button>
          </div>
        ) : (
          <form onSubmit={sendVerification} className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="email"
              required
              className="field flex-1"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              inputMode="email"
            />
            <button type="submit" className="btn btn-primary" disabled={busy === "email"}>
              {busy === "email" ? "পাঠানো হচ্ছে…" : app.emailStatus === "pending" ? "আবার পাঠান" : "যাচাই লিংক পাঠান"}
            </button>
          </form>
        )}
        {emailMsg && <p className="mt-2 text-[0.84rem] text-ink-2">{emailMsg}</p>}
      </div>

      {(app.push || app.emailStatus === "verified") && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-quiet !min-h-10" onClick={sendTest} disabled={busy === "test"}>
            {busy === "test" ? "পাঠানো হচ্ছে…" : "একটি পরীক্ষামূলক রিমাইন্ডার পাঠান"}
          </button>
          {testMsg && <span className="text-[0.85rem] text-ink-2">{testMsg}</span>}
        </div>
      )}
    </div>
  );
}
