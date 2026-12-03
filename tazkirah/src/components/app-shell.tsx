"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { IS_APP } from "@/lib/target";
import { useEffect, useRef } from "react";
import { IconAmal, IconMoon, IconMushaf, IconScroll, IconSearch, IconSun, IconToday } from "./icons";
import { Mark } from "./ornament";
import { applyTheme, needsSetup, qadaFront, update, useAppState } from "@/lib/store";

// voice control is the app's only: the website never loads it
const VoiceHost = dynamic(() => import("./voice/voice-host").then((m) => m.VoiceHost), { ssr: false });

const TABS = [
  { href: "/", label: "আজ", Icon: IconToday },
  { href: "/quran", label: "কুরআন", Icon: IconMushaf },
  { href: "/hadith", label: "হাদিস", Icon: IconScroll },
  { href: "/search", label: "খুঁজুন", Icon: IconSearch },
  { href: "/amal", label: "আমল", Icon: IconAmal },
];

/**
 * Whether a tab is the page's own: আজ also for a reminder's page and the pages opened from the home (রমজান,
 * দোয়া ও যিকির with কুরআনের দোয়া, সকাল-সন্ধ্যার আমল, কিবলার দিক), আমল also for "সব ঠিক আছে কি না" (/status)
 * and what voice control understands (/voice), opened from it.
 */
export function isActive(pathname: string, href: string) {
  const at = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (href === "/") return pathname === "/" || isReminderPath(pathname) || at("/ramadan") || at("/dua") || at("/adhkar") || at("/qibla");
  if (href === "/amal") return at("/amal") || at("/status") || at("/voice");
  return pathname.startsWith(href);
}

/** A reminder's page: open even while the Android app's setup is still to be done. */
export function isReminderPath(path: string) {
  return path === "/r" || path.startsWith("/r/") || path.startsWith("/r?");
}

/**
 * Where the Android app goes once its state is known: the page a WebView reload left (`resume`,
 * see page.mobile.tsx), unless the setup is still to be done; then only the setup or a reminder.
 * null: stay where it is.
 */
export function landing(path: string, resume: string | null, gated: boolean): string | null {
  const allowed = (p: string) => !gated || p.startsWith("/start") || isReminderPath(p);
  if (resume && allowed(resume)) return resume;
  return allowed(path) ? null : "/start";
}

/** The page's background (globals.css --paper), light and dark: the browser's bar colour on the web. */
const PAPER = { light: "#f3ede2", dark: "#10130f" };

/** Web: the browser's bar colour follows the theme picked here; null: the phone's (each tag's media). */
function setThemeColor(dark: boolean | null) {
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    const own = m.media.includes("dark") ? PAPER.dark : PAPER.light;
    m.content = dark === null ? own : dark ? PAPER.dark : PAPER.light;
  });
}

/**
 * Android 15+ (WebView 140+), where the page is drawn under the status and navigation bars: light bar
 * icons over a dark page, dark ones over a light page. Always an explicit style, as Capacitor re-applies
 * the last one on a configuration change. Where the page isn't under the bars they keep their own
 * colour, set when the app started, and Capacitor's style for it is left alone.
 */
let barsStyle = "";
function setBars(pageDark: boolean) {
  const style = pageDark ? "DARK" : "LIGHT";
  if (style === barsStyle) return;
  barsStyle = style;
  import("@capacitor/core")
    .then(({ SystemBars, SystemBarsStyle }) =>
      SystemBars.setStyle({ style: style === "DARK" ? SystemBarsStyle.Dark : SystemBarsStyle.Light }),
    )
    .catch(() => {
      barsStyle = "";
    });
}

