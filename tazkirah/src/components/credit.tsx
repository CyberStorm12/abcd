import { Mark } from "./ornament";

/** Who made the app: at the foot of the settings page (the about page has a fuller section). */
export function Credit({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-col items-center gap-1 text-center ${className}`}>
      <Mark size={20} className="mb-1 text-gold" />
      <p className="text-[0.86rem] text-ink-3">
        তৈরি করেছে <span className="font-semibold tracking-[0.08em] text-ink-2">QBEXEL</span>
      </p>
      <p className="text-[0.8rem] text-ink-3">প্রতিষ্ঠাতা · Alvy Riad</p>
    </div>
  );
}
