-- Web/desktop-only alert scope: remove retired push-delivery artifacts without changing applied migrations.
DROP TABLE IF EXISTS sentinel_alert_deliveries;
ALTER TABLE sentinel_devices DROP COLUMN IF EXISTS push_token;
ALTER TABLE sentinel_alert_events DROP COLUMN IF EXISTS delivered_via_push;
