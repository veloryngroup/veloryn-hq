-- MVP-2C: Off-Laptop Production Runtime (Cloud Production Jobs, MediaAssetStore Metadata, Runner Dispatches)

CREATE TABLE IF NOT EXISTS cloud_production_jobs (
	job_id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('MAYURIX', 'SKANDORA')),
	project_id TEXT NOT NULL,
	episode_id TEXT NOT NULL,
	job_type TEXT NOT NULL,
	requested_by_actor_id TEXT NOT NULL,
	requested_by_agent_id TEXT,
	priority INTEGER NOT NULL DEFAULT 5,
	status TEXT NOT NULL CHECK (
		status IN (
			'CREATED',
			'QUEUED',
			'CLAIMED',
			'RUNNING',
			'WAITING_PROVIDER',
			'PROCESSING_OUTPUT',
			'QA_PENDING',
			'QA_RUNNING',
			'READY_FOR_REVIEW',
			'COMPLETED',
			'RETRY_PENDING',
			'FAILED',
			'DEAD_LETTER',
			'CANCELLED'
		)
	),
	current_stage TEXT NOT NULL,
	checkpoints_json TEXT NOT NULL DEFAULT '{}',
	idempotency_key TEXT NOT NULL UNIQUE,
	worker_claim_token TEXT,
	created_at TEXT NOT NULL,
	queued_at TEXT,
	started_at TEXT,
	completed_at TEXT,
	failed_at TEXT,
	next_retry_at TEXT,
	retry_count INTEGER NOT NULL DEFAULT 0,
	max_retries INTEGER NOT NULL DEFAULT 3,
	input_reference TEXT,
	output_reference TEXT,
	provider TEXT,
	model TEXT,
	quota_used INTEGER NOT NULL DEFAULT 0,
	estimated_cost INTEGER NOT NULL DEFAULT 0,
	actual_cost INTEGER NOT NULL DEFAULT 0,
	approval_state TEXT NOT NULL DEFAULT 'pending',
	error_class TEXT CHECK (error_class IN ('TRANSIENT', 'PERMANENT') OR error_class IS NULL),
	error_code TEXT,
	error_summary TEXT,
	correlation_id TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cloud_jobs_bu_status
	ON cloud_production_jobs (business_unit_id, status, updated_at);

CREATE TABLE IF NOT EXISTS cloud_media_assets (
	asset_id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('MAYURIX', 'SKANDORA')),
	job_id TEXT NOT NULL REFERENCES cloud_production_jobs(job_id) ON DELETE CASCADE,
	episode_id TEXT NOT NULL,
	asset_kind TEXT NOT NULL CHECK (
		asset_kind IN ('reference', 'keyframe', 'video_shot', 'voice', 'music', 'ambience', 'sfx', 'caption', 'final_episode')
	),
	storage_backend TEXT NOT NULL CHECK (
		storage_backend IN ('d1_metadata_staging', 'github_artifact_staging', 'r2_object_store', 'external_approved_store')
	),
	storage_uri TEXT NOT NULL,
	sha256_digest TEXT NOT NULL,
	byte_size INTEGER NOT NULL,
	mime_type TEXT NOT NULL,
	provenance_json TEXT NOT NULL,
	is_ephemeral INTEGER NOT NULL DEFAULT 0,
	expires_at_utc TEXT,
	created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cloud_runner_dispatches (
	dispatch_id TEXT PRIMARY KEY,
	job_id TEXT NOT NULL REFERENCES cloud_production_jobs(job_id) ON DELETE CASCADE,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id IN ('MAYURIX', 'SKANDORA')),
	runner_type TEXT NOT NULL,
	workflow_file TEXT NOT NULL,
	status TEXT NOT NULL CHECK (status IN ('dispatched', 'running', 'completed', 'failed', 'expired')),
	dispatched_at_utc TEXT NOT NULL,
	completed_at_utc TEXT,
	artifact_ref TEXT,
	output_sha256 TEXT
);
