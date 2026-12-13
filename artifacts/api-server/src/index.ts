import { runMigrations } from "stripe-replit-sync";
import { pool } from "@workspace/db";
import app from "./app";
import { logger } from "./lib/logger";
import { runApplicationMigrations } from "./lib/migrations";
import { startAlertMonitor, stopAlertMonitor } from "./lib/alertMonitor";
import { getStripeSync } from "./lib/stripeClient";
import { setStripeReady } from "./routes/health";

const rawPort = process.env.PORT;
if (!rawPort) throw new Error("PORT environment variable is required but was not provided.");
const port = Number(rawPort);
if (!Number.isInteger(port) || port <= 0 || port > 65_535) throw new Error(`Invalid PORT value: "${rawPort}"`);

async function initStripe() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL must be configured before startup.");
  try {
    await runMigrations({ databaseUrl });
    const stripeSync = await getStripeSync();
    const replitDomain = process.env.REPLIT_DOMAINS?.split(",")[0]?.trim();
    const appBaseUrl = process.env.APP_BASE_URL?.trim().replace(/\/+$/, "");
    const webhookUrl = replitDomain
      ? `https://${replitDomain}/api/stripe/webhook`
      : appBaseUrl && /^https:\/\//i.test(appBaseUrl)
        ? `${appBaseUrl}/api/stripe/webhook`
        : null;
    if (webhookUrl) {
      await stripeSync.findOrCreateManagedWebhook(webhookUrl);
    }
    setStripeReady(true);
    stripeSync.syncBackfill({ object: "all" })
      .then(() => logger.info("Stripe data synced to PostgreSQL"))
      .catch((error: unknown) => logger.warn({ err: error }, "Stripe sync backfill warning"));
  } catch (error) {
    setStripeReady(false);
    logger.warn({ err: error }, "Stripe startup initialization warning");
  }
}

async function start() {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must be configured with at least 32 characters.");
  }
  // Application schema readiness is mandatory; never accept traffic against a partial schema.
  await runApplicationMigrations();
  await initStripe();

  const server = app.listen(port, (error) => {
    if (error) {
      logger.error({ err: error }, "Error listening on port");
      process.exit(1);
    }
    logger.info({ port }, "Server listening");
    startAlertMonitor();
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Graceful shutdown initiated");
    stopAlertMonitor();
    server.close(() => {
      pool.end().catch(() => {}).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

start().catch((error) => {
  logger.error({ err: error }, "Fatal startup error; server was not started");
  pool.end().catch(() => {}).finally(() => process.exit(1));
});
