"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Library } from "@/content/library-types";
import { DEED_BY_ID, type PrayerName } from "@/content/deeds";
import { PRAYERS } from "@/lib/settings";
import { getJson } from "@/lib/app-data";
import { ReminderView, pickAnother } from "../reminder-view";

export function MobileReminder() {
  const q = useSearchParams();
  const [lib, setLib] = useState<Library | null>(null);
  useEffect(() => {
    getJson<Library>("/data/library.json").then(setLib).catch(() => {});
  }, []);
  if (!lib) return <div className="min-h-[60vh]" aria-busy />;
  const deed = DEED_BY_ID[q.get("d") ?? ""];
  const list = deed ? lib.deeds[deed.id] ?? [] : [];
  const passage = list.find((p) => p.ref === q.get("ref"));
  if (!deed || !passage) return <p className="mx-auto max-w-2xl px-4 py-16 text-ink-3">রিমাইন্ডারটি খুঁজে পাওয়া যায়নি।</p>;
  const p = q.get("p");
  const prayer = PRAYERS.includes(p as PrayerName) ? (p as PrayerName) : undefined;
  return (
    <ReminderView
      deedId={deed.id}
      passage={passage}
      prayer={prayer}
      kind={q.get("k") === "followup" ? "followup" : "main"}
      another={pickAnother(list, passage, Math.floor(Date.now() / 60_000))}
    />
  );
}
