-- MVP-2B.6: RM0 Provider-Ready Cinematic Engine (Budgets, Shot State Machine, Founder Revisions)

CREATE TABLE IF NOT EXISTS mayurix_production_budgets (
	id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id = 'MAYURIX'),
	episode_id TEXT NOT NULL UNIQUE,
	approved_budget_sen INTEGER NOT NULL CHECK (approved_budget_sen >= 0),
	spent_sen INTEGER NOT NULL DEFAULT 0 CHECK (spent_sen >= 0),
	status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'approved', 'exhausted', 'closed')),
	approved_providers_json TEXT NOT NULL DEFAULT '[]',
	approved_by_actor_id TEXT,
	approved_at_utc TEXT,
	created_at_utc TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mayurix_video_shots (
	id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id = 'MAYURIX'),
	storyboard_id TEXT NOT NULL,
	episode_id TEXT NOT NULL,
	shot_id TEXT NOT NULL,
	order_index INTEGER NOT NULL,
	state TEXT NOT NULL CHECK (
		state IN (
			'PLANNED',
			'KEYFRAME_READY',
			'VIDEO_GENERATION_PENDING',
			'VIDEO_GENERATING',
			'VIDEO_GENERATED',
			'VIDEO_QA_PENDING',
			'VIDEO_QA_PASSED',
			'VIDEO_QA_FAILED',
			'REGENERATION_REQUIRED',
			'FOUNDER_REVIEW',
			'ANIMATED_STILL_FALLBACK'
		)
	),
	provider_id TEXT,
	model_id TEXT,
	attempt_count INTEGER NOT NULL DEFAULT 0,
	estimated_cost_sen INTEGER NOT NULL DEFAULT 0,
	actual_cost_sen INTEGER NOT NULL DEFAULT 0,
	is_mock_fixture INTEGER NOT NULL DEFAULT 0,
	motion_spec_json TEXT NOT NULL,
	output_asset_json TEXT,
	structural_qa_json TEXT,
	visual_qa_json TEXT,
	rejection_reason TEXT,
	agent_attribution_json TEXT,
	created_at_utc TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL,
	UNIQUE (episode_id, shot_id)
);

CREATE INDEX IF NOT EXISTS idx_mayurix_video_shots_ep
	ON mayurix_video_shots (business_unit_id, episode_id, order_index);

CREATE TABLE IF NOT EXISTS mayurix_founder_revisions (
	id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id = 'MAYURIX'),
	episode_id TEXT NOT NULL,
	storyboard_id TEXT NOT NULL,
	decision TEXT NOT NULL CHECK (decision IN ('APPROVE', 'REQUEST_REVISION', 'REJECT')),
	target_shot_ids_json TEXT NOT NULL DEFAULT '[]',
	feedback TEXT NOT NULL,
	revision_status TEXT NOT NULL DEFAULT 'open' CHECK (revision_status IN ('open', 'in_progress', 'resolved')),
	decided_by_actor_id TEXT NOT NULL,
	decided_at_utc TEXT NOT NULL
);
