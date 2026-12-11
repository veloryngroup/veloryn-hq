-- Veloryn Group - MVP-2A: Secure Media Foundation (Render Jobs, Single-Use Nonces, Extended Provenance)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS render_jobs (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id IN ('MAYURIX', 'SKANDORA')),
  content_id TEXT NOT NULL REFERENCES content_items(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  script_sha256 TEXT NOT NULL,
  shot_plan_sha256 TEXT NOT NULL,
  brand_template TEXT NOT NULL CHECK(brand_template IN ('mayurix_vertical_v1', 'skandora_vertical_v1')),
  status TEXT NOT NULL CHECK(status IN (
    'render_queued',
    'render_running',
    'render_retryable',
    'render_failed',
    'render_complete',
    'technical_qa_failed',
    'awaiting_visual_qa',
    'awaiting_founder_approval'
  )),
  manifest_json TEXT NOT NULL,
  manifest_sha256 TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK(max_attempts >= 1),
  last_error TEXT,
  output_asset_id TEXT REFERENCES media_assets(id),
  created_by_actor_id TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  started_at_utc TEXT,
  completed_at_utc TEXT,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_render_jobs_status_bu
  ON render_jobs (status, business_unit_id, created_at_utc);

CREATE INDEX IF NOT EXISTS idx_render_jobs_content
  ON render_jobs (content_id, business_unit_id);

CREATE TABLE IF NOT EXISTS render_nonces (
  nonce TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  used_at_utc TEXT NOT NULL,
  expires_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_render_nonces_expires
  ON render_nonces (expires_at_utc);

ALTER TABLE rights_manifests ADD COLUMN provider_name TEXT;
ALTER TABLE rights_manifests ADD COLUMN retrieval_timestamp_utc TEXT;
ALTER TABLE rights_manifests ADD COLUMN original_filename TEXT;
ALTER TABLE rights_manifests ADD COLUMN attribution_required INTEGER NOT NULL DEFAULT 0 CHECK(attribution_required IN (0, 1));
ALTER TABLE rights_manifests ADD COLUMN transformations_applied TEXT;
