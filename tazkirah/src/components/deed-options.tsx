"use client";

/**
 * The choices under a chosen deed that are its own: zakat's Hijri date, which voluntary fasts, and the
 * Ramadan deed's nights (the odd nights of the last ten, the mosque's tarawih time). The deed picker
 * (settings-parts.tsx) shows them, and its line for each deed says what they make of it (deedLine).
 */
import { useMemo, useState } from "react";
import { FAST_KINDS, type Deed, type FastKind, type PrayerName } from "@/content/deeds";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings";
import { chosenPrayers, fastKinds, JAMAAT_LEAD_MIN, JUMUAH_LEAD_MIN, ODD_NIGHTS } from "@/lib/schedule";
import { HIJRI_MONTHS_BN, gregorianLabel, nextHijriDay } from "@/lib/hijri";
import { updateSettings } from "@/lib/store";
import { ymdIn, zonedTime } from "@/lib/time";
import { bn, bnClock } from "@/lib/bn";

/** A chip keeps its 36px look; its tap area reaches 44px, upward and downward only (as settings-parts.tsx). */
const TALL = "relative after:absolute after:inset-x-0 after:-inset-y-1";

/**
 * The voluntary fasts as their chips name them, with their days where the narrations fix them. The six
 * of Shawwal have none: which days to keep them on is the user's own, so the chip names none, and their
 * reminders come once a week through the month (schedule.ts).
 */
export const FAST_LABELS: Record<FastKind, string> = {
  monthu: "সোম ও বৃহস্পতিবার",
  white: "আইয়ামে বীয (চাঁদের ১৩, ১৪, ১৫)",
  arafah: "আরাফার দিন (৯ জিলহজ)",
  ashura: "আশুরা (৯ ও ১০ মুহাররম)",
  shawwal: "শাওয়ালের ছয় রোজা",
};

/** The same, short, for the deed's line. */
const FAST_NAMES: Record<FastKind, string> = {
  monthu: "সোম ও বৃহস্পতিবার",
  white: "আইয়ামে বীয",
  arafah: "আরাফা",
  ashura: "আশুরা",
  shawwal: "শাওয়ালের ছয় রোজা",
};

/** The tarawih reminder's time when it is first turned on; the user sets the mosque's own. */
export const TARAWIH_DEFAULT = "20:00";

