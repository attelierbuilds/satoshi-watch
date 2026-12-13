import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { HealthCheckResponse } from "@workspace/api-zod";
import { resolveDesktopZipPath } from "./legal";
import { getDesktopProductAndPrice } from "./stripe";
import { getMonitorStatus } from "../lib/alertMonitor";

const router: IRouter = Router();

let stripeSynced = false;
export function setStripeReady(ready: boolean) {
  stripeSynced = ready;
}

// Liveness probe
router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

// Readiness probe — checks required database and paid-product availability.
// Desktop publication is reported separately because the licensed web app remains
// fully available when no native/source artifact has been published.
router.get("/readyz", async (_req, res) => {
  let dbOk = false;
  try {
    await db.execute(sql`SELECT 1`);
    dbOk = true;
  } catch {
    dbOk = false;
  }

  let stripeReady = stripeSynced;
  if (!stripeReady && dbOk) {
    try {
      stripeReady = (await getDesktopProductAndPrice()) !== null;
    } catch {
      stripeReady = false;
    }
  }

  const desktopArtifactReady = resolveDesktopZipPath() !== null;
  const monitor = getMonitorStatus();
  const ready = dbOk && stripeReady;

  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "degraded",
    database: dbOk,
    desktopArtifactReady,
    stripeReady,
    alertMonitor: {
      running: monitor.running,
      lastTickAt: monitor.lastTickAt,
    },
    timestamp: Date.now(),
  });
});

export default router;
