-- Veloryn Group - Stage G4.5 Finance State Reconciliation
-- Forward-only migration reconciling previously simulated/test reservations on ALW-TEST-001
-- using the normal reservation lifecycle without deleting or rewriting historical records.
PRAGMA foreign_keys = ON;

-- 1. Ensure future reservation releases/settlements automatically decrement allowances.reserved_myr_sen
CREATE TRIGGER IF NOT EXISTS trg_spend_reservations_after_release
AFTER UPDATE ON spend_reservations
FOR EACH ROW
WHEN OLD.status = 'reserved' AND NEW.status IN ('released', 'settled')
BEGIN
  UPDATE allowances
  SET reserved_myr_sen = MAX(0, reserved_myr_sen - OLD.buffered_cost_myr_sen)
  WHERE id = OLD.allowance_id;
END;

-- 2. Transition any remaining simulated/test reservations on ALW-TEST-001 to 'released'
--    preserving all historical spend_reservations, ledger, and event_log rows intact.
UPDATE spend_reservations
SET status = 'released',
    settled_at_utc = COALESCE(settled_at_utc, '2026-12-03T15:35:00Z')
WHERE allowance_id = 'ALW-TEST-001'
  AND status = 'reserved';

-- 3. Reconcile ALW-TEST-001 reserved_myr_sen to the true sum of active ('reserved') reservations (0)
UPDATE allowances
SET reserved_myr_sen = COALESCE(
  (SELECT SUM(buffered_cost_myr_sen) FROM spend_reservations WHERE allowance_id = 'ALW-TEST-001' AND status = 'reserved'),
  0
)
WHERE id = 'ALW-TEST-001';
