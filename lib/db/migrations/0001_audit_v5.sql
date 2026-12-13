-- Versioned migration 0001: Satoshi Watch v5 audit hardening
ALTER TABLE sentinel_devices
  ALTER COLUMN recovery_code DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS recovery_code_hash TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;

ALTER TABLE sentinel_desktop_licenses
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT;

CREATE INDEX IF NOT EXISTS idx_desktop_licenses_pi
  ON sentinel_desktop_licenses (stripe_payment_intent_id);
