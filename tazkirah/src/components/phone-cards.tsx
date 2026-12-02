"use client";

/**
 * The Android app's cards for what the phone does beyond the reminders (rendered by app-notify-ui.tsx):
 * the Fajr and sehri alarms (wake-plan.ts), the phone quiet for the jamaat (quiet-plan.ts), whether the
 * phone lets the reminders come (phone-health.ts), and the reminders' audio extras (the spoken prayer
 * title, the media volume, the loud channel). Each change is handed to the phone with the reminders
 * (store.ts → local-notify.ts → phone-care.ts).
 */
import { useEffect, useMemo, useState } from "react";
import { update, updateSettings, useAppState, type AppState } from "@/lib/store";
import { PRAYER_BN, type Settings } from "@/lib/settings";
import { bn, bnClock } from "@/lib/bn";
import { ymdIn, zoneFormat, zonedTime } from "@/lib/time";
import { alarmPrefs, FAJR_TIMES, fajrTimeLabel, fitAlarms, MAX_SNOOZES, SEHRI_LEADS, sehriLeadOf, SNOOZE_MIN, wakePlan, type AlarmPrefs } from "@/lib/wake-plan";
import { lengthOf, QUIET_BEFORE_MIN, QUIET_CHOICES, QUIET_KEYS, quietPlan, quietPrefs, quietTime, type QuietKey, type QuietLength, type QuietPrefs } from "@/lib/quiet-plan";
import { BATTERY_STEPS, healthIssues, MAKER_STEPS, mayStop, volumeLow, type Health } from "@/lib/phone-health";
import { dndAccess, openAlarmSettings, openBattery, openDndAccess, openMaker, phoneHealth } from "@/lib/phone-care";
import { openExactAlarmSettings } from "@/lib/local-notify";
import { ReminderOverlay } from "@/lib/overlay";
import { screenChoice } from "@/lib/notify-plan";
import { IconMoon, IconSun } from "./icons";

/** The style of an action that opens a phone setting (as app-notify-ui.tsx's). */
const SUB = "btn btn-quiet !px-3.5 !text-[0.88rem]";
const WARN = "rounded-xl bg-madder-wash p-3.5 text-[0.85rem] leading-6 text-madder";
const SUB_WARN = `${SUB} mt-2.5 !border-madder/40 !text-madder`;
const ROW = "flex w-full items-center justify-between gap-4 text-left";
const NOTE = "text-[0.85rem] leading-6 text-ink-3";

