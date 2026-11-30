import { Suspense } from "react";
import { MobileHadith } from "@/components/mobile/hadith-pages";

export const metadata = { title: "হাদিস" };

export default function HadithPage() {
  return (
    <Suspense>
      <MobileHadith />
    </Suspense>
  );
}
