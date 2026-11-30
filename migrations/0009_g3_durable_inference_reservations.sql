-- Veloryn Group - Stage G3 Durable Inference Reservations & Atomic Reconciliation
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ai_inference_reservations (
  id TEXT PRIMARY KEY,
  date_utc TEXT NOT NULL,
  model_id TEXT NOT NULL,
  reserved_neurons INTEGER NOT NULL CHECK(reserved_neurons >= 0),
  actual_neurons INTEGER NOT NULL DEFAULT 0 CHECK(actual_neurons >= 0),
  prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK(prompt_tokens >= 0),
  completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK(completion_tokens >= 0),
  status TEXT NOT NULL CHECK(status IN ('reserved', 'reconciled', 'released', 'failed', 'abandoned')),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_inf_res_status ON ai_inference_reservations(status, created_at_utc);
CREATE INDEX IF NOT EXISTS idx_ai_inf_res_date ON ai_inference_reservations(date_utc);