/** Calls `fn` when the phone's light/dark theme changes (older Safari has only addListener). */
function onPhoneTheme(mq: MediaQueryList, fn: () => void): () => void {
  if ("addEventListener" in mq) {
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }
  (mq as MediaQueryList).addListener(fn);
  return () => (mq as MediaQueryList).removeListener(fn);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const app = useAppState();
  const onStart = pathname.startsWith("/start");
  const onReminder = isReminderPath(pathname);
  // Android app: until the setup is done, the setup is all there is (no tabs, no other page but a reminder's)
  const gated = app !== null && needsSetup(app);
  const bare = onStart || gated;
  const router = useRouter();
  const resumed = useRef(false);
  // Android: an invisible box the size of the safe-area insets, which are not 0 once the page is under the bars
  const insets = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (IS_APP) {
      // offline app: reminders are local notifications scheduled on the phone
      // a link to the page already open ("/?voice=1" from the widget's mic over the home) replaces it: one Back leaves
      void import("@/lib/local-notify").then((m) =>
        m.startLocalReminders((url) => (new URL(url, window.location.href).pathname === window.location.pathname ? router.replace(url) : router.push(url))),
      );
      return;
    }
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    // web push: once per load, check that reminders can still arrive (permission, subscription, server key)
    void import("@/lib/push").then((m) => m.checkPush()).catch(() => {});
  }, [router]);

  // the automatic qada count (lib/qada-auto.ts) while the app is in front: on loading, on coming back, and each
  // minute while it stays, so Fajr passing while it is open settles the day just over (writes only on a change)
  useEffect(() => {
    const front = () => {
      if (document.visibilityState === "visible") qadaFront();
    };
    front();
    const t = setInterval(front, 60_000);
    document.addEventListener("visibilitychange", front);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", front);
    };
  }, []);

  // Android's back button: back through the pages, and out of the app (to the background) from the first one.
  // The setup handles it itself (onboarding.tsx); every listener hears each press.
  useEffect(() => {
    if (!IS_APP) return;
    let handle: { remove: () => Promise<void> } | undefined;
    let gone = false;
    import("@capacitor/app")
      .then(async ({ App }) => {
        const h = await App.addListener("backButton", ({ canGoBack }) => {
          if (window.location.pathname.startsWith("/start")) return;
          // an open sheet closes first, as Esc closes it: the topmost one only. That is the one holding the focus
          // (the dua counter opened over the voice sheet comes earlier in the page but later on screen), else the last
          const open = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")];
          const sheet = open.find((d) => d.contains(document.activeElement)) ?? open[open.length - 1] ?? null;
          if (sheet) {
            sheet.close();
            return;
          }
          if (canGoBack) window.history.back();
          else void App.minimizeApp();
        });
        if (gone) void h.remove();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      gone = true;
      void handle?.remove();
    };
  }, []);

  useEffect(() => {
    if (!app) return;
    const theme = app.theme;
    applyTheme(theme);
    const phone = window.matchMedia("(prefers-color-scheme: dark)");
    const probe = insets.current;
    const sync = () => {
      const dark = theme === "dark" || (theme !== "light" && phone.matches);
      if (!IS_APP) setThemeColor(theme === "light" || theme === "dark" ? dark : null);
      else if (probe && probe.offsetWidth + probe.offsetHeight > 0) setBars(dark);
    };
    sync();
    const stop = onPhoneTheme(phone, sync);
    if (!IS_APP) {
      // Next puts the layout's own theme-color tags back on every client navigation, query-only ones too
      const tags = new MutationObserver((recs) => {
        if (recs.some((r) => Array.from(r.addedNodes).some((n) => n instanceof HTMLMetaElement && n.name === "theme-color"))) sync();
      });
      tags.observe(document.head, { childList: true });
      return () => {
        stop();
        tags.disconnect();
      };
    }
    // the page goes under the bars once Capacitor passes their insets through, and the phone's theme may
    // have changed while the app was away
    const sized = typeof ResizeObserver === "function" && probe ? new ResizeObserver(sync) : null;
    if (sized && probe) sized.observe(probe, { box: "border-box" });
    const back = () => {
      if (document.visibilityState === "visible") sync();
    };
    window.addEventListener("resize", sync);
    document.addEventListener("visibilitychange", back);
    return () => {
      stop();
      sized?.disconnect();
      window.removeEventListener("resize", sync);
      document.removeEventListener("visibilitychange", back);
    };
  }, [app?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // the Arabic text size on every page (the root layout's script sets it before the first paint)
  useEffect(() => {
    const scale = app?.settings.arScale;
    if (typeof scale === "number" && scale >= 0.8 && scale <= 1.6) document.documentElement.style.setProperty("--ar-scale", String(scale));
    else if (app) document.documentElement.style.removeProperty("--ar-scale");
  }, [app?.settings.arScale]); // eslint-disable-line react-hooks/exhaustive-deps

  // the passages' Bengali (and English) text size, the same way (globals.css .bn-text, .bn-quote, .en-text)
  useEffect(() => {
    const scale = app?.settings.bnScale;
    if (typeof scale === "number" && scale >= 0.9 && scale <= 1.6) document.documentElement.style.setProperty("--bn-scale", String(scale));
    else if (app) document.documentElement.style.removeProperty("--bn-scale");
  }, [app?.settings.bnScale]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!IS_APP || app === null) return;
    // set before first paint by the root layout's script; cleared once the setup is complete
    if (gated) document.documentElement.setAttribute("data-setup", "pending");
    else document.documentElement.removeAttribute("data-setup");
    // once: the page a WebView reload left (page.mobile.tsx)
    let resume: string | null = null;
    if (!resumed.current) {
      resumed.current = true;
      try {
        resume = sessionStorage.getItem("tz:resume");
        sessionStorage.removeItem("tz:resume");
      } catch {
        /* storage unavailable */
      }
    }
    const to = landing(pathname, resume, gated);
    if (to === "/start") {
      // the page the gate stands in front of opens once the setup is done (onboarding.tsx's finish)
      const held = resume ?? window.location.pathname + window.location.search + window.location.hash;
      const page = held.split(/[?#]/)[0];
      if (page !== "/" && !page.startsWith("/start") && !isReminderPath(page)) {
        try {
          sessionStorage.setItem("tz:after-setup", held);
        } catch {
          /* storage unavailable */
        }
      }
    }
    if (to) router.replace(to);
  }, [app === null, gated, pathname, router]); // eslint-disable-line react-hooks/exhaustive-deps

  const nextTheme = () => {
    const dark =
      app?.theme === "dark" || (app?.theme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    update((s) => ({ ...s, theme: dark ? "light" : "dark" }));
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-rule/70 bg-paper/85 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-paper/70">
        {/* a container: with a large font the name gives way to the mark, so the theme button keeps its word */}
        <div className="@container mx-auto flex h-[var(--bar-h)] max-w-5xl items-center justify-between gap-4 gutter sm:px-6">
          {gated ? (
            <span className="flex min-h-[min(3rem,60px)] items-center gap-2.5 text-green">
              <Mark size={26} />
              <span className="display text-[1.32rem] leading-none text-ink @max-[15rem]:hidden">তাযকিরাহ</span>
            </span>
          ) : (
            <Link href="/" className="flex min-h-[min(3rem,60px)] min-w-12 items-center gap-2.5 text-green" aria-label="তাযকিরাহ — প্রথম পাতা">
              <Mark size={26} />
              <span className="display text-[1.32rem] leading-none text-ink @max-[15rem]:hidden">তাযকিরাহ</span>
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
          {/* the word of the theme it switches to, with its icon (globals.css shows the one that applies) */}
          <button
            type="button"
            onClick={nextTheme}
            className="flex min-h-[min(3rem,60px)] shrink-0 items-center rounded-full px-3 text-[0.95rem] font-medium text-ink-2 transition hover:bg-paper-sunk hover:text-ink"
          >
            <span className="theme-sun items-center gap-1.5">
              <IconSun size={20} /> আলো
            </span>
            <span className="theme-moon inline-flex items-center gap-1.5">
              <IconMoon size={20} /> অন্ধকার
            </span>
          </button>
        </div>
      </header>

      <main className={gated && onReminder ? "pb-[calc(5.5rem+env(safe-area-inset-bottom))]" : bare ? "" : "pb-nav"}>
        {gated && !onStart && !onReminder ? null : children}
      </main>

      {IS_APP && (
        <div
          ref={insets}
          aria-hidden
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            visibility: "hidden",
            pointerEvents: "none",
            padding: "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)",
          }}
        />
      )}

      {/* a reminder tapped while the setup is still to be done */}
      {gated && onReminder && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          <div className="mx-auto flex max-w-2xl justify-end px-4 py-3 sm:px-6">
            <Link href="/start" replace className="btn btn-primary px-8">
              সেটআপ শেষ করুন
            </Link>
          </div>
        </div>
      )}

      {!bare && (
        <nav
          aria-label="প্রধান"
          className="app-nav fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-leaf/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
        >
          <ul className="mx-auto grid h-[var(--nav-h)] max-w-md grid-cols-5">
            {TABS.map(({ href, label, Icon }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  {/* a container: the label as large as fits its fifth of the bar (never over 0.95rem; where an
                      older WebView has no container units, simply 0.95rem) */}
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`@container relative flex h-full flex-col items-center justify-center gap-0.5 text-[0.95rem] leading-tight font-medium whitespace-nowrap transition ${
                      active ? "text-green" : "text-ink-3 hover:text-ink-2"
                    }`}
                  >
                    {active && <span className="absolute top-0 h-[2px] w-7 rounded-full bg-green" />}
                    <Icon size={22} strokeWidth={active ? 1.9 : 1.6} />
                    <span className="text-[length:min(0.95rem,29cqw)]">{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}

      {/* voice control (components/voice): the sheet the mic buttons, the widget's mic and the shortcut open */}
      {IS_APP && app !== null && !gated && <VoiceHost />}
    </>
  );
}
