import type { Metadata } from "next";
import { StatusPage } from "@/components/status-page";

export const metadata: Metadata = { title: "সব ঠিক আছে কি না" };

/** Whether the reminders will come, each thing they depend on, with what sets it right (opened from আমল). */
export default function Status() {
  return <StatusPage />;
}
