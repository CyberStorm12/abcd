"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Library } from "@/content/library-types";
import type { PrayerName } from "@/content/deeds";
import { PRAYERS } from "@/lib/settings";
import { deedOf } from "@/lib/schedule";
import { getJson } from "@/lib/app-data";
import { DAY_PARAM, ReminderView, passageFor, pickAnother } from "../reminder-view";
import { linkOccasion } from "@/lib/message";

export function MobileReminder() {
  const q = useSearchParams();
  const [lib, setLib] = useState<Library | null>(null);
  useEffect(() => {
    getJson<Library>("/data/library.json").then(setLib).catch(() => {});
  }, []);
  if (!lib) return <div className="min-h-[60vh]" aria-busy />;
  const deed = deedOf(q.get("d") ?? "");
  const list = deed && Object.prototype.hasOwnProperty.call(lib.deeds, deed.id) ? lib.deeds[deed.id] : [];
  const p = q.get("p");
  const prayer = PRAYERS.includes(p as PrayerName) ? (p as PrayerName) : undefined;
  const passage = passageFor(list, q.get("ref"), prayer);
  if (!deed || !passage) return <p className="mx-auto max-w-2xl gutter py-16 text-ink-3">রিমাইন্ডারটি খুঁজে পাওয়া যায়নি।</p>;
  const day = q.get("day");
  // which fast or Ramadan night it was for, for its title
  const occasion = linkOccasion(q.get("o"), q.get("n"));
  return (
    <ReminderView
      deedId={deed.id}
      passage={passage}
      prayer={prayer}
      kind={q.get("k") === "followup" ? "followup" : "main"}
      day={day && DAY_PARAM.test(day) ? day : undefined}
      test={q.get("test") === "1"}
      another={pickAnother(list, passage, Math.floor(Date.now() / 60_000), prayer, occasion.occasion)}
      occasion={occasion}
      // the phone's own "আদায় করেছি" (the notification's action, the full-screen view's button)
      mark={q.get("mark") === "1"}
    />
  );
}
