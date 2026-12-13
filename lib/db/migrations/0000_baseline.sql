-- Fresh-install baseline. Later migrations remain idempotent for existing deployments.
CREATE TABLE IF NOT EXISTS sentinel_devices (
  device_id TEXT PRIMARY KEY,
  secret_hash TEXT,
  recovery_code TEXT UNIQUE,
  recovery_code_hash TEXT UNIQUE,
  revision INTEGER NOT NULL DEFAULT 1,
  push_token TEXT,
  fiat_currency TEXT NOT NULL DEFAULT 'USD',
  btc_unit TEXT NOT NULL DEFAULT 'BTC',
  fee_alert_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  fee_alert_threshold_sat_vb DOUBLE PRECISION NOT NULL DEFAULT 5,
  last_fee_alert_at BIGINT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sentinel_price_alerts (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES sentinel_devices(device_id) ON DELETE CASCADE,
  target_price DOUBLE PRECISION NOT NULL,
  direction TEXT NOT NULL,
  strategy TEXT NOT NULL DEFAULT 'Buy Dip',
  note TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  triggered_at BIGINT,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_price_alerts_device ON sentinel_price_alerts(device_id);

CREATE TABLE IF NOT EXISTS sentinel_stack_lots (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES sentinel_devices(device_id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  utxo_ref TEXT NOT NULL DEFAULT '',
  date_iso TEXT,
  btc_amount DOUBLE PRECISION NOT NULL,
  buy_price_usd DOUBLE PRECISION NOT NULL,
  source TEXT NOT NULL DEFAULT 'UTXO',
  date_label TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stack_lots_device ON sentinel_stack_lots(device_id);

CREATE TABLE IF NOT EXISTS sentinel_alert_events (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES sentinel_devices(device_id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  strategy TEXT NOT NULL,
  target_price DOUBLE PRECISION NOT NULL,
  triggered_price DOUBLE PRECISION NOT NULL,
  direction TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  delivered_via_push BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alert_events_device ON sentinel_alert_events(device_id);

CREATE TABLE IF NOT EXISTS sentinel_desktop_licenses (
  license_key TEXT PRIMARY KEY,
  device_id TEXT,
  email TEXT,
  stripe_session_id TEXT NOT NULL UNIQUE,
  stripe_customer_id TEXT,
  stripe_payment_intent_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  revoked_at TIMESTAMP,
  amount_paid_cents BIGINT NOT NULL DEFAULT 0,
  download_count BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_desktop_licenses_device ON sentinel_desktop_licenses(device_id);
CREATE INDEX IF NOT EXISTS idx_desktop_licenses_pi ON sentinel_desktop_licenses(stripe_payment_intent_id);

CREATE TABLE IF NOT EXISTS sentinel_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 1,
  reset_at BIGINT NOT NULL
);
