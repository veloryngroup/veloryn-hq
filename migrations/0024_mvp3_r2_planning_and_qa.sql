-- MVP-3 R2: Genuine Agent Planning (AI_GENERATED vs SAFE_FALLBACK) & Structured QA Decision Loop

ALTER TABLE company_objectives ADD COLUMN planning_mode TEXT NOT NULL DEFAULT 'SAFE_FALLBACK';
ALTER TABLE company_objectives ADD COLUMN plan_hash TEXT;
ALTER TABLE company_objectives ADD COLUMN reasoning_summary TEXT;

ALTER TABLE agent_tasks ADD COLUMN revision_round INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_tasks ADD COLUMN qa_decision_json TEXT;
