import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import { db, desktopLicensesTable } from "@workspace/db";
import { logger } from "./logger";

const LICENSE_KEY_REGEX = /^SW-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export function hashLicenseKey(rawKey: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters for license hashing.");
  }
  return crypto.createHmac("sha256", secret).update(`license:${rawKey.trim().toUpperCase()}`).digest("hex");
}

export function extractLicenseKeyFromHeaders(req: Request): string {
  const headerKey = req.header("x-license-key")?.trim();
  if (headerKey) return headerKey.toUpperCase();
  const auth = req.header("authorization")?.trim() ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim().toUpperCase();
  }
  return "";
}

/**
 * Server-side paywall middleware for Pro Bitcoin endpoints.
 * Strictly requires an active, paid Satoshi Watch license key via header
 * (X-License-Key or Authorization: Bearer). A device ID alone NEVER authorizes access.
 */
export async function requireLicense(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  const key = extractLicenseKeyFromHeaders(req);

  if (!key || !LICENSE_KEY_REGEX.test(key)) {
    res.status(402).json({
      error: "A valid Satoshi Watch Desktop license key is required.",
      code: "LICENSE_REQUIRED",
    });
    return;
  }

  try {
    const keyHash = hashLicenseKey(key);
    const [lic] = await db
      .select({ licenseKeyHash: desktopLicensesTable.licenseKeyHash })
      .from(desktopLicensesTable)
      .where(
        and(
          eq(desktopLicensesTable.licenseKeyHash, keyHash),
          eq(desktopLicensesTable.status, "active"),
        ),
      )
      .limit(1);

    if (!lic) {
      res.status(402).json({
        error: "License key is invalid or revoked.",
        code: "LICENSE_REQUIRED",
      });
      return;
    }

    next();
  } catch (err) {
    logger.error({ err }, "License verification database error");
    res.status(503).json({ error: "Unable to verify license right now." });
  }
}
