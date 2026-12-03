import type { Metadata } from "next";
import { DuaIndex } from "@/components/duas";
import { getDuas } from "@/server/duas";

export const metadata: Metadata = { title: "দোয়া ও যিকির" };

/** দোয়া ও যিকির: duas by occasion, each verified against the corpus (scripts/data/duas.ts). */
export default function DuaPage() {
  return <DuaIndex sections={getDuas().occasions} />;
}
