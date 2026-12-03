import { bn } from "@/lib/bn";

/**
 * Eight-pointed star (two overlapping squares) — the khatam motif. `size`: pixels, or a CSS length such as
 * "2.75rem" for a star that grows with the font, so the number in it still fits at a large font size.
 */
export function Star({ size = 34, className = "", children }: { size?: number | string; className?: string; children?: React.ReactNode }) {
  return (
    <span className={`relative inline-grid place-items-center shrink-0 ${className}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 40 40" width="100%" height="100%" className="absolute inset-0" aria-hidden>
        <g fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
          <rect x="8.5" y="8.5" width="23" height="23" />
          <rect x="8.5" y="8.5" width="23" height="23" transform="rotate(45 20 20)" />
        </g>
      </svg>
      {children !== undefined && <span className="relative leading-none">{children}</span>}
    </span>
  );
}

/**
 * An ayah's number in the star, both in rem so they grow with the font: three digits at 0.95rem stay inside
 * its inner octagon (23/40 of its width) at 3rem.
 */
export function AyahNumber({ n }: { n: number }) {
  return (
    <Star size="3rem" className="text-gold">
      <span className="font-sans text-[0.95rem] font-semibold text-ink-2">{bn(n)}</span>
    </Star>
  );
}

/** Centered divider: rule — star — rule */
export function Divider({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-3 text-gold ${className}`} aria-hidden>
      <span className="h-px flex-1 bg-rule" />
      <svg viewBox="0 0 40 40" width="14" height="14">
        <g fill="currentColor">
          <rect x="11" y="11" width="18" height="18" />
          <rect x="11" y="11" width="18" height="18" transform="rotate(45 20 20)" />
        </g>
      </svg>
      <span className="h-px flex-1 bg-rule" />
    </div>
  );
}

/** App mark (same drawing as the app icon): filled khatam star, inner star outline, centre dot. */
export function Mark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} className={className} aria-hidden>
      <g fill="currentColor">
        <rect x="146" y="146" width="220" height="220" rx="10" />
        <rect x="146" y="146" width="220" height="220" rx="10" transform="rotate(45 256 256)" />
      </g>
      <g fill="none" stroke="var(--paper)" strokeWidth="14" strokeLinejoin="round">
        <rect x="196" y="196" width="120" height="120" />
        <rect x="196" y="196" width="120" height="120" transform="rotate(45 256 256)" />
      </g>
      <circle cx="256" cy="256" r="24" fill="var(--paper)" />
    </svg>
  );
}
