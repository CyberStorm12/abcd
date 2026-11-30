import { Suspense } from "react";
import { MobileSearch } from "@/components/mobile/search";

export const metadata = { title: "খুঁজুন" };

export default function SearchPage() {
  return (
    <Suspense>
      <MobileSearch />
    </Suspense>
  );
}
