"use client";

/**
 * The ways to the dua pages (duas.tsx): their addresses; the home's quiet rows (today.tsx) — "দোয়া ও যিকির"
 * and "কিবলার দিক" (qibla.tsx) always, "সকাল-সন্ধ্যার আমল" in the morning and the evening by the clock of the
 * user's place (lib/duas.ts adhkarTimeOfDay: a way to the page, not a ruling on the time); and the button on
 * the page of the morning and evening dhikr reminder (reminder-view.tsx).
 */
import Link from "next/link";
import { adhkarTimeOfDay } from "@/lib/duas";
import { needsSetup, useAppState } from "@/lib/store";
import { IS_APP } from "@/lib/target";
import { IconChevron } from "./icons";

/** The app's static pages end in "/". */
export const DUA_HREF = IS_APP ? "/dua/" : "/dua";
export const ADHKAR_HREF = IS_APP ? "/adhkar/" : "/adhkar";
export const QURAN_DUAS_HREF = IS_APP ? "/dua/quran/" : "/dua/quran";
/** কিবলার দিক (qibla.tsx). */
export const QIBLA_HREF = IS_APP ? "/qibla/" : "/qibla";

/** A quiet row to a page, as the home's "কুরআন: … থেকে পড়ুন". */
export function DuaRow({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="leaf flex min-h-14 items-center justify-between gap-4 gutter-5 py-3 !shadow-none transition hover:!border-rule-strong">
      <span className="font-medium text-ink">{label}</span>
      <IconChevron size={18} className="shrink-0 text-ink-3" />
    </Link>
  );
}

/** The home's rows: `now` and `tz` as the home has them. */
export function HomeDuaRows({ now, tz }: { now: Date; tz: string }) {
  const time = adhkarTimeOfDay(now, tz);
  return (
    <nav aria-label="দোয়া ও কিবলা" className="space-y-2">
      {time && <DuaRow href={ADHKAR_HREF} label="সকাল-সন্ধ্যার আমল" />}
      <DuaRow href={DUA_HREF} label="দোয়া ও যিকির" />
      <DuaRow href={QIBLA_HREF} label="কিবলার দিক" />
    </nav>
  );
}

/**
 * On the morning and evening dhikr reminder's page: the morning and evening amal. Not in the app while its
 * setup is still to be done, when no page but the setup and a reminder's opens.
 */
export function AdhkarButton() {
  const app = useAppState();
  if (IS_APP && (!app || needsSetup(app))) return null;
  return (
    <Link href={ADHKAR_HREF} className="btn btn-quiet w-full py-2 text-center">
      সকাল-সন্ধ্যার আমল খুলুন
    </Link>
  );
}
