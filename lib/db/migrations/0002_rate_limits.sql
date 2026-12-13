-- Versioned migration 0002: Shared PostgreSQL rate-limiting table for multi-replica Autoscale
CREATE TABLE IF NOT EXISTS sentinel_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 1,
  reset_at BIGINT NOT NULL
);
