-- Compatibility hardening for databases created before versioned migrations.
ALTER TABLE IF EXISTS sentinel_devices
  ADD COLUMN IF NOT EXISTS secret_hash TEXT,
  ADD COLUMN IF NOT EXISTS recovery_code_hash TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;

ALTER TABLE IF EXISTS sentinel_desktop_licenses
  ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS download_count BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_desktop_licenses_pi
  ON sentinel_desktop_licenses(stripe_payment_intent_id);
