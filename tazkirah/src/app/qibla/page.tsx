import type { Metadata } from "next";
import { Qibla } from "@/components/qibla";

export const metadata: Metadata = { title: "কিবলার দিক" };

/** কিবলার দিক: from the place chosen in the settings, with the phone's compass where there is one. */
export default function QiblaPage() {
  return <Qibla />;
}
