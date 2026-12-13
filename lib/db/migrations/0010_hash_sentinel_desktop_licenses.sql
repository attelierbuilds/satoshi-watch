-- NEW-2 + F14 + NEW-1:
-- 1. Add delivered_at to sentinel_desktop_licenses so first-time buyers on /stripe/success
--    always receive their key even when Stripe's webhook arrives before the redirect.
-- 2. Scrub any plaintext SW-PRO-... keys in sentinel_desktop_licenses that already have a hash.
ALTER TABLE sentinel_desktop_licenses
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;

UPDATE sentinel_desktop_licenses
SET license_key = 'hash:' || substr(license_key_hash, 1, 24)
WHERE license_key_hash IS NOT NULL
  AND license_key LIKE 'SW-PRO-%';
