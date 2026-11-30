-- Veloryn Group - Stage G3 AI Daily Quotas & Official Model Rates
PRAGMA foreign_keys = ON;

-- 1. Daily AI Quota Management (10,000 Free Neurons / Day Limit & Concurrency Cap)
CREATE TABLE IF NOT EXISTS daily_ai_quotas (
  date_utc TEXT PRIMARY KEY,
  neurons_consumed INTEGER NOT NULL DEFAULT 0,
  requests_count INTEGER NOT NULL DEFAULT 0,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  neuron_ceiling INTEGER NOT NULL DEFAULT 10000,
  active_inferences INTEGER NOT NULL DEFAULT 0,
  updated_at_utc TEXT NOT NULL
);

-- 2. Add columns to agent_metrics if not already present
ALTER TABLE agent_metrics ADD COLUMN total_neurons_consumed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_metrics ADD COLUMN is_measured INTEGER NOT NULL DEFAULT 0;

-- 3. Add columns to task_deliverables if not already present
ALTER TABLE task_deliverables ADD COLUMN model_used TEXT NOT NULL DEFAULT '@cf/meta/llama-3.1-8b-instruct';
ALTER TABLE task_deliverables ADD COLUMN provider_used TEXT NOT NULL DEFAULT 'cloudflare_workers_ai';
ALTER TABLE task_deliverables ADD COLUMN neurons_consumed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_deliverables ADD COLUMN is_measured INTEGER NOT NULL DEFAULT 0;

-- 4. Add columns to meeting_transcripts if not already present
ALTER TABLE meeting_transcripts ADD COLUMN model_used TEXT NOT NULL DEFAULT '@cf/meta/llama-3.1-8b-instruct';
ALTER TABLE meeting_transcripts ADD COLUMN is_measured INTEGER NOT NULL DEFAULT 0;

-- 5. Seed Official Free-Tier Model Catalog
INSERT OR IGNORE INTO models (id, provider_id, exact_api_model, version, modality_json, feature_json, cost_snapshot_json, policy_snapshot_json, allowed_for_production, last_checked_at_utc)
VALUES 
  ('cf-llama-3.1-8b', 'cloudflare_workers_ai', '@cf/meta/llama-3.1-8b-instruct', '3.1', '["text"]', '["free_tier", "reasoning", "general", "128k_context"]', '{"cost_per_million_sen": 0}', '{"tier": "free", "max_tokens": 2048, "input_neurons_per_m": 25608, "output_neurons_per_m": 75147}', 1, '2026-11-30T00:00:00Z'),
  ('cf-llama-3.2-3b', 'cloudflare_workers_ai', '@cf/meta/llama-3.2-3b-instruct', '3.2', '["text"]', '["free_tier", "fast", "low_neuron"]', '{"cost_per_million_sen": 0}', '{"tier": "free", "max_tokens": 2048, "input_neurons_per_m": 7500, "output_neurons_per_m": 22000}', 1, '2026-11-30T00:00:00Z'),
  ('cf-mistral-7b', 'cloudflare_workers_ai', '@cf/mistral/mistral-7b-instruct-v0.2', '0.2', '["text"]', '["free_tier", "creative", "scripts"]', '{"cost_per_million_sen": 0}', '{"tier": "free", "max_tokens": 2048, "input_neurons_per_m": 22000, "output_neurons_per_m": 66000}', 1, '2026-11-30T00:00:00Z'),
  ('cf-qwen-1.5-7b', 'cloudflare_workers_ai', '@cf/qwen/qwen1.5-7b-chat', '1.5', '["text"]', '["free_tier", "multilingual", "creative"]', '{"cost_per_million_sen": 0}', '{"tier": "free", "max_tokens": 2048, "input_neurons_per_m": 22000, "output_neurons_per_m": 66000}', 1, '2026-11-30T00:00:00Z');
