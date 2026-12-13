import crypto from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  devicesTable,
  priceAlertsTable,
  stackLotsTable,
  alertEventsTable,
} from "@workspace/db";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const DEVICE_ID_REGEX = /^[a-zA-Z0-9_-]{12,64}$/;
// 128-bit recovery credential: SW-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX (32 hex chars = 128 bits)
const RECOVERY_CODE_REGEX = /^SW(?:-[A-F0-9]{4}){8}$/;

function getHashKey(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be configured with at least 32 characters before using device sync.");
  }
  return secret;
}

export function hashCredential(raw: string): string {
  return crypto.createHmac("sha256", getHashKey()).update(raw).digest("hex");
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

function generateDeviceSecret(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function generateRecoveryCode(): string {
  const hex = crypto.randomBytes(16).toString("hex").toUpperCase(); // 128 bits
  const groups = hex.match(/.{1,4}/g) ?? [];
  return `SW-${groups.join("-")}`;
}

function getDeviceIdFromReq(req: Request): string | null {
  const raw = req.header("x-device-id")?.trim() ?? "";
  if (!DEVICE_ID_REGEX.test(raw)) return null;
  return raw;
}

function getDeviceSecretFromReq(req: Request): string {
  return req.header("x-device-secret")?.trim() ?? "";
}

async function authenticateDevice(req: Request) {
  const deviceId = getDeviceIdFromReq(req);
  const secret = getDeviceSecretFromReq(req);
  if (!deviceId || !secret) return null;

  const [device] = await db
    .select()
    .from(devicesTable)
    .where(eq(devicesTable.deviceId, deviceId))
    .limit(1);

  if (!device || !device.secretHash) return null;
  if (!timingSafeHexEqual(hashCredential(secret), device.secretHash)) return null;
  return device;
}

const syncTargetSchema = z.object({
  id: z.string().min(1).max(80),
  targetPrice: z.number().positive().max(100_000_000),
  direction: z.enum(["above", "below"]),
  strategy: z.string().min(1).max(40),
  note: z.string().max(280).default(""),
  enabled: z.boolean(),
  triggeredAt: z.number().nullable().optional(),
  createdAt: z.number().int().positive(),
});

const syncLotSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().max(120).optional().default(""),
  utxoRef: z.string().max(120).optional().default(""),
  dateIso: z.string().max(20).optional().nullable(),
  btcAmount: z.number().positive().max(21_000_000),
  buyPriceUsd: z.number().positive().max(100_000_000),
  source: z.string().max(120).default("UTXO"),
  dateLabel: z.string().max(40).default(""),
  createdAt: z.number().int().positive(),
});

const syncStatePayloadSchema = z.object({
  baseRevision: z.number().int().min(1),
  fiatCurrency: z.enum(["USD", "EUR", "GBP", "CAD"]).optional(),
  btcUnit: z.enum(["BTC", "sats"]).optional(),
  feeAlertEnabled: z.boolean().optional(),
  feeAlertThresholdSatVb: z.number().min(1).max(500).optional(),
  targets: z.array(syncTargetSchema).max(100).optional(),
  lots: z.array(syncLotSchema).max(200).optional(),
});

const restorePayloadSchema = z.object({
  recoveryCode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .refine((s) => RECOVERY_CODE_REGEX.test(s), "Invalid recovery credential format"),
});

