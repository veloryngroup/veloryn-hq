-- Migration 0025: MVP-4 R2 Mayurix Visual Continuity & Canon-First Keyframe Provenance
-- Ensures CANON FIRST -> SHOTS SECOND and fail-closed Founder Visual Review before Paid Media Decision.

CREATE TABLE IF NOT EXISTS episode_visual_remediation_state (
	episode_id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id = 'MAYURIX'),
	status TEXT NOT NULL CHECK (status IN (
		'VISUAL_REMEDIATION_REQUIRED',
		'CANON_READY',
		'KEYFRAMES_REGENERATED',
		'CROSS_SHOT_CONTINUITY_PASS',
		'READY_FOR_FOUNDER_VISUAL_REVIEW',
		'READY_FOR_PAID_MEDIA_DECISION'
	)),
	visual_style_id TEXT,
	visual_style_json TEXT,
	cross_shot_qa_status TEXT CHECK (cross_shot_qa_status IN ('PENDING', 'CROSS_SHOT_CONTINUITY_PASS', 'CROSS_SHOT_CONTINUITY_FAIL')),
	cross_shot_qa_json TEXT,
	founder_visual_approved INTEGER NOT NULL DEFAULT 0,
	founder_approved_by TEXT,
	founder_approved_at_utc TEXT,
	updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS episode_canon_assets (
	asset_id TEXT PRIMARY KEY,
	episode_id TEXT NOT NULL,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id = 'MAYURIX'),
	asset_role TEXT NOT NULL CHECK (asset_role IN (
		'CHARACTER_CANON_REFERENCE',
		'OBJECT_CANON_REFERENCE',
		'WORLD_CANON_REFERENCE'
	)),
	subject_name TEXT NOT NULL,
	file_name TEXT NOT NULL,
	provider TEXT NOT NULL,
	model TEXT NOT NULL,
	prompt TEXT NOT NULL,
	negative_constraints TEXT NOT NULL,
	width INTEGER NOT NULL,
	height INTEGER NOT NULL,
	neurons_used INTEGER NOT NULL DEFAULT 0,
	output_sha256 TEXT NOT NULL,
	attempt_number INTEGER NOT NULL DEFAULT 1,
	qa_status TEXT NOT NULL CHECK (qa_status IN (
		'PENDING',
		'CHARACTER_CANON_APPROVED',
		'OBJECT_CANON_APPROVED',
		'WORLD_CANON_APPROVED',
		'REVISION_REQUIRED',
		'FOUNDER_VISUAL_DECISION_REQUIRED'
	)),
	qa_notes TEXT,
	created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS episode_production_keyframes (
	image_asset_id TEXT PRIMARY KEY,
	episode_id TEXT NOT NULL,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id = 'MAYURIX'),
	shot_id TEXT NOT NULL,
	file_name TEXT NOT NULL,
	provider TEXT NOT NULL,
	model TEXT NOT NULL,
	generation_timestamp TEXT NOT NULL,
	prompt TEXT NOT NULL,
	negative_constraints TEXT NOT NULL,
	width INTEGER NOT NULL,
	height INTEGER NOT NULL,
	neurons_used INTEGER NOT NULL DEFAULT 0,
	reference_asset_ids_json TEXT NOT NULL,
	reference_sha256_values_json TEXT NOT NULL,
	multi_reference_limitation_note TEXT NOT NULL,
	output_sha256 TEXT NOT NULL,
	generation_attempt INTEGER NOT NULL DEFAULT 1,
	qa_status TEXT NOT NULL CHECK (qa_status IN ('PENDING', 'PASS', 'REVISION_REQUIRED', 'FAILED')),
	qa_scores_json TEXT,
	qa_notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_canon_assets_episode ON episode_canon_assets(episode_id, asset_role);
CREATE INDEX IF NOT EXISTS idx_prod_keyframes_episode ON episode_production_keyframes(episode_id, shot_id);
