import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 22): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
});

/** Today: horizon with rising sun */
export const IconToday = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M3 17h18M6 21h12" />
    <path d="M7 17a5 5 0 0 1 10 0" />
    <path d="M12 4v3M4.6 9.6l2 1.6M19.4 9.6l-2 1.6" />
  </svg>
);
/** Quran: open mushaf on a stand */
export const IconMushaf = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M12 6.5C10 5 7 4.6 4 5v11.5c3-.4 6 0 8 1.5 2-1.5 5-1.9 8-1.5V5c-3-.4-6 0-8 1.5Z" />
    <path d="M12 6.5V18" />
    <path d="M6.5 20.5 12 18l5.5 2.5" />
  </svg>
);
/** Hadith: stacked leaves / scroll */
export const IconScroll = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7" />
    <path d="M7 4a2 2 0 0 0-2 2v1h4V6a2 2 0 0 0-2-2ZM7 20a2 2 0 0 1-2-2v-1h4v1a2 2 0 0 1-2 2Z" />
    <path d="M10.5 9h5M10.5 12h5M10.5 15h3" />
  </svg>
);
export const IconSearch = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.2-4.2" />
  </svg>
);
/** Amal: list with check */
export const IconAmal = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M10 6.5h10M10 12h10M10 17.5h10" />
    <path d="m3.5 6.5 1.4 1.4L7.5 5.2M3.5 12l1.4 1.4L7.5 10.7" />
    <circle cx="5.3" cy="17.5" r="1.4" />
  </svg>
);
export const IconBell = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" />
    <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
  </svg>
);
export const IconMail = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="m4 7 8 6 8-6" />
  </svg>
);
export const IconPin = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 1 1 13 0C18.5 14.8 12 21 12 21Z" />
    <circle cx="12" cy="9.8" r="2.3" />
  </svg>
);
/** A phone whose screen is covered — the full-screen reminder */
export const IconScreen = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
    <path d="M9.5 9h5M9.5 12h5M9.5 15h3" />
  </svg>
);
export const IconCheck = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="m5 12.5 4.2 4.2L19 7" />
  </svg>
);
export const IconChevron = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="m9 5 7 7-7 7" />
  </svg>
);
export const IconBack = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="m15 5-7 7 7 7" />
  </svg>
);
export const IconPlay = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M8 5.5v13l10.5-6.5L8 5.5Z" />
  </svg>
);
export const IconSound = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3v-5Z" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </svg>
);
export const IconPause = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M8 5.5v13M16 5.5v13" />
  </svg>
);
export const IconCopy = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
  </svg>
);
export const IconBookmark = ({ size, filled, ...p }: P & { filled?: boolean }) => (
  <svg {...base(size)} {...p}>
    <path d="M7 4h10v16.5l-5-3.5-5 3.5V4Z" fill={filled ? "currentColor" : "none"} />
  </svg>
);
export const IconShare = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M12 15V4M8 7.5 12 3.5l4 4" />
    <path d="M6 11v8.5h12V11" />
  </svg>
);
export const IconLink = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </svg>
);
export const IconClose = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const IconMoon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
  </svg>
);
export const IconSun = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
  </svg>
);
export const IconText = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 18 9 6l5 12M5.8 14h6.4M15.5 18l3-7.5 3 7.5M16.6 15.5h3.8" />
  </svg>
);
export const IconQuote = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M9.5 7C6.5 8 5 10.2 5 13.5V17h4.5v-4.5H7c0-2 .8-3.3 2.5-4M18.5 7c-3 1-4.5 3.2-4.5 6.5V17h4.5v-4.5H16c0-2 .8-3.3 2.5-4" />
  </svg>
);
export const IconArrowUpRight = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M7 17 17 7M9 7h8v8" />
  </svg>
);
/** Voice control: a microphone on its stand */
export const IconMic = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
    <path d="M12 17.5V21M8.5 21h7" />
  </svg>
);