/** "ক, খ ও গ". */
function list(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ও ${items[items.length - 1]}`;
}

/** "২১, ২৩, ২৫, ২৭ ও ২৯তম". */
const ODD = `${list(ODD_NIGHTS.map((n) => bn(n)))}তম`;

/** "20:00" → "রাত ৮:০০" (as settings-parts.tsx clockBn). */
const clockOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return bnClock(new Date(Date.UTC(2000, 0, 1, h, m)), "UTC");
};

/**
 * The line under a deed when its own choices change when it comes: zakat's date, the fasts chosen,
 * the Ramadan nights, and the mosque's jamaat times the jamaah and Jumu'ah reminders follow. `clock`:
 * the deed's time in effect, as the line says it. null: the picker's own line (settings-parts deedWhen).
 * Without settings, the defaults (the zakat and fasting lines), else null.
 */
export function deedLine(d: Deed, clock: string, s?: Partial<Settings>): string | null {
  const sc = d.schedule;
  if (sc.type === "hijri") {
    const date = d.id === "zakat" && s?.zakatDate ? s.zakatDate : sc;
    return `প্রতি বছর ${bn(date.day)} ${HIJRI_MONTHS_BN[date.month - 1]}, ${clock}`;
  }
  if (d.id === "fasting-sunnah") return `${list(fastKinds({ fasts: s?.fasts ?? DEFAULT_SETTINGS.fasts }).map((k) => FAST_NAMES[k]))}: রোজার আগে, ${clock}`;
  if (!s) return null;
  const jamaat = s.jamaat ?? {};
  const has = (k: PrayerName | "jumuah") => Object.prototype.hasOwnProperty.call(jamaat, k) && Boolean(jamaat[k]);
  if (d.id === "jamaah") {
    const prayers = chosenPrayers({ ...DEFAULT_SETTINGS, ...s }, d.id);
    const set = prayers.filter(has);
    if (!set.length) return null;
    const after = sc.type === "prayer" ? sc.offsetMin : 0;
    return set.length === prayers.length
      ? `জামাতের ${bn(JAMAAT_LEAD_MIN)} মিনিট আগে`
      : `জামাতের ${bn(JAMAAT_LEAD_MIN)} মিনিট আগে (সময় না দিলে ওয়াক্ত শুরুর ${bn(after)} মিনিট পর)`;
  }
  if (d.id === "jumuah") return has("jumuah") ? `শুক্রবার জামাতের ${bn(JUMUAH_LEAD_MIN)} মিনিট আগে` : null;
  if (d.id === "ramadan") {
    const parts = [`সাহরি শেষের ${bn(s.sehriLead ?? DEFAULT_SETTINGS.sehriLead)} মিনিট আগে`];
    if (s.oddNights !== false) parts.push("শেষ দশকের বেজোড় রাতে");
    if (s.tarawih) parts.push(`তারাবিহর জন্য ${clockOf(s.tarawih)}`);
    return `রমজানে ${list(parts)}`;
  }
  return null;
}

/** The choices of `deed`'s own, under it in the picker (none for most deeds). */
export function DeedOptions({ deed, settings }: { deed: Deed; settings: Settings }) {
  if (deed.id === "zakat") return <ZakatDate settings={settings} />;
  if (deed.id === "fasting-sunnah") return <FastChips settings={settings} />;
  if (deed.id === "ramadan") return <RamadanNights settings={settings} />;
  return null;
}

/** Zakat's day each year, a Hijri date, with the day it falls on next where the user lives. */
function ZakatDate({ settings }: { settings: Settings }) {
  const date = settings.zakatDate ?? DEFAULT_SETTINGS.zakatDate;
  const tz = settings.place?.tz;
  const { month, day } = date;
  const adjust = settings.hijriAdjust;
  const next = useMemo(() => {
    if (!tz) return null;
    const ymd = nextHijriDay({ month, day }, tz, adjust, ymdIn(new Date(), tz));
    return ymd ? gregorianLabel(zonedTime(ymd, "12:00", tz), tz) : null;
  }, [month, day, tz, adjust]);
  const set = (patch: Partial<Settings["zakatDate"]>) => updateSettings({ zakatDate: { month, day, ...patch } });
  return (
    <div className="bg-green-wash/55 px-4 pb-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p id="zakat-date-l" className="text-[0.82rem] text-ink-2">
          প্রতি বছর কোন হিজরি তারিখে?
        </p>
        <div className="flex gap-2" role="group" aria-labelledby="zakat-date-l">
          <select aria-label="তারিখ" className="field !min-h-11 !w-auto !py-1" value={day} onChange={(e) => set({ day: Number(e.target.value) })}>
            {Array.from({ length: 30 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {bn(n)}
              </option>
            ))}
          </select>
          <select aria-label="মাস" className="field !min-h-11 !w-auto !py-1" value={month} onChange={(e) => set({ month: Number(e.target.value) })}>
            {HIJRI_MONTHS_BN.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </div>
      {next && <p className="mt-1.5 text-[0.82rem] text-ink-3">পরের বার: {next}</p>}
    </div>
  );
}

/** Which voluntary fasts are reminded of; at least one stays chosen, and a tap on the last one says so. */
function FastChips({ settings }: { settings: Settings }) {
  const current = fastKinds(settings);
  const [kept, setKept] = useState(false);
  const toggle = (k: FastKind) => {
    const next = current.includes(k) ? current.filter((x) => x !== k) : [...current, k];
    setKept(!next.length);
    if (!next.length) return;
    updateSettings({ fasts: FAST_KINDS.filter((x) => next.includes(x)) });
  };
  return (
    <div className="bg-green-wash/55 px-4 pb-4">
      <p className="mb-2 text-[0.82rem] text-ink-2">কোন রোজাগুলোর কথা মনে করাবো?</p>
      <div className="flex flex-wrap gap-2">
        {FAST_KINDS.map((k) => (
          <button key={k} type="button" className={`chip !min-h-9 aria-[pressed=false]:bg-leaf ${TALL}`} aria-pressed={current.includes(k)} onClick={() => toggle(k)}>
            {FAST_LABELS[k]}
          </button>
        ))}
      </div>
      {/* a live region before it has words, so a screen reader says them when they come */}
      <p className={`text-[0.82rem] text-madder ${kept ? "mt-2" : ""}`} role="status">
        {kept ? "অন্তত একটি রোজা বেছে রাখুন। কোনোটিই না চাইলে আমলটি বন্ধ করুন।" : ""}
      </p>
    </div>
  );
}

function Switch({ on, onClick, title, sub }: { on: boolean; onClick: () => void; title: string; sub: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onClick} className="flex min-h-11 w-full items-center justify-between gap-4 border-t border-rule pt-3 text-left">
      <span>
        <span className="block text-[0.92rem] font-medium text-ink">{title}</span>
        <span className="block text-[0.82rem] leading-6 text-ink-2">{sub}</span>
      </span>
      <span className="switch shrink-0" aria-checked={on} />
    </button>
  );
}

/** The sehri reminder's lead choices (Settings.sehriLead, 15–120). */
export const SEHRI_LEADS = [15, 20, 30, 45, 60, 75, 90, 120];

/**
 * The Ramadan deed's own choices: how long before sehri ends its reminder comes, the odd nights of the
 * last ten (on unless turned off), and the mosque's tarawih time (off unless set).
 */
function RamadanNights({ settings }: { settings: Settings }) {
  const odd = settings.oddNights !== false;
  const tarawih = settings.tarawih ?? null;
  const lead = Number.isFinite(settings.sehriLead) ? settings.sehriLead : DEFAULT_SETTINGS.sehriLead;
  const leads = SEHRI_LEADS.includes(lead) ? SEHRI_LEADS : [...SEHRI_LEADS, lead].sort((a, b) => a - b);
  return (
    <div className="space-y-3 bg-green-wash/55 px-4 pb-3.5">
      <label className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span className="text-[0.82rem] text-ink-2">সাহরির রিমাইন্ডার</span>
        <select className="field !min-h-11 !w-auto !py-1" value={lead} onChange={(e) => updateSettings({ sehriLead: Number(e.target.value) })}>
          {leads.map((n) => (
            <option key={n} value={n}>
              সাহরি শেষ হওয়ার {bn(n)} মিনিট আগে
            </option>
          ))}
        </select>
      </label>
      <Switch on={odd} onClick={() => updateSettings({ oddNights: !odd })} title="শেষ দশকের বেজোড় রাতে মনে করাবে" sub={`${ODD} রাত শুরু হলে, মাগরিবের পর`} />
      <Switch
        on={tarawih !== null}
        onClick={() => updateSettings({ tarawih: tarawih ? null : TARAWIH_DEFAULT })}
        title="তারাবিহর সময় মনে করাবে"
        sub="রমজানের প্রতি রাতে, আপনার মসজিদের সময়ে"
      />
      {tarawih && (
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="t-tarawih" className="text-[0.82rem] text-ink-2">
            কখন মনে করাবো?
          </label>
          <input
            id="t-tarawih"
            type="time"
            className="field !min-h-11 !w-auto !py-1"
            value={tarawih}
            onChange={(e) => e.target.value && updateSettings({ tarawih: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}
