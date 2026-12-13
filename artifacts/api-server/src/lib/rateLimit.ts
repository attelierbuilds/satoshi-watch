import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { logger } from "./logger";

export interface RateLimitOptions {
  namespace: string;
  windowMs: number;
  max: number;
  message: string;
  /** Optional secondary key extractor (e.g. email or deviceId) for per-account throttling */
  secondaryKey?: (req: Request) => string | null;
}

function hashKey(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

/**
 * Atomic single-query PostgreSQL shared rate-limit check.
 * Shared across all Autoscale replicas and survives restarts.
 */
export async function consumeRateLimitBucket(
  bucketKey: string,
  windowMs: number,
  max: number,
): Promise<{ allowed: boolean; count: number; resetAt: number }> {
  const now = Date.now();
  const nextReset = now + windowMs;
  const result = await db.execute(sql`
    INSERT INTO sentinel_rate_limits (bucket_key, count, reset_at)
    VALUES (${bucketKey}, 1, ${nextReset})
    ON CONFLICT (bucket_key) DO UPDATE SET
      count = CASE
        WHEN sentinel_rate_limits.reset_at <= ${now} THEN 1
        ELSE sentinel_rate_limits.count + 1
      END,
      reset_at = CASE
        WHEN sentinel_rate_limits.reset_at <= ${now} THEN ${nextReset}
        ELSE sentinel_rate_limits.reset_at
      END
    RETURNING count, reset_at
  `);

  const row = result.rows[0] as { count: number; reset_at: string | number } | undefined;
  const count = Number(row?.count ?? 1);
  const resetAt = Number(row?.reset_at ?? nextReset);
  return { allowed: count <= max, count, resetAt };
}

/**
 * Creates an Express middleware enforcing shared PostgreSQL rate limits by IP
 * and optionally by a secondary account/device/email identifier.
 */
export function createSharedRateLimiter(opts: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || "unknown";
    const keys = [`${opts.namespace}:ip:${hashKey(ip)}`];
    const secondary = opts.secondaryKey?.(req);
    if (secondary) {
      keys.push(`${opts.namespace}:id:${hashKey(secondary.toLowerCase().trim())}`);
    }

    try {
      for (const key of keys) {
        const check = await consumeRateLimitBucket(key, opts.windowMs, opts.max);
        if (!check.allowed) {
          const retryAfter = Math.max(1, Math.ceil((check.resetAt - Date.now()) / 1000));
          res.setHeader("Retry-After", String(retryAfter));
          res.status(429).json({ error: opts.message });
          return;
        }
      }
      next();
    } catch (err) {
      logger.warn({ err, namespace: opts.namespace }, "Shared rate limiter DB check failed");
      res.setHeader("Retry-After", "30");
      res.status(503).json({ error: "Security throttling is temporarily unavailable. Retry shortly." });
    }
  };
}
