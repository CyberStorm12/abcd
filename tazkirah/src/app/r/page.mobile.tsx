import { Suspense } from "react";
import { MobileReminder } from "@/components/mobile/reminder";

export const metadata = { title: "রিমাইন্ডার" };

export default function ReminderPage() {
  return (
    <Suspense>
      <MobileReminder />
    </Suspense>
  );
}
