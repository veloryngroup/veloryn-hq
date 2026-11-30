-- Veloryn Group - Stage G3 Add Model & Quota Telemetry Columns
PRAGMA foreign_keys = ON;

-- 1. Add columns to task_deliverables
ALTER TABLE task_deliverables ADD COLUMN model_used TEXT NOT NULL DEFAULT '@cf/meta/llama-3.1-8b-instruct';
ALTER TABLE task_deliverables ADD COLUMN provider_used TEXT NOT NULL DEFAULT 'cloudflare_workers_ai';
ALTER TABLE task_deliverables ADD COLUMN neurons_consumed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_deliverables ADD COLUMN is_measured INTEGER NOT NULL DEFAULT 0;

-- 2. Add columns to meeting_transcripts
ALTER TABLE meeting_transcripts ADD COLUMN model_used TEXT NOT NULL DEFAULT '@cf/meta/llama-3.1-8b-instruct';
ALTER TABLE meeting_transcripts ADD COLUMN is_measured INTEGER NOT NULL DEFAULT 0;

-- 3. Add columns to agent_metrics
ALTER TABLE agent_metrics ADD COLUMN total_neurons_consumed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_metrics ADD COLUMN is_measured INTEGER NOT NULL DEFAULT 0;
