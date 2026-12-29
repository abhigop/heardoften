-- One D1 database per product, separate from any team or demo workspace.
CREATE TABLE IF NOT EXISTS feedback (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  reference TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL CHECK (channel IN ('github', 'website', 'whatsapp', 'email')),
  external_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('idea', 'bug', 'praise', 'other')),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 4000),
  contact TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','reviewing','planned','closed','spam')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(channel,external_id)
);
CREATE TABLE IF NOT EXISTS bridge_health (
  channel TEXT PRIMARY KEY,
  last_seen INTEGER NOT NULL,
  connected INTEGER NOT NULL CHECK(connected IN (0,1))
);
CREATE TABLE IF NOT EXISTS feedback_limits (
  bucket TEXT PRIMARY KEY,
  expires INTEGER NOT NULL,
  requests INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS limits_expiry ON feedback_limits(expires);
