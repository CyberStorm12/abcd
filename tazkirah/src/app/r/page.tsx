import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { PrayerName } from "@/content/deeds";
import { getLibrary } from "@/server/library";
import { PRAYERS } from "@/lib/settings";
import { deedOf } from "@/lib/schedule";
import { DAY_PARAM, ReminderView, passageFor, pickAnother } from "@/components/reminder-view";

export const metadata: Metadata = { title: "রিমাইন্ডার" };

type Search = Promise<{ d?: string; ref?: string; p?: string; k?: string; day?: string; test?: string }>;

export default async function ReminderPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const deed = typeof q.d === "string" ? deedOf(q.d) : undefined;
  const prayer = PRAYERS.includes(q.p as PrayerName) ? (q.p as PrayerName) : undefined;
  const list = deed ? (getLibrary().deeds[deed.id] ?? []) : [];
  const passage = typeof q.ref === "string" ? passageFor(list, q.ref, prayer) : undefined;
  if (!deed || !passage) notFound();
  const another = pickAnother(list, passage, Math.floor(Date.now() / 60_000), prayer);
  return (
    <ReminderView
      deedId={deed.id}
      passage={passage}
      prayer={prayer}
      kind={q.k === "followup" ? "followup" : "main"}
      day={typeof q.day === "string" && DAY_PARAM.test(q.day) ? q.day : undefined}
      test={q.test === "1"}
      another={another}
    />
  );
}
