-- Veloryn Group - Stage G5.1 Internal Integration Backbone
-- Forward-only migration. Preserves accepted G1-G4 controls, RM0.00 spend, and publishing-disabled invariants.
-- Strictly internal-only: zero external OAuth tokens, zero platform uploads, zero public publishing.
PRAGMA foreign_keys = ON;

-- 1. Enforce database-level notification deduplication
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedup_key ON notifications(dedup_key);

-- 2. Skandora Affiliate Link Preparation Structures (platform-agnostic, zero external API coupling)
CREATE TABLE IF NOT EXISTS affiliate_links (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id = 'SKANDORA') REFERENCES business_units(id),
  product_dossier_id TEXT NOT NULL REFERENCES product_dossiers(id),
  program_type TEXT NOT NULL DEFAULT 'platform_agnostic_verified_link',
  destination_url TEXT NOT NULL,
  disclosure_required INTEGER NOT NULL DEFAULT 1 CHECK(disclosure_required = 1),
  disclosure_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'prepared' CHECK(status IN ('prepared', 'verified', 'revoked')),
  created_by_agent_id TEXT NOT NULL DEFAULT 'AG-AFF-001' REFERENCES agents(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_aff_links_dossier ON affiliate_links(product_dossier_id, status);

-- 3. Internal Platform-Agnostic Distribution Packages (owned by AG-DIST-001)
CREATE TABLE IF NOT EXISTS distribution_packages (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id IN ('MAYURIX', 'SKANDORA')) REFERENCES business_units(id),
  content_id TEXT NOT NULL REFERENCES content_items(id),
  approval_id TEXT NOT NULL REFERENCES approvals(id),
  package_digest TEXT NOT NULL,
  rendition_sha256 TEXT NOT NULL,
  caption_sha256 TEXT NOT NULL,
  prepared_by_agent_id TEXT NOT NULL DEFAULT 'AG-DIST-001' REFERENCES agents(id),
  target_channel_type TEXT NOT NULL DEFAULT 'platform_agnostic_draft',
  affiliate_link_ref TEXT REFERENCES affiliate_links(id),
  disclosure_text TEXT,
  distribution_manifest_json TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'prepared' CHECK(status IN ('prepared', 'blocked_kill_switch', 'invalidated_hash_mismatch', 'cancelled')),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dist_pkg_content ON distribution_packages(content_id, status);
