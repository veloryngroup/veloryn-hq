-- Veloryn Group - Stage G3 AI Workforce & Intelligence Schema
-- Persists agent episodic memory, task deliverables, meeting transcripts, metrics, and free-tier models.
PRAGMA foreign_keys = ON;

-- 1. Agent Memory & Knowledge Management
CREATE TABLE IF NOT EXISTS agent_memories (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  memory_type TEXT NOT NULL CHECK(memory_type IN ('episodic', 'semantic', 'fact', 'sop')),
  task_id TEXT REFERENCES tasks(id),
  context_topic TEXT NOT NULL,
  content TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 1.0,
  evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memories_agent ON agent_memories(agent_id, memory_type);
CREATE INDEX IF NOT EXISTS idx_memories_topic ON agent_memories(context_topic);

-- 2. Agent Metrics & Token/Quota Usage Tracking
CREATE TABLE IF NOT EXISTS agent_metrics (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL UNIQUE REFERENCES agents(id),
  total_tasks_completed INTEGER NOT NULL DEFAULT 0,
  total_turns_taken INTEGER NOT NULL DEFAULT 0,
  total_prompt_tokens INTEGER NOT NULL DEFAULT 0,
  total_completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_cost_myr_sen INTEGER NOT NULL DEFAULT 0,
  last_active_at_utc TEXT,
  error_count INTEGER NOT NULL DEFAULT 0,
  updated_at_utc TEXT NOT NULL
);

-- 3. Genuine Task Deliverables (Structured Artifacts with SHA-256 Digest)
CREATE TABLE IF NOT EXISTS task_deliverables (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  agent_id TEXT NOT NULL REFERENCES agents(id),
  deliverable_type TEXT NOT NULL CHECK(deliverable_type IN ('report', 'story_script', 'fact_sheet', 'shot_manifest', 'product_dossier', 'financial_forecast', 'audit_memo', 'decision_proposal')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  data_json TEXT NOT NULL,
  evidence_sources_json TEXT NOT NULL DEFAULT '[]',
  sha256_digest TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_deliverables_task ON task_deliverables(task_id);

-- 4. Multi-Turn Meeting Transcripts & Action Items
CREATE TABLE IF NOT EXISTS meeting_transcripts (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id),
  turn_number INTEGER NOT NULL,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  speech TEXT NOT NULL,
  structured_action_json TEXT,
  token_count INTEGER NOT NULL DEFAULT 0,
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transcripts_meeting ON meeting_transcripts(meeting_id, turn_number);

-- 5. Free-Tier Model Catalog Registration
INSERT OR IGNORE INTO models (id, provider_id, exact_api_model, version, modality_json, feature_json, cost_snapshot_json, policy_snapshot_json, allowed_for_production, last_checked_at_utc)
VALUES 
  ('local-deterministic', 'veloryn_local', 'veloryn-rule-engine-v1', '1.0', '["text"]', '["zero_cost", "deterministic", "offline"]', '{"cost_per_million_sen": 0}', '{"tier": "free", "fail_closed": true}', 1, '2026-11-28T00:00:00Z'),
  ('cf-llama-3-8b', 'cloudflare_free', '@cf/meta/llama-3-8b-instruct', '1.0', '["text"]', '["free_tier", "reasoning", "general"]', '{"cost_per_million_sen": 0}', '{"tier": "free", "max_tokens": 2048}', 1, '2026-11-28T00:00:00Z'),
  ('cf-mistral-7b', 'cloudflare_free', '@cf/mistral/mistral-7b-instruct-v0.1', '1.0', '["text"]', '["free_tier", "analytical", "fast"]', '{"cost_per_million_sen": 0}', '{"tier": "free", "max_tokens": 2048}', 1, '2026-11-28T00:00:00Z'),
  ('cf-qwen-1.5-7b', 'cloudflare_free', '@cf/qwen/qwen1.5-7b-chat', '1.0', '["text"]', '["free_tier", "multilingual", "creative"]', '{"cost_per_million_sen": 0}', '{"tier": "free", "max_tokens": 2048}', 1, '2026-11-28T00:00:00Z'),
  ('gemini-1.5-flash-free', 'google_free', 'gemini-1.5-flash', '1.5', '["text", "multimodal"]', '["free_tier", "large_context", "fast"]', '{"cost_per_million_sen": 0}', '{"tier": "free", "rpm_limit": 15}', 1, '2026-11-28T00:00:00Z');

-- 6. Initialize Metrics for All 15 Workforce Agents
INSERT OR IGNORE INTO agent_metrics (id, agent_id, total_tasks_completed, total_turns_taken, total_prompt_tokens, total_completion_tokens, total_cost_myr_sen, last_active_at_utc, error_count, updated_at_utc)
SELECT 
  'MTR-' || id,
  id,
  0,
  0,
  0,
  0,
  0,
  '2026-11-28T00:00:00Z',
  0,
  '2026-11-28T00:00:00Z'
FROM agents;

-- 7. Seed Initial Baseline SOP Memories for Key Roles
INSERT OR IGNORE INTO agent_memories (id, agent_id, memory_type, context_topic, content, confidence, evidence_refs_json, created_at_utc)
VALUES
  ('MEM-COO-001', 'AG-COO-001', 'sop', 'operations_governance', 'Coordinate all cross-department dependencies. Never fake staff progress. Maximum 8 turns per meeting with mandatory action summary.', 1.0, '["05_Workforce/01_Org_Roster_and_RACI.md"]', '2026-11-28T00:00:00Z'),
  ('MEM-STRAT-001', 'AG-STRAT-001', 'sop', 'trend_analysis', 'Trend proposals must be grounded in verified public signals with source URLs, dates, and saturation risk assessments.', 1.0, '["05_Workforce/03_Agent_Prompts_and_Personas.md"]', '2026-11-28T00:00:00Z'),
  ('MEM-CREAT-001', 'AG-CREAT-001', 'sop', 'story_scripting', 'Produce original beats and shot specs. Separate historical dramas into documented vs fictional labels.', 1.0, '["05_Workforce/03_Agent_Prompts_and_Personas.md"]', '2026-11-28T00:00:00Z'),
  ('MEM-HIST-001', 'AG-HIST-001', 'sop', 'historical_integrity', 'Verify all dates, locations, and names against verified archives. Explicitly label fictional adaptations.', 1.0, '["05_Workforce/03_Agent_Prompts_and_Personas.md"]', '2026-11-28T00:00:00Z'),
  ('MEM-FIN-001', 'AG-FIN-001', 'sop', 'budget_controls', 'Enforce strict RM0 external spend ceiling. Deterministic arithmetic only. 70/90/100 threshold alerts.', 1.0, '["05_Workforce/03_Agent_Prompts_and_Personas.md"]', '2026-11-28T00:00:00Z'),
  ('MEM-QA-001', 'AG-QA-001', 'sop', 'compliance_gating', 'Independent verification of rights, claims, visual continuity, and disclosure labels. Never self-certify own work.', 1.0, '["05_Workforce/01_Org_Roster_and_RACI.md"]', '2026-11-28T00:00:00Z'),
  ('MEM-AUD-001', 'AG-AUD-001', 'sop', 'internal_audit', 'Read-only verification of immutable SHA-256 event chains, approvals, and financial logs. Zero edit permissions.', 1.0, '["05_Workforce/01_Org_Roster_and_RACI.md"]', '2026-11-28T00:00:00Z');
