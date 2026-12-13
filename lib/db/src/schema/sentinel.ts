import {
  pgTable,
  text,
  doublePrecision,
  boolean,
  integer,
  bigint,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

export const devicesTable = pgTable("sentinel_devices", {
  deviceId: text("device_id").primaryKey(),
  secretHash: text("secret_hash"),
  recoveryCode: text("recovery_code").unique(),
  recoveryCodeHash: text("recovery_code_hash").unique(),
  revision: integer("revision").notNull().default(1),
  fiatCurrency: text("fiat_currency").notNull().default("USD"),
  btcUnit: text("btc_unit").notNull().default("BTC"),
  feeAlertEnabled: boolean("fee_alert_enabled").notNull().default(true),
  feeAlertThresholdSatVb: doublePrecision("fee_alert_threshold_sat_vb")
    .notNull()
    .default(5),
  lastFeeAlertAt: bigint("last_fee_alert_at", { mode: "number" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const priceAlertsTable = pgTable(
  "sentinel_price_alerts",
  {
    id: text("id").primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devicesTable.deviceId, { onDelete: "cascade" }),
    targetPrice: doublePrecision("target_price").notNull(),
    direction: text("direction").notNull(), // "above" | "below"
    strategy: text("strategy").notNull().default("Buy Dip"),
    note: text("note").notNull().default(""),
    enabled: boolean("enabled").notNull().default(true),
    triggeredAt: bigint("triggered_at", { mode: "number" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_price_alerts_device").on(t.deviceId)],
);

export const stackLotsTable = pgTable(
  "sentinel_stack_lots",
  {
    id: text("id").primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devicesTable.deviceId, { onDelete: "cascade" }),
    label: text("label").notNull().default(""),
    utxoRef: text("utxo_ref").notNull().default(""),
    dateIso: text("date_iso"),
    btcAmount: doublePrecision("btc_amount").notNull(),
    buyPriceUsd: doublePrecision("buy_price_usd").notNull(),
    source: text("source").notNull().default("UTXO"),
    dateLabel: text("date_label").notNull().default(""),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_stack_lots_device").on(t.deviceId)],
);

export const alertEventsTable = pgTable(
  "sentinel_alert_events",
  {
    id: text("id").primaryKey(),
    deviceId: text("device_id")
      .notNull()
      .references(() => devicesTable.deviceId, { onDelete: "cascade" }),
    targetId: text("target_id").notNull(),
    strategy: text("strategy").notNull(),
    targetPrice: doublePrecision("target_price").notNull(),
    triggeredPrice: doublePrecision("triggered_price").notNull(),
    direction: text("direction").notNull(),
    note: text("note").notNull().default(""),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_alert_events_device").on(t.deviceId)],
);

export const desktopLicensesTable = pgTable(
  "sentinel_desktop_licenses",
  {
    licenseKey: text("license_key").primaryKey(),
    licenseKeyHash: text("license_key_hash").unique(),
    deviceId: text("device_id"),
    email: text("email"),
    stripeSessionId: text("stripe_session_id").notNull().unique(),
    stripeCustomerId: text("stripe_customer_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    status: text("status").notNull().default("active"), // "active" | "revoked"
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    amountPaidCents: bigint("amount_paid_cents", { mode: "number" }).notNull().default(0),
    downloadCount: bigint("download_count", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_desktop_licenses_device").on(t.deviceId),
    index("idx_desktop_licenses_pi").on(t.stripePaymentIntentId),
  ],
);

export const rateLimitsTable = pgTable("sentinel_rate_limits", {
  bucketKey: text("bucket_key").primaryKey(),
  count: integer("count").notNull().default(1),
  resetAt: bigint("reset_at", { mode: "number" }).notNull(),
});

export const funnelEventsTable = pgTable("sentinel_funnel_events", {
  id: text("id").primaryKey(),
  eventName: text("event_name").notNull(),
  sessionId: text("session_id").notNull(),
  surface: text("surface").notNull(),
  platform: text("platform"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type SentinelDevice = typeof devicesTable.$inferSelect;
export type SentinelPriceAlert = typeof priceAlertsTable.$inferSelect;
export type SentinelStackLot = typeof stackLotsTable.$inferSelect;
export type SentinelAlertEvent = typeof alertEventsTable.$inferSelect;
export type SentinelDesktopLicense = typeof desktopLicensesTable.$inferSelect;
