import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
import { findPassage, getLibrary } from "@/server/library";
import { PRAYERS } from "@/lib/settings";
import { ReminderView, pickAnother } from "@/components/reminder-view";

export const metadata: Metadata = { title: "রিমাইন্ডার" };

type Search = Promise<{ d?: string; ref?: string; p?: string; k?: string }>;

export default async function ReminderPage({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const deed = q.d ? DEED_BY_ID[q.d] : undefined;
  const passage = deed && q.ref ? findPassage(deed.id, q.ref) : undefined;
  if (!deed || !passage) notFound();
  const prayer = PRAYERS.includes(q.p as PrayerName) ? (q.p as PrayerName) : undefined;
  const another = pickAnother(getLibrary().deeds[deed.id] ?? [], passage, Math.floor(Date.now() / 60_000));
  return <ReminderView deedId={deed.id} passage={passage} prayer={prayer} kind={q.k === "followup" ? "followup" : "main"} another={another} />;
}
