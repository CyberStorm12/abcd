import type { Metadata } from "next";
import { AdhkarIndex } from "@/components/duas";
import { getDuas } from "@/server/duas";

export const metadata: Metadata = { title: "সকাল-সন্ধ্যার আমল" };

/** সকাল-সন্ধ্যার আমল: each card placed by a sahih or hasan hadith's own words (scripts/data/duas.ts). */
export default function AdhkarPage() {
  return <AdhkarIndex sections={getDuas().adhkar} />;
}
