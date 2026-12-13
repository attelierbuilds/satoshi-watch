ALTER TABLE sentinel_desktop_licenses
  ADD COLUMN IF NOT EXISTS license_key_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_desktop_licenses_key_hash
  ON sentinel_desktop_licenses (license_key_hash)
  WHERE license_key_hash IS NOT NULL;

ALTER TABLE sentinel_desktop_licenses
  ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC',
  ALTER COLUMN revoked_at TYPE TIMESTAMPTZ USING revoked_at AT TIME ZONE 'UTC';
