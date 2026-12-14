-- Migration 0029: Veloryn Final Productization & Autonomous Operations
-- Adds Founder Operating Policies, Mayurix Content Backlog, Episode Final Assets,
-- System Incidents, and Sanitized Diagnostic Logs.

CREATE TABLE IF NOT EXISTS founder_operating_policies (
	business_unit_id TEXT PRIMARY KEY CHECK (business_unit_id IN ('MAYURIX', 'SKANDORA')),
	autonomous_enabled INTEGER NOT NULL DEFAULT 0 CHECK (autonomous_enabled IN (0, 1)),
	max_spend_per_episode_sen INTEGER NOT NULL DEFAULT 500 CHECK (max_spend_per_episode_sen > 0),
	max_spend_per_day_sen INTEGER NOT NULL DEFAULT 1500 CHECK (max_spend_per_day_sen > 0),
	max_spend_per_week_sen INTEGER NOT NULL DEFAULT 4500 CHECK (max_spend_per_week_sen > 0),
	max_spend_per_month_sen INTEGER NOT NULL DEFAULT 10000 CHECK (max_spend_per_month_sen > 0),
	max_concurrent_episodes INTEGER NOT NULL DEFAULT 1 CHECK (max_concurrent_episodes >= 1 AND max_concurrent_episodes <= 5),
	preferred_provider TEXT NOT NULL DEFAULT 'fal',
	preferred_model TEXT NOT NULL DEFAULT 'minimax/h3-max-turbo/image-to-video',
	max_automatic_retries INTEGER NOT NULL DEFAULT 2 CHECK (max_automatic_retries >= 0 AND max_automatic_retries <= 5),
	target_episode_duration_sec INTEGER NOT NULL DEFAULT 24 CHECK (target_episode_duration_sec >= 6 AND target_episode_duration_sec <= 180),
	target_publishing_frequency TEXT NOT NULL DEFAULT '2_per_week',
	min_qa_threshold REAL NOT NULL DEFAULT 0.85 CHECK (min_qa_threshold >= 0.5 AND min_qa_threshold <= 1.0),
	updated_by_actor_id TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL
);

INSERT OR IGNORE INTO founder_operating_policies (
	business_unit_id, autonomous_enabled, max_spend_per_episode_sen, max_spend_per_day_sen,
	max_spend_per_week_sen, max_spend_per_month_sen, max_concurrent_episodes,
	preferred_provider, preferred_model, max_automatic_retries, target_episode_duration_sec,
	target_publishing_frequency, min_qa_threshold, updated_by_actor_id, updated_at_utc
) VALUES (
	'MAYURIX', 0, 500, 1500, 4500, 10000, 1,
	'fal', 'minimax/h3-max-turbo/image-to-video', 2, 24,
	'2_per_week', 0.85, 'veloryngroup@gmail.com', '2026-12-14T00:00:00.000Z'
);

CREATE TABLE IF NOT EXISTS mayurix_content_backlog (
	backlog_id TEXT PRIMARY KEY,
	episode_id TEXT,
	title TEXT NOT NULL,
	genre TEXT NOT NULL,
	synopsis TEXT NOT NULL,
	status TEXT NOT NULL CHECK (status IN (
		'CONCEPT_QUEUE',
		'SCRIPT',
		'PRODUCTION',
		'EDITING',
		'FOUNDER_REVIEW',
		'APPROVED',
		'DISTRIBUTION_READY',
		'PAUSED',
		'REVISION_REQUIRED'
	)),
	priority INTEGER NOT NULL DEFAULT 10,
	estimated_cost_sen INTEGER NOT NULL DEFAULT 432,
	created_by_agent_id TEXT NOT NULL,
	created_at_utc TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS episode_final_assets (
	episode_id TEXT PRIMARY KEY,
	final_asset_key TEXT NOT NULL,
	final_sha256 TEXT NOT NULL,
	duration_sec REAL NOT NULL,
	byte_length INTEGER NOT NULL,
	audio_present INTEGER NOT NULL DEFAULT 1 CHECK (audio_present IN (0, 1)),
	resolution TEXT NOT NULL DEFAULT '1080x1920',
	technical_qa_status TEXT NOT NULL,
	final_qa_score REAL NOT NULL DEFAULT 0.0,
	final_qa_details_json TEXT NOT NULL DEFAULT '{}',
	total_cost_usd REAL NOT NULL DEFAULT 0,
	total_cost_sen INTEGER NOT NULL DEFAULT 0,
	founder_decision TEXT NOT NULL DEFAULT 'EPISODE_READY_FOR_FOUNDER_REVIEW' CHECK (founder_decision IN (
		'EPISODE_READY_FOR_FOUNDER_REVIEW',
		'APPROVED',
		'REVISION_REQUIRED',
		'REJECTED'
	)),
	founder_revision_notes TEXT,
	distribution_package_id TEXT,
	updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS system_incidents (
	incident_id TEXT PRIMARY KEY,
	severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'ERROR', 'CRITICAL')),
	business_unit_id TEXT,
	episode_id TEXT,
	job_id TEXT,
	agent_id TEXT,
	queue_name TEXT,
	provider TEXT,
	provider_request_id TEXT,
	canonical_state TEXT,
	friendly_summary TEXT NOT NULL,
	error_code TEXT,
	sanitized_error_message TEXT,
	retry_count INTEGER NOT NULL DEFAULT 0,
	correlation_id TEXT,
	status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RECOVERED', 'ESCALATED', 'RESOLVED')),
	created_at_utc TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_system_incidents_status_time
ON system_incidents(status, updated_at_utc DESC);

CREATE TABLE IF NOT EXISTS diagnostic_logs (
	log_id TEXT PRIMARY KEY,
	timestamp_utc TEXT NOT NULL,
	severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'ERROR')),
	business_unit_id TEXT,
	episode_id TEXT,
	agent_id TEXT,
	job_id TEXT,
	provider TEXT,
	queue_name TEXT,
	correlation_id TEXT,
	event_name TEXT NOT NULL,
	message TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_diagnostic_logs_time
ON diagnostic_logs(timestamp_utc DESC);
