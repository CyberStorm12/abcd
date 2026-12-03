import { Mark, Star } from "./ornament";

/** QBEXEL and its founders, as named by them. */
export const MAKER = "QBEXEL";
export const FOUNDERS = ["ইফতেখার মাহমুদ আলভি", "সামিউল আলম খান রিয়াদ"];

/** Who made the app: at the foot of the settings page. */
export function Credit({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-col items-center text-center ${className}`}>
      <Mark size={22} className="text-gold" />
      <p className="mt-2.5 text-[0.95rem] text-ink-3">
        তৈরি করেছে <span className="font-semibold tracking-[0.12em] text-ink">{MAKER}</span>
      </p>
      <p className="eyebrow mt-3">প্রতিষ্ঠাতা</p>
      <p className="mt-1 text-[0.95rem] leading-7 text-ink-2">
        {FOUNDERS[0]}
        <span className="mx-2 text-ink-3" aria-hidden>
          ·
        </span>
        {FOUNDERS[1]}
      </p>
    </div>
  );
}

/** The fuller version, for the about page. */
export function MakerCard() {
  return (
    <div className="leaf overflow-hidden !shadow-none">
      <div className="flex items-center gap-4 border-b border-rule px-5 py-5">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-green-wash text-green">
          <Mark size={26} />
        </span>
        <div>
          <p className="font-semibold tracking-[0.14em] text-ink">{MAKER}</p>
          <p className="text-[0.95rem] text-ink-3">তাযকিরাহ তৈরি করেছে {MAKER}</p>
        </div>
      </div>
      <div className="px-5 py-4">
        <p className="eyebrow">প্রতিষ্ঠাতা</p>
        <ul className="mt-2 space-y-2">
          {FOUNDERS.map((name) => (
            <li key={name} className="flex items-center gap-3 text-ink">
              <Star size={16} className="shrink-0 text-gold" />
              <span className="font-medium">{name}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
