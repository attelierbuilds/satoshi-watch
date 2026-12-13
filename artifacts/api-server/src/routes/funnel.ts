import crypto from "node:crypto";
import { Router, type IRouter } from "express";
import { z } from "zod";
import { db, funnelEventsTable } from "@workspace/db";
import { createSharedRateLimiter } from "../lib/rateLimit";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const eventSchema = z.object({
  eventName: z.enum([
    "store_view",
    "preview_open",
    "demo_interaction",
    "checkout_started",
    "returning_buyer",
    "download_started",
    "download_succeeded",
    "recovery_started",
    "recovery_succeeded",
    "paywall_view",
    "license_verified",
  ]),
  sessionId: z.string().uuid(),
  surface: z.enum(["store", "web", "success"]),
  platform: z.enum(["mac-arm64", "mac-x64", "win-x64", "linux-x64", "source"]).optional(),
});

const funnelRateLimit = createSharedRateLimiter({
  namespace: "funnel-event",
  windowMs: 60_000,
  max: 120,
  message: "Too many events from this connection.",
});

router.post("/funnel/event", funnelRateLimit, async (req, res) => {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false });
    return;
  }
  try {
    await db.insert(funnelEventsTable).values({ id: crypto.randomUUID(), ...parsed.data });
    res.status(202).json({ ok: true });
  } catch (error) {
    logger.warn({ err: error }, "First-party funnel event insert failed");
    res.status(503).json({ ok: false });
  }
});

export default router;
