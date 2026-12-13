-- F14: Ensure zero plaintext SW-PRO-... keys remain in desktop_licenses
-- Any row that already has a keyed HMAC-SHA256 license_key_hash gets an opaque non-usable record ID.
DO $$
BEGIN
  IF to_regclass('public.desktop_licenses') IS NOT NULL THEN
    UPDATE desktop_licenses
    SET license_key = 'hash:' || substr(license_key_hash, 1, 24)
    WHERE license_key_hash IS NOT NULL
      AND license_key LIKE 'SW-PRO-%';
  END IF;
END $$;
