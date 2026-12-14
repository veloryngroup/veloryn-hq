-- Migration 0028: MVP-4 Founder Operating Console R2 (Async Portal -> Queue -> Provider Handoff)
-- Expands episode_shot_pipeline statuses to reflect real runtime progression and links production/pilot jobs.

CREATE TABLE IF NOT EXISTS episode_shot_pipeline_v2 (
	episode_id TEXT NOT NULL,
	shot_id TEXT NOT NULL,
	status TEXT NOT NULL CHECK (status IN (
		'FOUNDER_APPROVED',
		'WAITING_FOR_FOUNDER_RELEASE',
		'AUTHORIZED_FOR_GENERATION',
		'QUEUED',
		'IN_PROGRESS',
		'PROVIDER_PROCESSING',
		'ASSET_RETRIEVED',
		'TECHNICAL_QA',
		'FOUNDER_VISUAL_QA_REQUIRED',
		'READY_FOR_REVIEW',
		'HOLD',
		'REVISION_REQUIRED',
		'FAILED'
	)),
	narrative_purpose TEXT NOT NULL,
	keyframe_asset_key TEXT NOT NULL,
	keyframe_sha256 TEXT NOT NULL,
	video_asset_key TEXT,
	video_sha256 TEXT,
	provider_gateway TEXT NOT NULL,
	model_id TEXT NOT NULL,
	provider_request_id TEXT,
	production_job_id TEXT,
	pilot_job_id TEXT,
	generation_attempt INTEGER NOT NULL DEFAULT 1,
	resolution TEXT NOT NULL,
	duration_sec REAL NOT NULL DEFAULT 6,
	estimated_cost_usd REAL NOT NULL DEFAULT 0.24,
	estimated_cost_sen INTEGER NOT NULL DEFAULT 108,
	actual_cost_usd REAL NOT NULL DEFAULT 0,
	actual_cost_sen INTEGER NOT NULL DEFAULT 0,
	technical_qa_status TEXT NOT NULL,
	founder_qa_status TEXT NOT NULL,
	error_code TEXT,
	error_message TEXT,
	updated_at_utc TEXT NOT NULL,
	PRIMARY KEY (episode_id, shot_id)
);

INSERT INTO episode_shot_pipeline_v2 (
	episode_id, shot_id, status, narrative_purpose, keyframe_asset_key, keyframe_sha256,
	video_asset_key, video_sha256, provider_gateway, model_id, provider_request_id,
	resolution, duration_sec, estimated_cost_usd, estimated_cost_sen, actual_cost_usd,
	actual_cost_sen, technical_qa_status, founder_qa_status, updated_at_utc
)
SELECT
	episode_id, shot_id, status, narrative_purpose, keyframe_asset_key, keyframe_sha256,
	video_asset_key, video_sha256, provider_gateway, model_id, provider_request_id,
	resolution, duration_sec, estimated_cost_usd, estimated_cost_sen, actual_cost_usd,
	actual_cost_sen, technical_qa_status, founder_qa_status, updated_at_utc
FROM episode_shot_pipeline;

DROP TABLE episode_shot_pipeline;
ALTER TABLE episode_shot_pipeline_v2 RENAME TO episode_shot_pipeline;
