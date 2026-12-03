-- Veloryn Group - Stage G4.1 Media Production Schema & Clean-Room Prompt Registry
-- Forward-only migration. Preserves G1/G2/G3 tables and RM0 / publishing-disabled invariants.
PRAGMA foreign_keys = ON;

-- 1. Mayurix Worlds Series & Continuity Bibles
CREATE TABLE IF NOT EXISTS series_bibles (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id = 'MAYURIX') REFERENCES business_units(id),
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('FRUIT_HUMAN', 'ANIMAL_HUMAN', 'REALISTIC_HUMAN', 'FOLKLORE_FANTASY')),
  logline TEXT NOT NULL,
  world_rules_json TEXT NOT NULL,
  character_bible_json TEXT NOT NULL,
  episode_timeline_json TEXT NOT NULL DEFAULT '[]',
  invented_vs_factual_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft', 'active', 'archived')),
  created_by_agent_id TEXT NOT NULL REFERENCES agents(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_series_bibles_unit_cat ON series_bibles(business_unit_id, category);

-- 2. Skandora Picks Product Dossiers & Factual Claim Tables
CREATE TABLE IF NOT EXISTS product_dossiers (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id = 'SKANDORA') REFERENCES business_units(id),
  category TEXT NOT NULL CHECK(category IN ('desk_tech', 'home_kitchen', 'travel_convenience')),
  product_name TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  listing_url TEXT NOT NULL,
  seller_ref TEXT NOT NULL,
  price_snapshot_myr_sen INTEGER NOT NULL CHECK(price_snapshot_myr_sen >= 0),
  commission_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK(commission_rate_bps >= 0),
  snapshot_at_utc TEXT NOT NULL,
  risks_and_refunds_json TEXT NOT NULL DEFAULT '{}',
  claims_manifest_json TEXT NOT NULL,
  rights_status TEXT NOT NULL DEFAULT 'pending' CHECK(rights_status IN ('pending', 'verified', 'rejected')),
  verified_by_agent_id TEXT REFERENCES agents(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_product_dossiers_unit_cat ON product_dossiers(business_unit_id, category);

-- 3. Rights & Provenance Manifests (Mandatory gate before asset assembly)
CREATE TABLE IF NOT EXISTS rights_manifests (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  subject_type TEXT NOT NULL CHECK(subject_type IN ('media_asset', 'content_item', 'audio_track', 'product_media')),
  license_type TEXT NOT NULL,
  source_url TEXT NOT NULL,
  author_or_licensor TEXT NOT NULL,
  commercial_use_allowed INTEGER NOT NULL DEFAULT 0 CHECK(commercial_use_allowed IN (0, 1)),
  model_terms_ref TEXT,
  attribution_text TEXT,
  public_domain_jurisdiction TEXT,
  sha256_digest TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending', 'verified', 'rejected')),
  verified_by_agent_id TEXT REFERENCES agents(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rights_manifests_unit_status ON rights_manifests(business_unit_id, verification_status);

-- 4. Media Assets Registry (Abstracted storage_backend; zero local-laptop coupling)
CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  content_id TEXT REFERENCES content_items(id),
  asset_type TEXT NOT NULL CHECK(asset_type IN ('image', 'video', 'audio', 'subtitle', 'master_mp4')),
  storage_backend TEXT NOT NULL CHECK(storage_backend IN ('local_ci_artifact', 'r2_bucket', 'cloud_render_worker', 'external_signed_ref')),
  storage_ref TEXT NOT NULL,
  sha256_digest TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL DEFAULT 0 CHECK(byte_size >= 0),
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK(duration_ms >= 0),
  width_px INTEGER,
  height_px INTEGER,
  technical_metadata_json TEXT NOT NULL DEFAULT '{}',
  rights_manifest_id TEXT NOT NULL REFERENCES rights_manifests(id),
  source_provider TEXT NOT NULL,
  cost_myr_sen INTEGER NOT NULL DEFAULT 0 CHECK(cost_myr_sen >= 0),
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_assets_content_type ON media_assets(content_id, asset_type);

-- 5. Clean-Room Versioned Prompt Registry
CREATE TABLE IF NOT EXISTS prompt_registry (
  id TEXT NOT NULL,
  version TEXT NOT NULL,
  business_unit_scope TEXT NOT NULL CHECK(business_unit_scope IN ('ALL', 'HQ', 'MAYURIX', 'SKANDORA')),
  role_owner_agent_id TEXT NOT NULL REFERENCES agents(id),
  provenance_note TEXT NOT NULL,
  commercial_rights_status TEXT NOT NULL CHECK(commercial_rights_status IN ('clean_room_original', 'mit_adapted_attributed', 'restricted')),
  system_template TEXT NOT NULL,
  output_schema_json TEXT NOT NULL,
  evaluation_rubric_json TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
  created_at_utc TEXT NOT NULL,
  PRIMARY KEY (id, version)
);

-- 6. Seed Clean-Room G4 Prompt Templates (v1.0.0)
INSERT OR IGNORE INTO prompt_registry (
  id, version, business_unit_scope, role_owner_agent_id, provenance_note,
  commercial_rights_status, system_template, output_schema_json, evaluation_rubric_json,
  is_active, created_at_utc
) VALUES
(
  'STRATEGY_TREND_BRIEF',
  'v1.0.0',
  'ALL',
  'AG-STRAT-001',
  'Original clean-room Veloryn Group prompt inspired by Master Package 06_Content/02_Prompts_Ootto_and_Zulgo_Adoption.md.',
  'clean_room_original',
  'Suggest 3 original short-video concepts for {business_unit}/{genre} with cited public signals, target audience, content format, and estimated cost band. Never copy existing creators or protected series.',
  '{"required":["concepts"],"conceptFields":["premise","hook","world","novelty","retention_hypothesis","source_urls","concerns","estimated_media_cost_band","policy_flags"]}',
  '{"dimensions":["originality","clarity","engagement","safety"],"scale":"0-5"}',
  1,
  '2026-12-03T00:00:00Z'
),
(
  'MAYURIX_STORY_EDITOR',
  'v1.0.0',
  'MAYURIX',
  'AG-CREAT-001',
  'Original clean-room Mayurix Worlds narrative script generator enforcing series bible continuity and zero generic placeholders.',
  'clean_room_original',
  'Given genre, character bible, theme, and target duration, author an original story_script with first_2s_hook, scenes[] (each with durationSec, visualAction, narration, cameraDirection), named characters with descriptions, ending payoff, and continuity constraints.',
  '{"deliverableType":"story_script","required":["title","summary","characters","scenes","sourcesAndGrounding"]}',
  '{"dimensions":["originality","continuity","pacing","cultural_authenticity","safety"],"scale":"0-5"}',
  1,
  '2026-12-03T00:00:00Z'
),
(
  'MAYURIX_HISTORICAL',
  'v1.0.0',
  'MAYURIX',
  'AG-HIST-001',
  'Original clean-room historical grounding prompt separating documented fact, traditional folklore, and creative fiction.',
  'clean_room_original',
  'Separate documented historical facts from traditional folklore and creative dramatization. Cite primary or authoritative secondary sources for factual claims, disclose dramatic license, and forbid modern copyrighted scripts or soundtracks.',
  '{"deliverableType":"fact_sheet","required":["documentedFacts","traditionalAccounts","fictionalizedElements","sourcesAndGrounding"]}',
  '{"dimensions":["factual_accuracy","source_quality","cultural_respect"],"scale":"0-5"}',
  1,
  '2026-12-03T00:00:00Z'
),
(
  'SKANDORA_PRODUCT',
  'v1.0.0',
  'SKANDORA',
  'AG-AFF-001',
  'Original clean-room Skandora Picks faceless commerce script prompt enforcing verified dossier claims and disclosures.',
  'clean_room_original',
  'Using ONLY the approved product_dossier, draft a 20-35s truthful problem-solution script separating seller claims from verified specs. Forbid fake demos, fabricated user reviews, or unverified medical/beauty claims. Include official listing_id and affiliate disclosure.',
  '{"deliverableType":"story_script","required":["listingId","verifiedSpecs","sellerClaims","scenes","affiliateDisclosure"]}',
  '{"dimensions":["claim_accuracy","disclosure_compliance","clarity","safety"],"scale":"0-5"}',
  1,
  '2026-12-03T00:00:00Z'
),
(
  'VIDEO_SHOT_PLANNER',
  'v1.0.0',
  'ALL',
  'AG-PROD-001',
  'Original clean-room shot manifest planner implementing ordered cheapest-sufficient rendering tier selection.',
  'clean_room_original',
  'Convert the approved script and continuity bible into a shot_manifest selecting the cheapest sufficient tier (Tier 1: licensed still + camera motion/captions; Tier 2: controlled I2V; Tier 3: full video only if essential). Include per-scene timing, camera move, narration/subtitle timestamps, rights ref, and cost ceiling. Block if cost unknown.',
  '{"deliverableType":"shot_manifest","required":["renderTier","totalDurationSec","shots","estimatedCostMyrSen","rightsManifestIds"]}',
  '{"dimensions":["cost_efficiency","visual_continuity","technical_feasibility"],"scale":"0-5"}',
  1,
  '2026-12-03T00:00:00Z'
),
(
  'QA_EDITOR',
  'v1.0.0',
  'ALL',
  'AG-QA-001',
  'Original clean-room independent QA & technical/rights/claims gatekeeper.',
  'clean_room_original',
  'Inspect script, shot_manifest, ffprobe technical metadata, rights_manifests, product_dossiers claims, model terms, and platform disclosure settings. Output verdict pass|fail|needs_human with timestamped defects and missing evidence. Never pass if rights are missing or unverified.',
  '{"deliverableType":"audit_memo","required":["verdict","defects","missingEvidence","technicalChecks","rightsChecks"]}',
  '{"dimensions":["rights_compliance","claim_integrity","technical_qa"],"scale":"0-5"}',
  1,
  '2026-12-03T00:00:00Z'
);
