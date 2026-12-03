import type { Metadata, Viewport } from "next";
import { Amiri, Amiri_Quran, Noto_Sans_Bengali, Noto_Serif_Bengali, Tiro_Bangla } from "next/font/google";
import { AppShell } from "@/components/app-shell";
import { IS_APP } from "@/lib/target";
import { SETUP_VERSION } from "@/lib/setup";
import "./globals.css";

const tiro = Tiro_Bangla({ weight: "400", subsets: ["bengali", "latin"], variable: "--font-tiro", display: "swap" });
const serifBn = Noto_Serif_Bengali({ subsets: ["bengali", "latin"], variable: "--font-serif-bn", display: "swap" });
const sansBn = Noto_Sans_Bengali({ subsets: ["bengali", "latin"], variable: "--font-sans-bn", display: "swap" });
const amiriQuran = Amiri_Quran({ weight: "400", subsets: ["arabic"], variable: "--font-amiri-quran", display: "swap" });
const amiri = Amiri({ weight: ["400", "700"], subsets: ["arabic"], variable: "--font-amiri", display: "swap" });

export const metadata: Metadata = {
  title: { default: "তাযকিরাহ — কুরআন ও হাদিসের আলোয় আমলের রিমাইন্ডার", template: "%s · তাযকিরাহ" },
  description:
    "আপনি যে আমলগুলো নিয়মিত করতে চান, ঠিক সময়ে কুরআন ও সহীহ হাদিসের সরাসরি উদ্ধৃতি দিয়ে মনে করিয়ে দেয়। সম্পূর্ণ কুরআন ও ১৭টি হাদিস গ্রন্থ সংযুক্ত।",
  applicationName: "তাযকিরাহ",
  appleWebApp: { capable: true, title: "তাযকিরাহ", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/icon-192.png", sizes: "192x192" }], apple: "/icons/apple-touch-icon.png" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3ede2" },
    { media: "(prefers-color-scheme: dark)", color: "#10130f" },
  ],
};

/**
 * Before first paint (no flash): the saved theme and the Arabic and Bengali text sizes (as AppShell sets
 * them), and — in the Android app — whether the setup is still to be done, which hides the app's tabs until
 * it is (see needsSetup in lib/store.ts).
 */
const setupCheck = IS_APP
  ? `if(!(s.onboarded&&s.setup>=${SETUP_VERSION}))document.documentElement.setAttribute("data-setup","pending");`
  : "";
const arScale = `var a=s.settings&&s.settings.arScale;if(typeof a==="number"&&a>=0.8&&a<=1.6)document.documentElement.style.setProperty("--ar-scale",String(a));`;
const bnScale = `var b=s.settings&&s.settings.bnScale;if(typeof b==="number"&&b>=0.9&&b<=1.6)document.documentElement.style.setProperty("--bn-scale",String(b));`;
const themeScript = `(function(){try{var s=JSON.parse(localStorage.getItem("tazkirah:v1")||"{}"),t=s.theme;if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t);${arScale}${bnScale}${setupCheck}}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="bn"
      className={`${tiro.variable} ${serifBn.variable} ${sansBn.variable} ${amiriQuran.variable} ${amiri.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
