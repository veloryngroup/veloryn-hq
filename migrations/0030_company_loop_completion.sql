-- Migration 0030: Veloryn Company Loop Completion
-- Adds explicit asset classification (never auto-labeling legacy assets as FULL_EPISODE),
-- revision versioning/diff tracking, COO backlog selection rationale/evidence,
-- and Skandora verification evidence storage.

ALTER TABLE episode_final_assets ADD COLUMN asset_classification TEXT NOT NULL DEFAULT 'UNCLASSIFIED_LEGACY';
ALTER TABLE episode_final_assets ADD COLUMN revision_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE episode_final_assets ADD COLUMN revision_diff_summary TEXT;

-- Explicitly preserve MAYURIX-EP001 24s compilation as TEASER_COMPILATION
UPDATE episode_final_assets
SET asset_classification = 'TEASER_COMPILATION'
WHERE episode_id = 'MAYURIX-EP001';

ALTER TABLE mayurix_content_backlog ADD COLUMN selection_rationale TEXT;
ALTER TABLE mayurix_content_backlog ADD COLUMN evidence_json TEXT;

ALTER TABLE product_dossiers ADD COLUMN verification_evidence_json TEXT;
