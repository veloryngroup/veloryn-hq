-- Veloryn Group - Stage G2 Durable Controls, Sessions, Nonces, and Reservations
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS emergency_controls (
  id TEXT PRIMARY KEY CHECK(id = 'singleton'),
  kill_switch_active INTEGER NOT NULL DEFAULT 0,
  pause_paid_active INTEGER NOT NULL DEFAULT 0,
  pause_publishing_active INTEGER NOT NULL DEFAULT 0,
  engaged_by TEXT,
  engaged_at_utc TEXT,
  reason TEXT,
  updated_at_utc TEXT NOT NULL
);

INSERT OR IGNORE INTO emergency_controls (id, kill_switch_active, pause_paid_active, pause_publishing_active, updated_at_utc)
VALUES ('singleton', 0, 0, 0, '2026-11-28T00:00:00Z');

CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  expires_at_utc TEXT NOT NULL,
  used_at_utc TEXT,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS revoked_sessions (
  token_sig TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  revoked_at_utc TEXT NOT NULL,
  expires_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS spend_reservations (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  allowance_id TEXT NOT NULL REFERENCES allowances(id),
  raw_cost_myr_sen INTEGER NOT NULL CHECK(raw_cost_myr_sen > 0),
  buffered_cost_myr_sen INTEGER NOT NULL CHECK(buffered_cost_myr_sen > 0),
  fx_rate_applied TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('reserved', 'settled', 'released')),
  actor_id TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  settled_at_utc TEXT
);

CREATE INDEX IF NOT EXISTS idx_nonces_expiry ON auth_nonces(expires_at_utc);
CREATE INDEX IF NOT EXISTS idx_revoked_expiry ON revoked_sessions(expires_at_utc);
CREATE INDEX IF NOT EXISTS idx_res_unit ON spend_reservations(business_unit_id, status);
