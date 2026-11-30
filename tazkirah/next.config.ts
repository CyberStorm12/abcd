import type { NextConfig } from "next";

/**
 * Two build targets from one codebase:
 *  - web (default): server-rendered app with API routes, web push, email, scheduler
 *  - android (BUILD_TARGET=android): static export for the offline Capacitor app.
 *    Only `*.mobile.tsx` route files are used, data comes from bundled JSON, and
 *    reminders are scheduled on the phone as local notifications.
 */
const isApp = process.env.BUILD_TARGET === "android";

const nextConfig: NextConfig = isApp
  ? {
      output: "export",
      distDir: ".next-android",
      trailingSlash: true,
      pageExtensions: ["mobile.tsx", "mobile.ts"],
      images: { unoptimized: true },
      serverExternalPackages: ["better-sqlite3"],
      env: { NEXT_PUBLIC_TARGET: "android" },
      poweredByHeader: false,
    }
  : {
      serverExternalPackages: ["better-sqlite3", "web-push", "nodemailer"],
      poweredByHeader: false,
      env: { NEXT_PUBLIC_TARGET: "web" },
      async headers() {
        return [
          {
            source: "/(.*)",
            headers: [
              { key: "X-Content-Type-Options", value: "nosniff" },
              { key: "X-Frame-Options", value: "DENY" },
              { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
            ],
          },
          {
            source: "/sw.js",
            headers: [
              { key: "Content-Type", value: "application/javascript; charset=utf-8" },
              { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
              { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
            ],
          },
        ];
      },
    };

export default nextConfig;
