-- Veloryn Group - Stage G4.5 Staging Verification & Founder Acceptance Seed
-- Forward-only idempotent seed (INSERT OR IGNORE) for live staging acceptance testing.
-- Preserves RM0.00 external spend, paid providers disabled, R2 disabled, public publishing disabled.
PRAGMA foreign_keys = ON;

-- 1. Mayurix Worlds Series Bible (Hikayat Rimba)
INSERT OR IGNORE INTO series_bibles (
  id, business_unit_id, title, category, logline, world_rules_json,
  character_bible_json, episode_timeline_json, invented_vs_factual_json,
  status, created_by_agent_id, created_at_utc, updated_at_utc
) VALUES (
  'SB-MAYURIX-G45-01',
  'MAYURIX',
  'Hikayat Rimba — The Lantern Weaver',
  'FOLKLORE_FANTASY',
  'An original Malaysian forest folklore fantasy about an apprentice weaver who restores lost firefly lanterns along a misted river.',
  '{"magicSystem":"Woven bamboo-silk lanterns hold spoken memories","tone":"Warm, atmospheric, family-friendly folklore","visualStyle":"Lush tropical twilight, amber lantern glow, 9:16 vertical framing"}',
  '[{"name":"Sari","role":"Protagonist","visualTraits":"Indigo batik shawl, woven rattan satchel, glowing amber thread"},{"name":"Pak Rimba","role":"River Guardian","visualTraits":"Carved wooden staff, moss-trimmed cloak, steady lantern eyes"}]',
  '[{"episode":1,"title":"The Lantern Weaver","status":"awaiting_founder_approval"}]',
  '{"traditionalInspiration":"Malay river-lantern and rimba folklore motifs","originalFiction":"Sari, Pak Rimba, and the memory-thread lantern mechanic are 100% original creations"}',
  'active',
  'AG-CREAT-001',
  '2026-12-03T15:15:00Z',
  '2026-12-03T15:15:00Z'
);

-- 2. Mayurix Worlds Rights & Provenance Manifest
INSERT OR IGNORE INTO rights_manifests (
  id, business_unit_id, subject_type, license_type, source_url, author_or_licensor,
  commercial_use_allowed, model_terms_ref, attribution_text, public_domain_jurisdiction,
  sha256_digest, verification_status, verified_by_agent_id, created_at_utc, updated_at_utc
) VALUES (
  'RM-MAYURIX-G45-01',
  'MAYURIX',
  'content_item',
  'veloryn_original_clean_room',
  'internal://veloryn/mayurix/SB-MAYURIX-G45-01',
  'Veloryn Group — Mayurix Worlds (AG-CREAT-001)',
  1,
  'ffmpeg_tier1_zero_cost_v1',
  'Original Veloryn Group clean-room creation; zero third-party copyrighted assets.',
  NULL,
  '46afcd50e05027bf49a3d37c6ef8428a9e676416d37e25a09edd4e65e4269813',
  'verified',
  'AG-QA-001',
  '2026-12-03T15:15:00Z',
  '2026-12-03T15:15:00Z'
);

-- 3. Mayurix Worlds Content Item (Ready for Founder Visual QA & Hash-Bound Approval)
INSERT OR IGNORE INTO content_items (
  id, business_unit_id, format, title, status, series_id, script_ref,
  rights_manifest_ref, claims_manifest_ref, master_r2_key, master_sha256,
  caption_sha256, qa_state, approval_id, created_at_utc, updated_at_utc
) VALUES (
  'CNT-MAYURIX-G45-01',
  'MAYURIX',
  'vertical_short_1080x1920',
  'Hikayat Rimba Ep.1 — The Lantern Weaver (G4.5 Acceptance)',
  'awaiting_founder_approval',
  'SB-MAYURIX-G45-01',
  'SCRIPT-MAYURIX-G45-01',
  'RM-MAYURIX-G45-01',
  NULL,
  '/samples/mayurix_sample_1080x1920.mp4',
  '46afcd50e05027bf49a3d37c6ef8428a9e676416d37e25a09edd4e65e4269813',
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'passed',
  NULL,
  '2026-12-03T15:15:00Z',
  '2026-12-03T15:15:00Z'
);