// 1. Register a NEW device — issues one-time 256-bit deviceSecret & 128-bit recoveryCode (stored hashed only)
router.post("/sync/register", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const deviceId = getDeviceIdFromReq(req);
  if (!deviceId) {
    res.status(400).json({ error: "Missing or invalid X-Device-Id header" });
    return;
  }

  try {
    const deviceSecret = generateDeviceSecret();
    const recoveryCode = generateRecoveryCode();
    const [created] = await db
      .insert(devicesTable)
      .values({
        deviceId,
        secretHash: hashCredential(deviceSecret),
        recoveryCode: null,
        recoveryCodeHash: hashCredential(recoveryCode),
        revision: 1,
      })
      .onConflictDoNothing()
      .returning();

    if (!created) {
      const authed = await authenticateDevice(req);
      if (!authed) {
        res.status(401).json({ error: "Device already registered. Valid X-Device-Secret required." });
        return;
      }
      res.json({
        deviceId: authed.deviceId,
        revision: authed.revision,
        syncedAt: Date.now(),
      });
      return;
    }

    res.status(201).json({
      deviceId: created.deviceId,
      deviceSecret,
      recoveryCode,
      revision: created.revision,
      syncedAt: Date.now(),
    });
  } catch (err) {
    logger.error({ err }, "Sync register failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// 2. Fetch synced state — strictly requires X-Device-Id + X-Device-Secret
router.get("/sync/state", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const device = await authenticateDevice(req);
  if (!device) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const [targets, lots, events] = await Promise.all([
      db
        .select()
        .from(priceAlertsTable)
        .where(eq(priceAlertsTable.deviceId, device.deviceId))
        .orderBy(desc(priceAlertsTable.createdAt)),
      db
        .select()
        .from(stackLotsTable)
        .where(eq(stackLotsTable.deviceId, device.deviceId))
        .orderBy(desc(stackLotsTable.createdAt)),
      db
        .select()
        .from(alertEventsTable)
        .where(eq(alertEventsTable.deviceId, device.deviceId))
        .orderBy(desc(alertEventsTable.createdAt))
        .limit(50),
    ]);

    const stripPrefix = (id: string) =>
      id.startsWith(`${device.deviceId}:`) ? id.slice(device.deviceId.length + 1) : id;

    res.json({
      deviceId: device.deviceId,
      revision: device.revision,
      settings: {
        fiatCurrency: device.fiatCurrency,
        btcUnit: device.btcUnit,
        feeAlertEnabled: device.feeAlertEnabled,
        feeAlertThresholdSatVb: device.feeAlertThresholdSatVb,
      },
      targets: targets.map((t) => ({
        id: stripPrefix(t.id),
        targetPrice: t.targetPrice,
        direction: t.direction,
        strategy: t.strategy,
        note: t.note,
        enabled: t.enabled,
        triggeredAt: t.triggeredAt ?? undefined,
        createdAt: t.createdAt,
      })),
      lots: lots.map((l) => ({
        id: stripPrefix(l.id),
        label: l.label,
        utxoRef: l.utxoRef,
        dateIso: l.dateIso ?? undefined,
        btcAmount: l.btcAmount,
        buyPriceUsd: l.buyPriceUsd,
        source: l.source,
        dateLabel: l.dateLabel,
        createdAt: l.createdAt,
      })),
      events: events.map((e) => ({
        id: e.id,
        targetId: stripPrefix(e.targetId),
        strategy: e.strategy,
        targetPrice: e.targetPrice,
        triggeredPrice: e.triggeredPrice,
        direction: e.direction,
        note: e.note,
        timestamp: e.createdAt,
        read: false,
      })),
      syncedAt: Date.now(),
    });
  } catch (err) {
    logger.error({ err }, "Sync state fetch failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// 3. Upsert device state with optimistic concurrency (baseRevision) — prevents stale devices overwriting newer state
router.put("/sync/state", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const device = await authenticateDevice(req);
  if (!device) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parsed = syncStatePayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid sync payload (baseRevision required)" });
    return;
  }

  const body = parsed.data;
  const deviceId = device.deviceId;

  try {
    const result = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(devicesTable)
        .set({
          ...(body.fiatCurrency ? { fiatCurrency: body.fiatCurrency } : {}),
          ...(body.btcUnit ? { btcUnit: body.btcUnit } : {}),
          ...(body.feeAlertEnabled !== undefined ? { feeAlertEnabled: body.feeAlertEnabled } : {}),
          ...(body.feeAlertThresholdSatVb !== undefined
            ? { feeAlertThresholdSatVb: body.feeAlertThresholdSatVb }
            : {}),
          revision: sql`${devicesTable.revision} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(devicesTable.deviceId, deviceId),
            eq(devicesTable.secretHash, device.secretHash!),
            eq(devicesTable.revision, body.baseRevision),
          ),
        )
        .returning({ revision: devicesTable.revision });

      if (!updated) {
        const [current] = await tx
          .select({ revision: devicesTable.revision, secretHash: devicesTable.secretHash })
          .from(devicesTable)
          .where(eq(devicesTable.deviceId, deviceId))
          .limit(1);
        if (!current || current.secretHash !== device.secretHash) {
          return { unauthorized: true as const, revision: current?.revision ?? device.revision };
        }
        return { conflict: true as const, revision: current.revision };
      }

      if (body.targets) {
        await tx.delete(priceAlertsTable).where(eq(priceAlertsTable.deviceId, deviceId));
        if (body.targets.length > 0) {
          await tx.insert(priceAlertsTable).values(
            body.targets.map((t) => ({
              id: `${deviceId}:${t.id}`,
              deviceId,
              targetPrice: t.targetPrice,
              direction: t.direction,
              strategy: t.strategy,
              note: t.note ?? "",
              enabled: t.enabled,
              triggeredAt: t.triggeredAt ?? null,
              createdAt: t.createdAt,
            })),
          );
        }
      }

      if (body.lots) {
        await tx.delete(stackLotsTable).where(eq(stackLotsTable.deviceId, deviceId));
        if (body.lots.length > 0) {
          await tx.insert(stackLotsTable).values(
            body.lots.map((l) => ({
              id: `${deviceId}:${l.id}`,
              deviceId,
              label: l.label ?? "",
              utxoRef: l.utxoRef ?? "",
              dateIso: l.dateIso ?? null,
              btcAmount: l.btcAmount,
              buyPriceUsd: l.buyPriceUsd,
              source: l.source || "UTXO",
              dateLabel: l.dateLabel || "",
              createdAt: l.createdAt,
            })),
          );
        }
      }

      return { conflict: false as const, revision: updated.revision };
    });

    if ("unauthorized" in result) {
      res.status(401).json({ error: "Device credentials changed. Restore or reauthenticate before retrying." });
      return;
    }

    if (result.conflict) {
      res.status(409).json({
        error: "Sync revision conflict. Fetch latest state before retrying.",
        currentRevision: result.revision,
      });
      return;
    }

    res.json({ ok: true, revision: result.revision, syncedAt: Date.now() });
  } catch (err) {
    logger.error({ err }, "Sync state update failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// 4. Atomic restore using hashed 128-bit recovery code — single conditional UPDATE guarantees exactly one concurrent restore succeeds
router.post("/sync/restore", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = restorePayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid 128-bit recovery code." });
    return;
  }

  try {
    const oldHash = hashCredential(parsed.data.recoveryCode);
    const newSecret = generateDeviceSecret();
    const newRecoveryCode = generateRecoveryCode();

    // Atomic conditional UPDATE matching the old recovery hash — eliminates concurrent restore race
    const [device] = await db
      .update(devicesTable)
      .set({
        secretHash: hashCredential(newSecret),
        recoveryCode: null,
        recoveryCodeHash: hashCredential(newRecoveryCode),
        updatedAt: new Date(),
      })
      .where(eq(devicesTable.recoveryCodeHash, oldHash))
      .returning();

    if (!device) {
      res.status(404).json({ error: "No synced backup found for that recovery code." });
      return;
    }

    const [targets, lots, events] = await Promise.all([
      db.select().from(priceAlertsTable).where(eq(priceAlertsTable.deviceId, device.deviceId)).orderBy(desc(priceAlertsTable.createdAt)),
      db.select().from(stackLotsTable).where(eq(stackLotsTable.deviceId, device.deviceId)).orderBy(desc(stackLotsTable.createdAt)),
      db.select().from(alertEventsTable).where(eq(alertEventsTable.deviceId, device.deviceId)).orderBy(desc(alertEventsTable.createdAt)).limit(50),
    ]);

    const stripPrefix = (id: string) =>
      id.startsWith(`${device.deviceId}:`) ? id.slice(device.deviceId.length + 1) : id;

    res.json({
      deviceId: device.deviceId,
      deviceSecret: newSecret,
      recoveryCode: newRecoveryCode,
      revision: device.revision,
      settings: {
        fiatCurrency: device.fiatCurrency,
        btcUnit: device.btcUnit,
        feeAlertEnabled: device.feeAlertEnabled,
        feeAlertThresholdSatVb: device.feeAlertThresholdSatVb,
      },
      targets: targets.map((t) => ({
        id: stripPrefix(t.id),
        targetPrice: t.targetPrice,
        direction: t.direction,
        strategy: t.strategy,
        note: t.note,
        enabled: t.enabled,
        triggeredAt: t.triggeredAt ?? undefined,
        createdAt: t.createdAt,
      })),
      lots: lots.map((l) => ({
        id: stripPrefix(l.id),
        label: l.label,
        utxoRef: l.utxoRef,
        dateIso: l.dateIso ?? undefined,
        btcAmount: l.btcAmount,
        buyPriceUsd: l.buyPriceUsd,
        source: l.source,
        dateLabel: l.dateLabel,
        createdAt: l.createdAt,
      })),
      events: events.map((e) => ({
        id: e.id,
        targetId: stripPrefix(e.targetId),
        strategy: e.strategy,
        targetPrice: e.targetPrice,
        triggeredPrice: e.triggeredPrice,
        direction: e.direction,
        note: e.note,
        timestamp: e.createdAt,
        read: true,
      })),
    });
  } catch (err) {
    logger.error({ err }, "Sync restore failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// 5. Permanently delete all server-synced device data
router.delete("/sync/device", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const device = await authenticateDevice(req);
  if (!device) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const [deleted] = await db
      .delete(devicesTable)
      .where(and(
        eq(devicesTable.deviceId, device.deviceId),
        eq(devicesTable.secretHash, device.secretHash!),
      ))
      .returning({ deviceId: devicesTable.deviceId });
    if (!deleted) {
      res.status(401).json({ error: "Device credentials changed. Nothing was deleted." });
      return;
    }
    res.json({ deleted: true, deletedAt: Date.now() });
  } catch (err) {
    logger.error({ err }, "Sync delete failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
