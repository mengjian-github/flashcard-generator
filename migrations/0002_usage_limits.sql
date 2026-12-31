-- Flashcard Generator: server-side monthly usage metering (one row per visitor per month)
-- and idempotent claim keys. No note, PDF or card text is stored.

CREATE TABLE IF NOT EXISTS usage_limits (
  visitor_id TEXT NOT NULL,
  period_start TEXT NOT NULL,
  usage_count INTEGER NOT NULL DEFAULT 0,
  decks_count INTEGER NOT NULL DEFAULT 0,
  chars_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  PRIMARY KEY (visitor_id, period_start)
);

CREATE TABLE IF NOT EXISTS fc_claims (
  visitor_id TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (visitor_id, idem_key)
);
