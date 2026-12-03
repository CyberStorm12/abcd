import type { Metadata } from "next";
import { KhatmPage } from "@/components/khatm";

export const metadata: Metadata = { title: "কুরআন খতম" };

/** The khatm plan by para: kept on the device (store.ts), so the app has it offline too. */
export default function Page() {
  return <KhatmPage />;
}
