"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { IS_APP } from "@/lib/target";
import { useEffect } from "react";
import { IconAmal, IconMoon, IconMushaf, IconScroll, IconSearch, IconSun, IconToday } from "./icons";
import { Mark } from "./ornament";
import { applyTheme, needsSetup, update, useAppState } from "@/lib/store";

const TABS = [
  { href: "/", label: "আজ", Icon: IconToday },
  { href: "/quran", label: "কুরআন", Icon: IconMushaf },
  { href: "/hadith", label: "হাদিস", Icon: IconScroll },
  { href: "/search", label: "খুঁজুন", Icon: IconSearch },
  { href: "/amal", label: "আমল", Icon: IconAmal },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" || pathname.startsWith("/r") : pathname.startsWith(href);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const app = useAppState();
  const onStart = pathname.startsWith("/start");
  // Android app: until the setup is done, the setup is all there is (no tabs, no other page)
  const gated = app !== null && needsSetup(app);
  const bare = onStart || gated;
  const router = useRouter();

  useEffect(() => {
    if (IS_APP) {
      // offline app: reminders are local notifications scheduled on the phone
      void import("@/lib/local-notify").then((m) => m.startLocalReminders((url) => router.push(url)));
      try {
        const resume = sessionStorage.getItem("tz:resume");
        if (resume) {
          sessionStorage.removeItem("tz:resume");
          router.replace(resume);
        }
      } catch {
        /* storage unavailable */
      }
      return;
    }
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, [router]);

  useEffect(() => {
    if (app) applyTheme(app.theme);
  }, [app?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!IS_APP || app === null) return;
    // set before first paint by the root layout's script; cleared once the setup is complete
    if (gated) document.documentElement.setAttribute("data-setup", "pending");
    else document.documentElement.removeAttribute("data-setup");
    if (gated && !onStart) router.replace("/start");
  }, [app === null, gated, onStart, router]); // eslint-disable-line react-hooks/exhaustive-deps

  const nextTheme = () => {
    const dark =
      app?.theme === "dark" || (app?.theme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    update((s) => ({ ...s, theme: dark ? "light" : "dark" }));
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-rule/70 bg-paper/85 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-paper/70">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          {gated ? (
            <span className="flex items-center gap-2.5 text-green">
              <Mark size={26} />
              <span className="display text-[1.32rem] leading-none text-ink">তাযকিরাহ</span>
            </span>
          ) : (
            <Link href="/" className="flex items-center gap-2.5 text-green" aria-label="তাযকিরাহ — প্রথম পাতা">
              <Mark size={26} />
              <span className="display text-[1.32rem] leading-none text-ink">তাযকিরাহ</span>
            </Link>
          )}
          {!bare && (
            <nav className="app-nav hidden items-center gap-1 lg:flex" aria-label="প্রধান">
              {TABS.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive(pathname, href) ? "page" : undefined}
                  className="rounded-full px-3.5 py-1.5 text-[0.95rem] font-medium text-ink-2 transition hover:text-ink aria-[current=page]:bg-green-wash aria-[current=page]:text-green"
                >
                  {label}
                </Link>
              ))}
            </nav>
          )}
          <button
            type="button"
            onClick={nextTheme}
            className="grid size-10 place-items-center rounded-full text-ink-2 transition hover:bg-paper-sunk hover:text-ink"
            aria-label="আলো/অন্ধকার থিম"
          >
            <IconSun size={20} className="theme-sun" />
            <IconMoon size={20} className="theme-moon" />
          </button>
        </div>
      </header>

      <main className={bare ? "" : "pb-nav"}>{gated && !onStart ? null : children}</main>

      {!bare && (
        <nav
          aria-label="প্রধান"
          className="app-nav fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-leaf/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
        >
          <ul className="mx-auto grid h-16 max-w-md grid-cols-5">
            {TABS.map(({ href, label, Icon }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[0.74rem] font-medium transition ${
                      active ? "text-green" : "text-ink-3 hover:text-ink-2"
                    }`}
                  >
                    {active && <span className="absolute top-0 h-[2px] w-7 rounded-full bg-green" />}
                    <Icon size={22} strokeWidth={active ? 1.9 : 1.6} />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </>
  );
}