/** Runs `check` now and on every return to the app (the user may have changed a phone setting meanwhile). */
function useOnVisible(check: () => void) {
  useEffect(() => {
    check();
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * A jump to this card from another page ("/amal#alarm": the Ramadan card) or a quick link: the card comes
 * after the page's first paint, later than the browser looks for it, so once it is there it scrolls into view.
 */
function useJumpTarget(id: string, ready: boolean) {
  useEffect(() => {
    if (!ready || window.location.hash !== `#${id}`) return;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 60);
    return () => clearTimeout(t);
  }, [id, ready]);
}

/** "বৃহঃ ৩ ডিসে, ভোর ৫:১৫": when an alarm rings next, where the user lives. */
const whenBn = (at: number, tz?: string) =>
  `${bn(zoneFormat("bn-BD", tz, { weekday: "short", day: "numeric", month: "short" }).format(new Date(at)))}, ${bnClock(new Date(at), tz)}`;

function Switch({ on, label, sub, onClick, disabled }: { on: boolean; label: string; sub?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onClick} disabled={disabled} className={`${ROW} disabled:opacity-60`}>
      <span>
        <span className="block font-medium text-ink">{label}</span>
        {sub && <span className={NOTE}>{sub}</span>}
      </span>
      <span className="switch shrink-0" aria-checked={on} />
    </button>
  );
}

function CardHead({ icon, title, sub }: { icon: React.ReactNode; title: string; sub: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-green-wash text-green">{icon}</span>
      <div className="flex-1">
        <p className="font-semibold text-ink">{title}</p>
        <p className="text-[0.86rem] leading-6 text-ink-3">{sub}</p>
      </div>
    </div>
  );
}

/* ───────────────────────────── the Fajr and sehri alarms ───────────────────────────── */

/**
 * When each alarm rings next: Fajr's in the coming days (none in the jamaat silence, as the phone gets
 * them: wake-plan.ts fitAlarms), sehri's maybe months away (the next fast).
 */
function nextAlarms(s: Settings, p: AlarmPrefs, q: QuietPrefs, now: Date) {
  const t0 = now.getTime();
  const fajr = p.fajr.on ? fitAlarms(wakePlan(s, { ...p, sehri: { on: false } }, now, 3), quietPlan(s, q, now, 3)).find((a) => a.at > t0) : undefined;
  const sehri = p.sehri.on ? wakePlan(s, { ...p, fajr: { ...p.fajr, on: false } }, now, 400).find((a) => a.at > t0) : undefined;
  return { fajr, sehri };
}

/**
 * "অ্যালার্মের মতো বাজবে" for Fajr and for sehri (android/.../WakeAlarm.java, AlarmService.java): off
 * unless turned on; on the alarm stream, so also with the phone on silent.
 */
export function AlarmCard({ notifications }: { notifications: boolean }) {
  const app = useAppState();
  const [alarmVolume, setAlarmVolume] = useState<{ level: number; max: number } | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [now] = useState(() => new Date());
  useOnVisible(() => {
    void import("@/lib/recitation-native")
      .then((m) => m.volumes())
      .then((v) => setAlarmVolume(v && !v.fixed ? { level: v.alarm, max: v.alarmMax } : null))
      .catch(() => {});
    // whether a ringing alarm could be answered: the alarms' notification category may have been turned off
    void phoneHealth().then(setHealth);
  });
  const settings = app?.settings;
  const prefs = alarmPrefs(app?.alarm);
  const quiet = app?.quiet;
  const next = useMemo(
    () => (settings ? nextAlarms(settings, prefs, quietPrefs(quiet), now) : { fajr: undefined, sehri: undefined }),
    [settings, prefs.fajr.on, prefs.fajr.base, prefs.fajr.offset, prefs.sehri.on, quiet, now], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useJumpTarget("alarm", Boolean(app));
  if (!app || !settings) return null;
  const tz = settings.place?.tz;
  const set = (fn: (p: AlarmPrefs) => AlarmPrefs) => update((st) => ({ ...st, alarm: fn(alarmPrefs(st.alarm)) }), { sync: true });
  const lead = sehriLeadOf(settings);
  const leads = SEHRI_LEADS.includes(lead) ? SEHRI_LEADS : [...SEHRI_LEADS, lead].sort((a, b) => a - b);
  const fajrChoice = FAJR_TIMES.findIndex((c) => c.base === prefs.fajr.base && c.offset === prefs.fajr.offset);
  const fajrChoices = fajrChoice < 0 ? [...FAJR_TIMES, prefs.fajr] : FAJR_TIMES;
  const any = prefs.fajr.on || prefs.sehri.on;
  const raiseAlarm = () =>
    void import("@/lib/recitation-native")
      .then(async (m) => {
        await m.raiseVolume("alarm");
        const v = await m.volumes();
        if (v) setAlarmVolume({ level: v.alarm, max: v.alarmMax });
      })
      .catch(() => {});

  const lowAlarm = alarmVolume && volumeLow(alarmVolume.level, alarmVolume.max) ? (alarmVolume.level === 0 ? "zero" : "low") : null;

  return (
    <div id="alarm" className="leaf p-4 !shadow-none">
      <CardHead icon={<IconSun size={19} />} title="ফজর ও সাহরির অ্যালার্ম" sub="অ্যালার্মের মতো বাজবে, ফোন সাইলেন্টে থাকলেও: ধীরে ধীরে জোরে, সাথে কম্পন।" />
      <ul className="mt-4 divide-y divide-rule border-t border-rule">
        <li className="py-3.5">
          <Switch on={prefs.fajr.on} label="ফজরে অ্যালার্মের মতো বাজবে" onClick={() => set((p) => ({ ...p, fajr: { ...p.fajr, on: !p.fajr.on } }))} />
          {prefs.fajr.on && (
            <div className="mt-3 space-y-1.5">
              <select
                className="field"
                aria-label="ফজরের অ্যালার্ম কখন"
                value={fajrChoice < 0 ? fajrChoices.length - 1 : fajrChoice}
                onChange={(e) => {
                  const c = fajrChoices[Number(e.target.value)];
                  if (c) set((p) => ({ ...p, fajr: { ...p.fajr, base: c.base, offset: c.offset } }));
                }}
              >
                {fajrChoices.map((c, i) => (
                  <option key={`${c.base}${c.offset}`} value={i}>
                    {fajrTimeLabel(c.base, c.offset)}
                  </option>
                ))}
              </select>
              {next.fajr && <p className={NOTE}>পরেরটি: {whenBn(next.fajr.at, tz)}</p>}
            </div>
          )}
        </li>
        <li className="py-3.5">
          <Switch
            on={prefs.sehri.on}
            label="সাহরিতে অ্যালার্মের মতো বাজবে"
            sub="রমজানে, আর “নফল রোজা” আমলে বেছে নেওয়া রোজার দিনে"
            onClick={() => set((p) => ({ ...p, sehri: { on: !p.sehri.on } }))}
          />
          {prefs.sehri.on && (
            <div className="mt-3 space-y-1.5">
              <select
                className="field"
                aria-label="সাহরি শেষ হওয়ার কত আগে"
                value={lead}
                onChange={(e) => updateSettings({ sehriLead: Number(e.target.value) })}
              >
                {leads.map((m) => (
                  <option key={m} value={m}>
                    সাহরি শেষ হওয়ার {bn(m)} মিনিট আগে
                  </option>
                ))}
              </select>
              {/* one number for both: the Ramadan sehri reminder moves with it */}
              {settings.deeds.includes("ramadan") && <p className={NOTE}>রমজানে সাহরির রিমাইন্ডারও এই সময়ে আসে।</p>}
              <p className={NOTE}>{next.sehri ? `পরেরটি: ${whenBn(next.sehri.at, tz)}` : "সামনের এক বছরে কোনো রোজার দিন নেই।"}</p>
            </div>
          )}
        </li>
      </ul>
      {any && (
        <ul className="mt-1 space-y-1.5 border-t border-rule pt-4 text-[0.85rem] leading-6 text-ink-3">
          {!notifications && <li className="text-madder">নোটিফিকেশন চালু না থাকলে অ্যালার্ম বাজবে না।</li>}
          {notifications && health?.alarm === false && (
            // the alarm's notification is its way to be stopped: without it (and without its screen) it doesn't ring
            <li className={WARN}>
              <p>ফোনের সেটিংসে “ফজর ও সাহরির অ্যালার্ম” নোটিফিকেশন বন্ধ, তাই অ্যালার্ম বাজবে না।</p>
              <button type="button" className={SUB_WARN} onClick={() => void openAlarmSettings()}>
                চালু করুন
              </button>
            </li>
          )}
          <li>
            “উঠেছি” চাপলে থামবে। “{bn(SNOOZE_MIN)} মিনিট পরে” বড়জোর {bn(MAX_SNOOZES)} বার, সাহরির শেষ বা সূর্যোদয় পেরিয়ে নয়।
          </li>
          {lowAlarm && (
            <li className={WARN}>
              <p>{lowAlarm === "zero" ? "ফোনে অ্যালার্মের ভলিউম বন্ধ, তাই অ্যালার্ম শোনা যাবে না।" : "ফোনে অ্যালার্মের ভলিউম খুব কম, তাই ঘুম না-ও ভাঙতে পারে।"}</p>
              <button type="button" className={SUB_WARN} onClick={raiseAlarm}>
                অ্যালার্মের ভলিউম বাড়ান
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/* ───────────────────────────── the phone quiet for the jamaat ───────────────────────────── */

const QUIET_BN: Record<QuietKey, string> = { ...PRAYER_BN, jumuah: "জুমা", tarawih: "তারাবিহ" };
const LENGTH_BN: Record<QuietLength, string> = { prayer: "প্রতি জামাতে", jumuah: "জুমায়", tarawih: "তারাবিহতে" };

/**
 * "জামাতের সময় ফোন নীরব" (android/.../QuietTimes.java): per jamaat, from the mosque's times; vibrate,
 * or Do Not Disturb (alarms still sound) where the user allows it. Never location.
 */
export function QuietCard() {
  const app = useAppState();
  const [access, setAccess] = useState<boolean | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [hint, setHint] = useState(false);
  useOnVisible(() => {
    void dndAccess().then(setAccess);
    void phoneHealth().then(setHealth);
  });
  useJumpTarget("quiet", Boolean(app));
  if (!app) return null;
  const s = app.settings;
  const tz = s.place?.tz;
  const prefs = quietPrefs(app.quiet);
  const set = (fn: (q: QuietPrefs) => QuietPrefs) => update((st) => ({ ...st, quiet: fn(quietPrefs(st.quiet)) }), { sync: true });
  const today = tz ? ymdIn(new Date(), tz) : null;
  const clock = (hhmm: string) => (today && tz ? bnClock(zonedTime(today, hhmm, tz), tz) : bn(hhmm));
  const lengths = (["prayer", "jumuah", "tarawih"] as QuietLength[]).filter((l) => QUIET_KEYS.some((k) => lengthOf(k) === l && prefs.on[k] && quietTime(s, k)));
  const any = QUIET_KEYS.some((k) => prefs.on[k] && quietTime(s, k));
  const noJamaat = QUIET_KEYS.every((k) => k === "tarawih" || !quietTime(s, k));
  const dnd = prefs.dnd && access === true;
  // a phone that may stop the app stops its alarm at the window's end too: then the sound comes back only
  // when the app is opened, so vibrate (the safer way to fail) until the app is let run (mayStop)
  const risky = health !== null && mayStop(health, app.makerOpened === true);

  const askAccess = async () => {
    setHint(false);
    if (!(await openDndAccess()).opened) setHint(true);
  };

  return (
    <div id="quiet" className="leaf p-4 !shadow-none">
      <CardHead
        icon={<IconMoon size={19} />}
        title="জামাতের সময় ফোন নীরব"
        sub={`জামাতের ${bn(QUIET_BEFORE_MIN)} মিনিট আগে ফোন ভাইব্রেটে যাবে, সময় শেষে আগের মতো হবে।`}
      />
      <ul className="mt-4 divide-y divide-rule border-t border-rule">
        {QUIET_KEYS.map((k) => {
          const time = quietTime(s, k);
          const on = prefs.on[k] && time !== null;
          return (
            <li key={k} className="py-3">
              <Switch
                on={on}
                disabled={!time}
                label={QUIET_BN[k]}
                sub={
                  time
                    ? `${k === "tarawih" ? "তারাবিহ" : "জামাত"} ${clock(time)} · ${bn(prefs.minutes[lengthOf(k)])} মিনিট`
                    : k === "tarawih"
                      ? "সময় দেওয়া নেই (“রমজানের রোজা” আমলে দেওয়া যায়)"
                      : "মসজিদের জামাতের সময় দেওয়া নেই"
                }
                onClick={() => set((q) => ({ ...q, on: { ...q.on, [k]: !on } }))}
              />
            </li>
          );
        })}
      </ul>
      {noJamaat && (
        <p className={`mt-3 ${NOTE}`}>
          মসজিদের জামাতের সময় দিন:{" "}
          <a href="#location" className="font-medium text-green underline underline-offset-2">
            এলাকা ও নামাজের সময়
          </a>{" "}
          → মসজিদের জামাতের সময়।
        </p>
      )}

      {lengths.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-3 border-t border-rule pt-4">
          {lengths.map((l) => (
            <label key={l} className="block">
              <span className="eyebrow mb-1 block">{LENGTH_BN[l]}</span>
              <select
                className="field !w-auto"
                value={prefs.minutes[l]}
                onChange={(e) => set((q) => ({ ...q, minutes: { ...q.minutes, [l]: Number(e.target.value) } }))}
              >
                {QUIET_CHOICES[l].map((m) => (
                  <option key={m} value={m}>
                    {bn(m)} মিনিট
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      {any && (
        <div className="mt-4 space-y-3 border-t border-rule pt-4">
          {risky && health && (
            <div className={WARN}>
              <p>এই ফোন ব্যাটারি বাঁচাতে তাযকিরাহকে থামিয়ে দিলে জামাতের পরে ফোন নিজে থেকে আগের মতো না-ও হতে পারে। তা এড়াতে:</p>
              <KeepRunning h={health} />
            </div>
          )}
          {(!risky || prefs.dnd) && (
            <Switch
              on={prefs.dnd}
              label="পুরোপুরি নীরব (বিরক্ত করবেন না)"
              sub="কল বা নোটিফিকেশনে কাঁপবেও না; অ্যালার্ম বাজবে।"
              onClick={() => set((q) => ({ ...q, dnd: !q.dnd }))}
            />
          )}
          {prefs.dnd && access === false && (
            <div className={WARN}>
              <p>এর জন্য “Do Not Disturb” অনুমতি লাগবে। না দিলে ফোন ভাইব্রেটে যাবে।</p>
              <button type="button" className={SUB_WARN} onClick={() => void askAccess()}>
                অনুমতি দিন
              </button>
              {hint && <p className="mt-2">সেটিংস খোলা যায়নি। ফোনের Settings-এ “Do Not Disturb access” খুঁজে তাযকিরাহ চালু করুন।</p>}
            </div>
          )}
          <ul className="space-y-1.5 text-[0.85rem] leading-6 text-ink-3">
            {!dnd && <li>ভাইব্রেটে কল বা নোটিফিকেশন এলে ফোন কাঁপবে।</li>}
            <li>মাঝে আপনি নিজে বদলালে শেষে আর বদলাবে না। নোটিফিকেশনের “এখনই চালু করুন” চাপলে তখনই আগের মতো হবে।</li>
          </ul>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────────── the phone's health ───────────────────────────── */

/**
 * One card, only when something keeps the reminders from coming on time: battery optimisation (with the
 * phone maker's own page, where it has one), reminders that came late, and at the end of the setup
 * (`setup`) also exact alarms and full-screen notifications, which the settings show on cards of their own.
 */
export function PhoneHealth({ setup = false }: { setup?: boolean }) {
  const app = useAppState();
  const [h, setH] = useState<Health | null>(null);
  useOnVisible(() => void phoneHealth().then(setH));
  if (!h || !app) return null;
  const issues = healthIssues(h, { all: setup, fullScreenWanted: screenChoice(app) !== "off", makerOpened: app.makerOpened === true });
  if (!issues.length) return null;

  return (
    <div className="rounded-xl bg-madder-wash p-4 text-[0.9rem] leading-6 text-madder" role="status">
      <p className="font-semibold">রিমাইন্ডার যেন সময়মতো আসে</p>
      <ul className="mt-2 space-y-3">
        {issues.includes("late") && (
          <li>
            গত ৭ দিনে {bn(h.recent)}টি রিমাইন্ডারের {bn(h.late)}টি দেরিতে এসেছে বা আসেনি।
          </li>
        )}
        {(issues.includes("battery") || issues.includes("late")) && (
          <li>
            {!h.battery && <p>ব্যাটারি বাঁচাতে এই ফোন তাযকিরাহকে থামিয়ে দিতে পারে; তখন রিমাইন্ডার দেরিতে আসে বা আসেই না।</p>}
            <KeepRunning h={h} />
          </li>
        )}
        {issues.includes("exact") && (
          <li>
            <p>“Alarms &amp; reminders” অনুমতি না থাকলে রিমাইন্ডার কয়েক মিনিট দেরিতে আসতে পারে।</p>
            <button type="button" className={SUB_WARN} onClick={() => void openExactAlarmSettings()}>
              অনুমতি দিন
            </button>
          </li>
        )}
        {issues.includes("fullScreen") && (
          <li>
            <p>“Full screen notifications” বন্ধ, তাই লক স্ক্রিনে রিমাইন্ডার পুরো স্ক্রিনে আসবে না।</p>
            <button type="button" className={SUB_WARN} onClick={() => void ReminderOverlay.openFullScreenSettings().catch(() => {})}>
              চালু করুন
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/**
 * What lets the app run in the background: the maker's own page, where the phone has one, and the battery
 * optimisation list — numbered steps when both, each saying what to do there before it opens. The maker's
 * page opened is remembered (AppState.makerOpened): the app can't read that setting (phone-health.ts mayStop).
 */
function KeepRunning({ h }: { h: Health }) {
  const [hint, setHint] = useState<string | null>(null);
  const maker = h.maker !== "other" ? MAKER_STEPS[h.maker] : null;
  // the steps say what to do on each page; a hint only when neither opened, or only the app's info page did
  const after = (r: { opened: boolean; page?: string }) => {
    if (r.opened && r.page === "maker") update((s) => ({ ...s, makerOpened: true }));
    setHint(
      !r.opened
        ? "সেটিংস খোলা যায়নি। ফোনের Settings → Apps → তাযকিরাহ → Battery খুলুন।"
        : r.page === "app"
          ? "অ্যাপের সেটিংসে Battery (ব্যাটারি) খুলে “Unrestricted” দিন।"
          : null,
    );
  };
  return (
    <>
      <ol className="mt-1.5 space-y-2.5">
        {maker && (
          <li>
            <p>১. {maker.steps}</p>
            <button type="button" className={SUB_WARN} onClick={() => void openMaker().then(after)}>
              {maker.button}
            </button>
          </li>
        )}
        <li>
          <p>
            {maker ? "২. " : ""}
            {BATTERY_STEPS}
          </p>
          <button type="button" className={SUB_WARN} onClick={() => void openBattery().then(after)}>
            ব্যাটারির সীমা তুলে দিন
          </button>
        </li>
      </ol>
      {hint && <p className="mt-2 text-ink-2">{hint}</p>}
    </>
  );
}

/* ───────────────────────────── the reminders' audio: extras ───────────────────────────── */

/** Whether a prayer reminder's title is said (AppState.sayTitle). */
export const titleOn = (app: Pick<AppState, "sayTitle">) => app.sayTitle === "first" || app.sayTitle === "only";

/**
 * "নামাজের নাম বলে দিন": a prayer reminder's audio opens with its own title in the phone's Bengali voice
 * ("আসরের সময় হয়েছে।"); "শুধু নামটুকু": only that. And "জোরালো সতর্কতা": the prayers' reminders with
 * the app's own heavier tone and a long vibration (a channel of its own). List items for the audio card.
 */
export function AudioExtras({ app }: { app: AppState }) {
  const title = titleOn(app);
  const only = app.sayTitle === "only";
  const setTitle = (v: AppState["sayTitle"]) => update((s) => ({ ...s, sayTitle: v }), { sync: true });
  return (
    <>
      <li className="py-3.5">
        <Switch on={title} label="নামাজের নাম বলে দিন" sub="নামাজের রিমাইন্ডারে শুরুতে বাংলায়, যেমন “আসরের সময় হয়েছে।”" onClick={() => setTitle(title ? "off" : "first")} />
        {title && (
          <div className="mt-3 border-l-2 border-rule pl-3">
            <Switch on={only} label="শুধু নামটুকু" sub="নামাজের রিমাইন্ডারে তিলাওয়াত বা বাংলা পড়া ছাড়া" onClick={() => setTitle(only ? "first" : "only")} />
          </div>
        )}
      </li>
      <li className="py-3.5">
        <Switch
          on={app.loud === true}
          label="জোরালো সতর্কতা"
          sub="নামাজের রিমাইন্ডারে আলাদা, ভারী একটি শব্দ আর লম্বা কম্পন"
          onClick={() => update((s) => ({ ...s, loud: !s.loud }), { sync: true })}
        />
      </li>
    </>
  );
}

/**
 * The media volume at 0 or nearly (the reminders' audio plays there; the side keys change it): said, with
 * a button that raises it and plays the sample (`sample`). Nothing while it is loud enough, or unknown.
 */
export function VolumeCheck({ sample, className = "" }: { sample: () => Promise<void>; className?: string }) {
  const [low, setLow] = useState<"zero" | "low" | null>(null);
  const [busy, setBusy] = useState(false);
  const check = () =>
    void import("@/lib/recitation-native")
      .then((m) => m.volumes())
      .then((v) => setLow(v && !v.fixed && volumeLow(v.music, v.musicMax) ? (v.music === 0 ? "zero" : "low") : null))
      .catch(() => {});
  useOnVisible(check);
  if (!low) return null;
  const raise = async () => {
    setBusy(true);
    try {
      const m = await import("@/lib/recitation-native");
      await m.raiseVolume("music");
      check();
      await sample();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`${WARN} ${className}`}>
      <p>ফোনের মিডিয়া ভলিউম {low === "zero" ? "বন্ধ" : "খুব কম"}, তাই অডিও শোনা যাবে না।</p>
      <button type="button" className={SUB_WARN} onClick={() => void raise()} disabled={busy}>
        ভলিউম বাড়িয়ে শুনে দেখুন
      </button>
    </div>
  );
}
