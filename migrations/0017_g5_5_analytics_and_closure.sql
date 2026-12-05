-- Veloryn Group - Stage G5.5 Analytics & Revenue Foundation + G5.3 Closure Checkpoints
-- Forward-only migration. Preserves G1-G5.3 controls, RM0.00 spend, and publishing-disabled invariants.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS affiliate_analytics_entries (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id = 'SKANDORA') REFERENCES business_units(id),
  social_account_id TEXT REFERENCES social_accounts(id),
  affiliate_link_id TEXT REFERENCES affiliate_links(id),
  merchant_platform TEXT NOT NULL CHECK(merchant_platform IN ('shopee_my', 'lazada_my', 'involve_asia', 'tiktok_shop')),
  source_mode TEXT NOT NULL CHECK(source_mode IN ('official_api', 'verified_csv_import', 'manual_entry')),
  sub_id TEXT,
  content_id TEXT REFERENCES content_items(id),
  clicks INTEGER NOT NULL DEFAULT 0 CHECK(clicks >= 0),
  conversions INTEGER NOT NULL DEFAULT 0 CHECK(conversions >= 0),
  commission_myr_sen INTEGER NOT NULL DEFAULT 0 CHECK(commission_myr_sen >= 0),
  commission_status TEXT NOT NULL DEFAULT 'pending' CHECK(commission_status IN ('pending', 'confirmed', 'rejected')),
  observed_or_estimated TEXT NOT NULL DEFAULT 'observed' CHECK(observed_or_estimated IN ('observed', 'estimated')),
  window_start_utc TEXT NOT NULL,
  window_end_utc TEXT NOT NULL,
  source_ref TEXT,
  imported_by_actor_id TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_aff_analytics_unit_platform ON affiliate_analytics_entries(business_unit_id, merchant_platform, created_at_utc);
CREATE INDEX IF NOT EXISTS idx_aff_analytics_subid ON affiliate_analytics_entries(sub_id);

CREATE TABLE IF NOT EXISTS external_integration_checkpoints (
  id TEXT PRIMARY KEY,
  stage TEXT NOT NULL,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id IN ('HQ', 'MAYURIX', 'SKANDORA')) REFERENCES business_units(id),
  integration_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  notes TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

INSERT OR IGNORE INTO external_integration_checkpoints (id, stage, business_unit_id, integration_key, status, notes, updated_at_utc) VALUES
('CHK-G53D-1-KYC', 'G5.3D-1', 'SKANDORA', 'shopee_my_payment_tax', 'PENDING_EXTERNAL_REVIEW', 'IC, Malaysian bank statement header, and LHDN TIN submitted on affiliate.shopee.com.my. Non-blocking; no KYC data stored in Veloryn.', '2026-12-05T05:42:00Z'),
('CHK-G53D-2-API', 'G5.3D-2', 'SKANDORA', 'lazada_my_open_api', 'DEFERRED', 'LazAffiliates MY active via ManualHandoffAdapter (Member 237620573); Open API deferred until automation volume justifies it.', '2026-12-05T06:26:00Z'),
('CHK-G53D-3-IA', 'G5.3D-3', 'SKANDORA', 'involve_asia', 'DEFERRED_ELIGIBILITY', 'INVOLVE_ASIA_STATUS = DEFERRED_ELIGIBILITY. Reverify current Involve Asia property rules when Skandora matures organically.', '2026-12-05T06:42:00Z'),
('CHK-G53D-4-TTS', 'G5.3D-4', 'SKANDORA', 'tiktok_shop_affiliate', 'DEFERRED_ELIGIBILITY', 'TikTok Shop Affiliate deferred until then-current creator eligibility requirements are satisfied.', '2026-12-05T06:42:00Z');
