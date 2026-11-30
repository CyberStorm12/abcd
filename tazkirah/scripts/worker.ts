/**
 * Standalone reminder scheduler — use when the web app runs somewhere without a
 * long-running process (then start the app with SCHEDULER=off).
 *   npm run worker
 */
import { prune } from "@/server/appdb";
import { tick } from "@/server/scheduler";

async function loop() {
  try {
    const n = await tick();
    if (n) console.log(new Date().toISOString(), `sent ${n} reminder(s)`);
  } catch (err) {
    console.error(err);
  }
}

console.log("তাযকিরাহ worker: checking every 30 seconds");
void loop();
setInterval(loop, 30_000);
setInterval(prune, 6 * 3600_000);
