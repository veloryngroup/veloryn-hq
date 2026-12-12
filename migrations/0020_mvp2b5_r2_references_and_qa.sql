-- MVP-2B.5 R2: Canonical Recurring-Object Bibles, Reference Assets Provenance & Truthful Visual QA Separation

CREATE TABLE IF NOT EXISTS mayurix_object_bibles (
	id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id = 'MAYURIX'),
	story_id TEXT REFERENCES mayurix_story_bibles(id) ON DELETE SET NULL,
	canonical_name TEXT NOT NULL,
	object_json TEXT NOT NULL,
	locked INTEGER NOT NULL DEFAULT 1,
	created_at_utc TEXT NOT NULL,
	updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mayurix_reference_assets (
	id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id = 'MAYURIX'),
	entity_type TEXT NOT NULL CHECK (entity_type IN ('character', 'object', 'environment')),
	entity_id TEXT NOT NULL,
	story_id TEXT REFERENCES mayurix_story_bibles(id) ON DELETE SET NULL,
	role TEXT NOT NULL,
	provider TEXT NOT NULL,
	model TEXT NOT NULL,
	prompt TEXT NOT NULL,
	seed INTEGER,
	sha256_digest TEXT NOT NULL,
	mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg')),
	width INTEGER NOT NULL,
	height INTEGER NOT NULL,
	storage_path TEXT NOT NULL,
	provenance_json TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'rejected')),
	created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mayurix_ref_entity
	ON mayurix_reference_assets (business_unit_id, entity_type, entity_id, status);

CREATE TABLE IF NOT EXISTS mayurix_visual_qa_reviews (
	id TEXT PRIMARY KEY,
	business_unit_id TEXT NOT NULL CHECK (business_unit_id = 'MAYURIX'),
	storyboard_id TEXT NOT NULL REFERENCES mayurix_storyboards(id) ON DELETE CASCADE,
	structural_verdict TEXT NOT NULL CHECK (structural_verdict IN ('PASS', 'REVISE_SHOTS', 'REVISE_STORY', 'REJECT')),
	visual_review_state TEXT NOT NULL CHECK (visual_review_state IN ('NOT_YET_REVIEWED', 'VISUAL_QA_PASSED', 'VISUAL_QA_REVISION_REQUIRED', 'VISUAL_QA_REJECTED')),
	shot_inspections_json TEXT NOT NULL,
	defects_json TEXT NOT NULL,
	reviewed_by_actor_id TEXT NOT NULL,
	reviewed_at_utc TEXT NOT NULL
);
