-- Flashcard Generator: site-owned D1 tables (contact, events, usage, orders, subscriptions).

CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  message TEXT NOT NULL,
  path TEXT,
  user_agent TEXT
);

CREATE TABLE IF NOT EXISTS shipsite_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  name TEXT NOT NULL,
  path TEXT,
  sid TEXT,
  attempt_id TEXT,
  props TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_name_created ON shipsite_events (name, created_at);

CREATE TABLE IF NOT EXISTS fc_visitors (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'free',
  stripe_customer_id TEXT,
  email TEXT
);

CREATE TABLE IF NOT EXISTS fc_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  kind TEXT NOT NULL,
  pages INTEGER NOT NULL DEFAULT 0,
  characters INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_usage_visitor_created ON fc_usage (visitor_id, created_at);

CREATE TABLE IF NOT EXISTS fc_orders (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  visitor_id TEXT,
  project TEXT,
  tier TEXT NOT NULL,
  period TEXT NOT NULL,
  amount_usd REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  provider TEXT NOT NULL DEFAULT 'stripe',
  mode TEXT NOT NULL DEFAULT 'test',
  provider_session_id TEXT,
  provider_subscription_id TEXT,
  provider_customer_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  email TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_session ON fc_orders (provider, mode, provider_session_id);

CREATE TABLE IF NOT EXISTS fc_subscriptions (
  id TEXT PRIMARY KEY,
  visitor_id TEXT,
  email TEXT,
  provider TEXT NOT NULL DEFAULT 'stripe',
  mode TEXT NOT NULL DEFAULT 'test',
  provider_subscription_id TEXT NOT NULL,
  provider_customer_id TEXT,
  tier TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  current_period_end TEXT,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_subs_provider ON fc_subscriptions (provider, mode, provider_subscription_id);

CREATE TABLE IF NOT EXISTS fc_webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  mode TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL
);
