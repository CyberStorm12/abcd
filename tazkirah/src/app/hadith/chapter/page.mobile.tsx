import { Suspense } from "react";
import { MobileChapter } from "@/components/mobile/hadith-pages";

export const metadata = { title: "হাদিস" };

export default function ChapterPage() {
  return (
    <Suspense>
      <MobileChapter />
    </Suspense>
  );
}
