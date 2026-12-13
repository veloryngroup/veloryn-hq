-- Migration 0026: MVP-4 Real Media Provider Activation & SH-01 Controlled Pilot
-- Supports configurable fal.ai gateway, MiniMax Image-to-Video capability metadata,
-- Founder-bound episode spend reservations, and SH-01-only lock controls.

CREATE TABLE IF NOT EXISTS video_provider_capabilities (
	provider_id TEXT PRIMARY KEY,
	gateway TEXT NOT NULL,
	model_id TEXT NOT NULL,
	display_name TEXT NOT NULL,
	modality TEXT NOT NULL CHECK (modality = 'IMAGE_TO_VIDEO'),
	supported_durations_json TEXT NOT NULL,
	supported_resolutions_json TEXT NOT NULL,
	supported_aspect_ratios_json TEXT NOT NULL,
	image_input_requirements_json TEXT NOT NULL,
	async_mode INTEGER NOT NULL DEFAULT 1,
	commercial_use_status TEXT NOT NULL,
	pricing_usd_per_video_json TEXT NOT NULL,
	usd_to_myr_rate REAL NOT NULL,
	doc_version_timestamp TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS paid_video_pilot_jobs (
	job_id TEXT PRIMARY KEY,
	episode_id TEXT NOT NULL,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('MAYURIX', 'SKANDORA')),
	shot_id TEXT NOT NULL,
	idempotency_key TEXT NOT NULL UNIQUE,
	source_image_asset_id TEXT NOT NULL,
	source_image_sha256 TEXT NOT NULL,
	provider_gateway TEXT NOT NULL,
	model_id TEXT NOT NULL,
	status TEXT NOT NULL CHECK (status IN (
		'PROVIDER_REQUEST_PREPARED',
		'FOUNDER_SPEND_APPROVED',
		'SUBMITTED',
		'PROVIDER_PROCESSING',
		'PROVIDER_COMPLETED',
		'ASSET_RETRIEVED',
		'TECHNICAL_QA',
		'VISUAL_QA',
		'READY_FOR_FOUNDER_REVIEW',
		'SH01_REGENERATION_RECOMMENDED',
		'PROVIDER_ESCALATION_RECOMMENDED',
		'APPROVED_BY_FOUNDER',
		'FAILED'
	)),
	founder_approval_id TEXT,
	reserved_budget_sen INTEGER NOT NULL DEFAULT 0,
	estimated_cost_usd REAL NOT NULL DEFAULT 0,
	estimated_cost_sen INTEGER NOT NULL DEFAULT 0,
	actual_cost_sen INTEGER NOT NULL DEFAULT 0,
	generation_attempt INTEGER NOT NULL DEFAULT 1,
	provider_request_id TEXT,
	provider_status_url TEXT,
	provider_response_url TEXT,
	capability_mapping_json TEXT NOT NULL,
	output_video_sha256 TEXT,
	output_duration_sec REAL,
	output_resolution TEXT,
	output_file_size_bytes INTEGER,
	output_storage_ref TEXT,
	technical_qa_json TEXT,
	visual_qa_json TEXT,
	agent_decision TEXT,
	founder_decision TEXT,
	error_code TEXT,
	error_message TEXT,
	created_at_utc TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_paid_pilot_episode_shot ON paid_video_pilot_jobs(episode_id, shot_id);
CREATE INDEX IF NOT EXISTS idx_paid_pilot_status ON paid_video_pilot_jobs(status);
