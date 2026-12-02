/**
 * Standalone reminder scheduler — use when the web app runs somewhere without a
 * long-running process (then start the app with SCHEDULER=off).
 *   npm run worker            reads .env and .env.local as `next start` does (real environment variables win)
 *   npm run worker -- --dev   for development: without SMTP_URL, emails go to .mail-outbox/
 */
import { loadEnvConfig } from "@next/env";

const dev = process.argv.includes("--dev");
// before the server modules load: they read the environment once, when first imported
loadEnvConfig(process.cwd(), dev);
if (!process.env.NODE_ENV) Object.assign(process.env, { NODE_ENV: dev ? "development" : "production" });

async function main() {
  const { config } = await import("@/server/config");
  const { checkConfig, runTick } = await import("@/server/scheduler");
  const { push, email } = checkConfig();
  console.log(`তাযকিরাহ worker: database ${config.appDb}`);
  if (!push && email === "off") {
    console.error("Nothing to send reminders with: set the VAPID keys and/or SMTP_URL (in .env or the environment), or run with --dev.");
    process.exit(1);
  }
  const loop = async () => {
    try {
      const n = await runTick();
      if (n) console.log(new Date().toISOString(), `sent ${n} reminder(s)`);
    } catch (err) {
      console.error(err);
    }
  };
  console.log("checking every 30 seconds");
  void loop();
  setInterval(loop, 30_000);
}

void main();
