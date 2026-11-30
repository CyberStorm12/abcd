export async function register() {
  // The reminder scheduler runs inside the Node.js server process (self-hosted / VPS / Docker).
  // On serverless hosts set SCHEDULER=off and call GET /api/cron?key=CRON_SECRET every minute instead.
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { startScheduler } = await import("./server/scheduler");
    startScheduler();
  }
}
