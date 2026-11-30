-- Veloryn Group - Stage G3 AI Daily Quota & Concurrency Database Triggers
PRAGMA foreign_keys = ON;

-- 1. Pre-Insert Validation Trigger
-- Enforces free-tier neuron ceiling and concurrency limit at the database engine level.
-- If any limit is exceeded, RAISE(ABORT) terminates the insert and rolls back the transaction.
CREATE TRIGGER IF NOT EXISTS trg_ai_inf_res_validate
BEFORE INSERT ON ai_inference_reservations
FOR EACH ROW
WHEN NEW.status = 'reserved'
BEGIN
  -- Verify concurrency ceiling (< 3 active inferences)
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM daily_ai_quotas
      WHERE date_utc = NEW.date_utc AND active_inferences >= 3
    ) THEN RAISE(ABORT, 'CONCURRENCY_LIMIT_REACHED: Maximum 3 concurrent free-tier inferences allowed.')
  END;

  -- Verify daily neuron ceiling (10,000 free neurons / day)
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM daily_ai_quotas
      WHERE date_utc = NEW.date_utc AND (neurons_consumed + NEW.reserved_neurons) > neuron_ceiling
    ) THEN RAISE(ABORT, 'FREE_QUOTA_EXHAUSTED: Daily 10,000 Neurons free quota exceeded.')
  END;
END;

-- 2. Post-Insert Quota Mutation Trigger
-- Atomically increments active_inferences and reserved neurons_consumed in the exact same transaction.
CREATE TRIGGER IF NOT EXISTS trg_ai_inf_res_after_insert
AFTER INSERT ON ai_inference_reservations
FOR EACH ROW
WHEN NEW.status = 'reserved'
BEGIN
  UPDATE daily_ai_quotas
  SET active_inferences = active_inferences + 1,
      neurons_consumed = neurons_consumed + NEW.reserved_neurons,
      updated_at_utc = NEW.created_at_utc
  WHERE date_utc = NEW.date_utc;
END;

-- 3. Post-Reconcile Quota Mutation Trigger
-- Atomically decrements active_inferences and adjusts neurons_consumed to actual measured neurons.
CREATE TRIGGER IF NOT EXISTS trg_ai_inf_res_after_reconcile
AFTER UPDATE OF status ON ai_inference_reservations
FOR EACH ROW
WHEN OLD.status = 'reserved' AND NEW.status = 'reconciled'
BEGIN
  UPDATE daily_ai_quotas
  SET active_inferences = MAX(0, active_inferences - 1),
      neurons_consumed = MAX(0, neurons_consumed - OLD.reserved_neurons + NEW.actual_neurons),
      prompt_tokens = prompt_tokens + NEW.prompt_tokens,
      completion_tokens = completion_tokens + NEW.completion_tokens,
      requests_count = requests_count + 1,
      updated_at_utc = NEW.updated_at_utc
  WHERE date_utc = NEW.date_utc;
END;

-- 4. Post-Release Quota Mutation Trigger
-- Atomically decrements active_inferences and refunds neurons if applicable.
CREATE TRIGGER IF NOT EXISTS trg_ai_inf_res_after_release
AFTER UPDATE OF status ON ai_inference_reservations
FOR EACH ROW
WHEN OLD.status = 'reserved' AND NEW.status = 'released'
BEGIN
  UPDATE daily_ai_quotas
  SET active_inferences = MAX(0, active_inferences - 1),
      neurons_consumed = MAX(0, neurons_consumed - (OLD.reserved_neurons - NEW.actual_neurons)),
      updated_at_utc = NEW.updated_at_utc
  WHERE date_utc = NEW.date_utc;
END;

-- 5. Post-Abandon Quota Mutation Trigger
-- Atomically decrements active_inferences for abandoned reservations.
CREATE TRIGGER IF NOT EXISTS trg_ai_inf_res_after_abandon
AFTER UPDATE OF status ON ai_inference_reservations
FOR EACH ROW
WHEN OLD.status = 'reserved' AND NEW.status = 'abandoned'
BEGIN
  UPDATE daily_ai_quotas
  SET active_inferences = MAX(0, active_inferences - 1),
      updated_at_utc = NEW.updated_at_utc
  WHERE date_utc = NEW.date_utc;
END;
