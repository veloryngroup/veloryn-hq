-- Veloryn Group - Stage G2 Genuine Database-Level Financial Transaction Atomicity & Consistency Triggers
PRAGMA foreign_keys = ON;

-- 1. Pre-Insert Validation Trigger on spend_reservations
-- Enforces all business rules and financial ceilings atomically at the database engine level.
-- If any constraint or ceiling is violated, RAISE(ABORT) terminates the statement and rolls back the entire batch transaction.
CREATE TRIGGER IF NOT EXISTS trg_spend_reservations_validate
BEFORE INSERT ON spend_reservations
FOR EACH ROW
BEGIN
  -- Verify allowance exists, matches business unit, and is active
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM allowances
      WHERE id = NEW.allowance_id
        AND business_unit_id = NEW.business_unit_id
        AND status = 'active'
    ) THEN RAISE(ABORT, 'ALLOWANCE_NOT_FOUND_OR_INACTIVE')
  END;

  -- Verify allowance call limits if configured
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM allowances
      WHERE id = NEW.allowance_id
        AND call_limit > 0
        AND call_count >= call_limit
    ) THEN RAISE(ABORT, 'ALLOWANCE_CALL_LIMIT_EXCEEDED')
  END;

  -- Verify per-call ceiling
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM allowances
      WHERE id = NEW.allowance_id
        AND NEW.buffered_cost_myr_sen > per_call_ceiling_myr_sen
    ) THEN RAISE(ABORT, 'PER_CALL_CEILING_EXCEEDED')
  END;

  -- Verify allowance total ceiling
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM allowances
      WHERE id = NEW.allowance_id
        AND (reserved_myr_sen + actual_myr_sen + NEW.buffered_cost_myr_sen) > total_ceiling_myr_sen
    ) THEN RAISE(ABORT, 'ALLOWANCE_CEILING_EXCEEDED')
  END;

  -- Verify linked approval is valid, approved, and not expired
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM allowances al
      JOIN approvals ap ON ap.id = al.approval_id
      WHERE al.id = NEW.allowance_id
        AND ap.status = 'approved'
        AND (ap.expires_at_utc IS NULL OR ap.expires_at_utc >= NEW.created_at_utc)
    ) THEN RAISE(ABORT, 'APPROVAL_INVALID_OR_EXPIRED')
  END;

  -- Verify global cumulative capital ceiling (RM200.00 / 20,000 sen)
  SELECT CASE
    WHEN NEW.buffered_cost_myr_sen > (
      MIN(20000, (SELECT COALESCE(SUM(amount_myr_sen), 0) FROM founder_capital))
      - (SELECT COALESCE(SUM(reserved_myr_sen), 0) FROM allowances)
      - (SELECT COALESCE(SUM(amount_myr_sen), 0) FROM ledger WHERE event_type = 'expense')
    ) THEN RAISE(ABORT, 'EXCEEDS_GLOBAL_CAPITAL_CEILING')
  END;
END;

-- 2. Post-Insert Balance Mutation Trigger on spend_reservations
-- Automatically and atomically updates allowance reserved balance and call count in the exact same transaction.
CREATE TRIGGER IF NOT EXISTS trg_spend_reservations_after_insert
AFTER INSERT ON spend_reservations
FOR EACH ROW
BEGIN
  UPDATE allowances
  SET reserved_myr_sen = reserved_myr_sen + NEW.buffered_cost_myr_sen,
      call_count = call_count + 1
  WHERE id = NEW.allowance_id;
END;