-- 4. Mayurix Worlds Rendered Master Media Asset (1080x1920 H.264/AAC, RM0.00)
INSERT OR IGNORE INTO media_assets (
  id, business_unit_id, content_id, asset_type, storage_backend, storage_ref,
  sha256_digest, mime_type, byte_size, duration_ms, width_px, height_px,
  technical_metadata_json, rights_manifest_id, source_provider, cost_myr_sen, created_at_utc
) VALUES (
  'ASSET-MAYURIX-G45-01',
  'MAYURIX',
  'CNT-MAYURIX-G45-01',
  'master_mp4',
  'local_ci_artifact',
  '/samples/mayurix_sample_1080x1920.mp4',
  '46afcd50e05027bf49a3d37c6ef8428a9e676416d37e25a09edd4e65e4269813',
  'video/mp4',
  114482,
  4000,
  1080,
  1920,
  '{"codecVideo":"h264","codecAudio":"aac","widthPx":1080,"heightPx":1920,"fps":24,"durationMs":4000,"captionPlacementMode":"renderer_safe_area_generated","structuralValidationPassed":true,"visualQaStatus":"pending_human_visual_review","captionsVerified":false}',
  'RM-MAYURIX-G45-01',
  'ffmpeg_tier1_zero_cost',
  0,
  '2026-12-03T15:15:00Z'
);

-- 5. Skandora Picks Product Dossier (Strict Spec-Verified, Zero Fabricated Claims)
INSERT OR IGNORE INTO product_dossiers (
  id, business_unit_id, category, product_name, listing_id, listing_url,
  seller_ref, price_snapshot_myr_sen, commission_rate_bps, snapshot_at_utc,
  risks_and_refunds_json, claims_manifest_json, rights_status, verified_by_agent_id,
  created_at_utc, updated_at_utc
) VALUES (
  'PD-SKANDORA-G45-01',
  'SKANDORA',
  'desk_tech',
  'Anker Nano II 65W GaN USB-C Charger',
  'SHOPEE-MY-ANKER-65W-001',
  'https://shopee.com.my/product/anker-nano-ii-65w-gan',
  'Anker Official Store MY',
  14900,
  650,
  '2026-12-03T15:15:00Z',
  '{"returnPolicy":"15-day Shopee Mall return","warranty":"18-month official Anker MY warranty","disclosure":"Affiliate link — Skandora Picks may earn a commission at no extra cost to you."}',
  '[{"claimText":"65W single-port USB-C PD output (manufacturer specification)","evidenceRef":"SHOPEE-MY-ANKER-65W-001#spec-output","verified":true},{"claimText":"GaN II compact power architecture (manufacturer specification)","evidenceRef":"SHOPEE-MY-ANKER-65W-001#spec-gan","verified":true},{"claimText":"Affiliate disclosure included; zero fabricated hands-on purchase or test claims","evidenceRef":"POLICY-G4-SKANDORA-DISCLOSURE","verified":true}]',
  'verified',
  'AG-QA-001',
  '2026-12-03T15:15:00Z',
  '2026-12-03T15:15:00Z'
);

-- 6. Skandora Picks Rights & Provenance Manifest
INSERT OR IGNORE INTO rights_manifests (
  id, business_unit_id, subject_type, license_type, source_url, author_or_licensor,
  commercial_use_allowed, model_terms_ref, attribution_text, public_domain_jurisdiction,
  sha256_digest, verification_status, verified_by_agent_id, created_at_utc, updated_at_utc
) VALUES (
  'RM-SKANDORA-G45-01',
  'SKANDORA',
  'product_media',
  'affiliate_program_authorized_spec_summary',
  'https://shopee.com.my/product/anker-nano-ii-65w-gan',
  'Skandora Picks (AG-AFF-001) — Authorized Affiliate Listing Summary',
  1,
  'clean_room_spec_narration_v1',
  'Includes mandatory Malaysian/platform affiliate disclosure.',
  NULL,
  '46afcd50e05027bf49a3d37c6ef8428a9e676416d37e25a09edd4e65e4269813',
  'verified',
  'AG-QA-001',
  '2026-12-03T15:15:00Z',
  '2026-12-03T15:15:00Z'
);

-- 7. Skandora Picks Content Item (Prepared, Truthful Claims & Disclosure Verified)
INSERT OR IGNORE INTO content_items (
  id, business_unit_id, format, title, status, series_id, script_ref,
  rights_manifest_ref, claims_manifest_ref, master_r2_key, master_sha256,
  caption_sha256, qa_state, approval_id, created_at_utc, updated_at_utc
) VALUES (
  'CNT-SKANDORA-G45-01',
  'SKANDORA',
  'vertical_short_1080x1920',
  'Anker Nano II 65W GaN — Verified Desk Spec Breakdown (G4.5 Acceptance)',
  'shot_plan_ready',
  NULL,
  'SCRIPT-SKANDORA-G45-01',
  'RM-SKANDORA-G45-01',
  'PD-SKANDORA-G45-01',
  NULL,
  NULL,
  NULL,
  'passed',
  NULL,
  '2026-12-03T15:15:00Z',
  '2026-12-03T15:15:00Z'
);
