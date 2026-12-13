-- Durable at-least-once push jobs with crash-recovery leases and Expo receipts.
CREATE TABLE IF NOT EXISTS sentinel_alert_deliveries (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE REFERENCES sentinel_alert_events(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES sentinel_devices(device_id) ON DELETE CASCADE,
  push_token TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at BIGINT NOT NULL,
  lease_expires_at BIGINT,
  ticket_id TEXT UNIQUE,
  last_error TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alert_deliveries_claim
  ON sentinel_alert_deliveries(status, available_at, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_receipts
  ON sentinel_alert_deliveries(status, updated_at)
  WHERE ticket_id IS NOT NULL;
