/** Build target, inlined at build time: "web" (server-backed) or "android" (offline Capacitor app). */
export const TARGET = process.env.NEXT_PUBLIC_TARGET === "android" ? "android" : "web";
export const IS_APP = TARGET === "android";
