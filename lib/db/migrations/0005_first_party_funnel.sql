-- First-party, session-scoped product funnel events; no IP address or license credential storage.
CREATE TABLE IF NOT EXISTS sentinel_funnel_events (
  id TEXT PRIMARY KEY,
  event_name TEXT NOT NULL,
  session_id TEXT NOT NULL,
  surface TEXT NOT NULL,
  platform TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_funnel_events_created ON sentinel_funnel_events(created_at);
CREATE INDEX IF NOT EXISTS idx_funnel_events_name_created ON sentinel_funnel_events(event_name, created_at);
