import type { Metadata } from "next";
import { RamadanTimetable } from "@/components/ramadan";

export const metadata: Metadata = { title: "রমজানের সময়সূচি" };

/** The Ramadan timetable: computed on the device from the user's settings, so the app has it offline too. */
export default function RamadanPage() {
  return <RamadanTimetable />;
}
