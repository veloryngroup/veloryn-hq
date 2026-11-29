-- Veloryn Group - Stage G2 Transactional Integrity, Event Chain Concurrency, and Job Leases
PRAGMA foreign_keys = ON;

-- 1. Database-Level Event Digest Chain Concurrency Protection
-- Enforces linear hash chain integrity at the database level: no two events can ever share the same previous_digest
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_log_prev_digest 
ON event_log(previous_digest) 
WHERE previous_digest IS NOT NULL;

-- 2. Durable Job Lease Tracking for Atomic Background Queue Processing
ALTER TABLE jobs ADD COLUMN lease_expires_at_utc TEXT;

-- 3. Separation of Simulation/Mock Allowances from Real Financial Authorizations
ALTER TABLE allowances ADD COLUMN is_simulation INTEGER NOT NULL DEFAULT 0;

-- Mark baseline seeded mock allowances as simulated
UPDATE allowances SET is_simulation = 1 WHERE provider_id = 'gateway_mock';
