-- Migration 0027: MVP-4 Founder Operating Console Canonical State
-- Connects Mayurix EP001, SH-01..04 shot pipeline, fal prepaid credit vs actual consumption,
-- and chunked canonical media storage for Portal playback without local filesystem paths.

CREATE TABLE IF NOT EXISTS provider_prepaid_accounts (
	account_id TEXT PRIMARY KEY,
	provider_gateway TEXT NOT NULL,
	display_name TEXT NOT NULL,
	currency TEXT NOT NULL DEFAULT 'USD',
	committed_usd REAL NOT NULL DEFAULT 0,
	committed_myr_sen INTEGER NOT NULL DEFAULT 0,
	consumed_usd REAL NOT NULL DEFAULT 0,
	consumed_myr_sen INTEGER NOT NULL DEFAULT 0,
	remaining_usd REAL NOT NULL DEFAULT 0,
	remaining_myr_sen INTEGER NOT NULL DEFAULT 0,
	fx_rate_myr_per_usd REAL NOT NULL DEFAULT 4.5,
	accounting_policy TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS episode_production_state (
	episode_id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('MAYURIX', 'SKANDORA')),
	title TEXT NOT NULL,
	objective_id TEXT,
	founder_objective TEXT NOT NULL,
	current_stage TEXT NOT NULL,
	progress_pct INTEGER NOT NULL DEFAULT 0,
	responsible_agent_id TEXT NOT NULL,
	last_completed_activity TEXT NOT NULL,
	next_activity TEXT NOT NULL,
	blockers_json TEXT NOT NULL DEFAULT '[]',
	provider_gateway TEXT NOT NULL,
	model_id TEXT NOT NULL,
	distribution_readiness TEXT NOT NULL,
	story_json TEXT,
	script_json TEXT,
	canon_summary_json TEXT,
	workflow_stages_json TEXT NOT NULL,
	voice_state TEXT NOT NULL,
	assembly_state TEXT NOT NULL,
	record_classification TEXT NOT NULL DEFAULT 'PRODUCTION' CHECK (record_classification IN ('PRODUCTION', 'TEST', 'SIMULATED')),
	updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS episode_shot_pipeline (
	episode_id TEXT NOT NULL,
	shot_id TEXT NOT NULL,
	status TEXT NOT NULL CHECK (status IN (
		'FOUNDER_APPROVED',
		'WAITING_FOR_FOUNDER_RELEASE',
		'AUTHORIZED_FOR_GENERATION',
		'IN_PROGRESS',
		'READY_FOR_REVIEW',
		'HOLD',
		'REVISION_REQUIRED'
	)),
	narrative_purpose TEXT NOT NULL,
	keyframe_asset_key TEXT NOT NULL,
	keyframe_sha256 TEXT NOT NULL,
	video_asset_key TEXT,
	video_sha256 TEXT,
	provider_gateway TEXT NOT NULL,
	model_id TEXT NOT NULL,
	provider_request_id TEXT,
	resolution TEXT NOT NULL,
	duration_sec REAL NOT NULL DEFAULT 6,
	estimated_cost_usd REAL NOT NULL DEFAULT 0.24,
	estimated_cost_sen INTEGER NOT NULL DEFAULT 108,
	actual_cost_usd REAL NOT NULL DEFAULT 0,
	actual_cost_sen INTEGER NOT NULL DEFAULT 0,
	technical_qa_status TEXT NOT NULL,
	founder_qa_status TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL,
	PRIMARY KEY (episode_id, shot_id)
);

CREATE TABLE IF NOT EXISTS canonical_media_assets (
	asset_key TEXT PRIMARY KEY,
	episode_id TEXT NOT NULL,
	shot_id TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	byte_length INTEGER NOT NULL,
	sha256 TEXT NOT NULL,
	chunk_count INTEGER NOT NULL,
	created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS canonical_media_chunks (
	asset_key TEXT NOT NULL,
	chunk_index INTEGER NOT NULL,
	data_base64 TEXT NOT NULL,
	PRIMARY KEY (asset_key, chunk_index)
);
