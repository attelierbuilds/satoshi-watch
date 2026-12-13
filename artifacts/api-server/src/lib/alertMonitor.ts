import crypto from "node:crypto";
import { and, eq, isNull, lte, or } from "drizzle-orm";
import { alertEventsTable, db, devicesTable, priceAlertsTable } from "@workspace/db";
import { logger } from "./logger";

const MONITOR_INTERVAL_MS = 30_000;
const FEE_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const PROVIDER_TIMEOUT_MS = 8_000;

interface MonitorStats {
  running: boolean;
  lastTickAt: number | null;
  lastSpotPrice: number | null;
  lastEconomyFee: number | null;
  alertsEvaluated: number;
  alertsTriggered: number;
  startedAt: number;
}

const stats: MonitorStats = {
  running: false,
  lastTickAt: null,
  lastSpotPrice: null,
  lastEconomyFee: null,
  alertsEvaluated: 0,
  alertsTriggered: 0,
  startedAt: Date.now(),
};
let timer: ReturnType<typeof setInterval> | null = null;
let ticking = false;

export function getMonitorStatus(): MonitorStats { return { ...stats }; }

export async function fetchLiveSpotAndFee(
  fetchImpl: typeof fetch = fetch,
  timeoutMs = PROVIDER_TIMEOUT_MS,
): Promise<{ spotPrice: number | null; economyFee: number | null }> {
  const [spotPrice, economyFee] = await Promise.all([
    (async (): Promise<number | null> => {
      try {
        const response = await fetchImpl("https://api.kraken.com/0/public/Ticker?pair=XBTUSD", {
          signal: AbortSignal.timeout(timeoutMs),
          headers: { Accept: "application/json", "User-Agent": "SatoshiWatch/1.0" },
        });
        if (!response.ok) return null;
        const json = await response.json() as { result?: { XXBTZUSD?: { c?: [string, string] } } };
        const value = Number.parseFloat(json.result?.XXBTZUSD?.c?.[0] ?? "0");
        return value > 0 ? value : null;
      } catch { return null; }
    })(),
    (async (): Promise<number | null> => {
      try {
        const response = await fetchImpl("https://mempool.space/api/v1/fees/recommended", {
          signal: AbortSignal.timeout(timeoutMs),
          headers: { Accept: "application/json", "User-Agent": "SatoshiWatch/1.0" },
        });
        if (!response.ok) return null;
        const json = await response.json() as { economyFee?: number; hourFee?: number };
        const value = json.economyFee ?? json.hourFee;
        return typeof value === "number" && value > 0 ? value : null;
      } catch { return null; }
    })(),
  ]);
  return { spotPrice, economyFee };
}

export async function runMonitorTick(
  provider: typeof fetchLiveSpotAndFee = fetchLiveSpotAndFee,
) {
  if (ticking) return;
  ticking = true;
  try {
    const { spotPrice, economyFee } = await provider();
    const now = Date.now();
    stats.lastTickAt = now;
    if (spotPrice !== null) stats.lastSpotPrice = spotPrice;
    if (economyFee !== null) stats.lastEconomyFee = economyFee;

    if (spotPrice !== null) {
      const enabledAlerts = await db.select().from(priceAlertsTable).where(and(
        eq(priceAlertsTable.enabled, true), isNull(priceAlertsTable.triggeredAt),
      ));
      stats.alertsEvaluated += enabledAlerts.length;
      const matching = enabledAlerts.filter((alert) =>
        (alert.direction === "above" && spotPrice >= alert.targetPrice) ||
        (alert.direction === "below" && spotPrice <= alert.targetPrice));
      await Promise.all(matching.map(async (alert) => {
        const claimed = await db.transaction(async (tx) => {
          const [row] = await tx.update(priceAlertsTable).set({ enabled: false, triggeredAt: now }).where(and(
            eq(priceAlertsTable.id, alert.id), eq(priceAlertsTable.enabled, true), isNull(priceAlertsTable.triggeredAt),
          )).returning({ id: priceAlertsTable.id });
          if (!row) return false;
          const eventId = `ev-${crypto.randomBytes(12).toString("hex")}`;
          await tx.insert(alertEventsTable).values({
            id: eventId, deviceId: alert.deviceId, targetId: alert.id, strategy: alert.strategy,
            targetPrice: alert.targetPrice, triggeredPrice: spotPrice, direction: alert.direction,
            note: alert.note, createdAt: now,
          });
          return true;
        });
        if (claimed) stats.alertsTriggered += 1;
      }));
    }

    if (economyFee !== null) {
      const cutoff = now - FEE_COOLDOWN_MS;
      const candidates = await db.select().from(devicesTable).where(and(
        eq(devicesTable.feeAlertEnabled, true),
        or(isNull(devicesTable.lastFeeAlertAt), lte(devicesTable.lastFeeAlertAt, cutoff)),
      ));
      const eligible = candidates.filter((device) => economyFee <= device.feeAlertThresholdSatVb);
      await Promise.all(eligible.map(async (device) => {
        const claimed = await db.transaction(async (tx) => {
          const [row] = await tx.update(devicesTable).set({ lastFeeAlertAt: now, updatedAt: new Date() }).where(and(
            eq(devicesTable.deviceId, device.deviceId),
            or(isNull(devicesTable.lastFeeAlertAt), lte(devicesTable.lastFeeAlertAt, cutoff)),
          )).returning({ deviceId: devicesTable.deviceId });
          if (!row) return false;
          const eventId = `fee-${crypto.randomBytes(12).toString("hex")}`;
          await tx.insert(alertEventsTable).values({
            id: eventId, deviceId: device.deviceId, targetId: "fee-window", strategy: "Fee Window",
            targetPrice: device.feeAlertThresholdSatVb, triggeredPrice: economyFee, direction: "below",
            note: `Economy fees dropped to ${economyFee} sat/vB`, createdAt: now,
          });
          return true;
        });
        if (claimed) stats.alertsTriggered += 1;
      }));
    }
  } catch (error) {
    logger.warn({ err: error }, "Alert monitor tick error");
  } finally {
    ticking = false;
  }
}

export function startAlertMonitor() {
  if (timer) return;
  stats.running = true;
  stats.startedAt = Date.now();
  setTimeout(() => { runMonitorTick().catch(() => {}); }, 5_000).unref();
  timer = setInterval(() => { runMonitorTick().catch(() => {}); }, MONITOR_INTERVAL_MS);
  timer.unref();
  logger.info("Web/desktop alert event monitor started");
}

export function stopAlertMonitor() {
  if (timer) clearInterval(timer);
  timer = null;
  stats.running = false;
}
