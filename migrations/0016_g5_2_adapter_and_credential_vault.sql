-- Veloryn Group - Stage G5.2 External Adapter & Credential Architecture
-- Forward-only migration. Preserves G1-G5.1 controls, RM0.00 spend, and publishing-disabled invariants.
-- Zero plaintext tokens in D1; zero real external credentials; mock/sandbox architecture only.
PRAGMA foreign_keys = ON;

-- 1. OAuth 2.0 Authorization Code + PKCE Single-Use Session Store
CREATE TABLE IF NOT EXISTS oauth_sessions (
  state TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  code_verifier_iv_b64 TEXT NOT NULL,
  code_verifier_ciphertext_b64 TEXT NOT NULL,
  business_unit_id TEXT NOT NULL CHECK(business_unit_id IN ('HQ', 'MAYURIX', 'SKANDORA')) REFERENCES business_units(id),
  platform TEXT NOT NULL,
  account_id TEXT REFERENCES social_accounts(id),
  redirect_uri TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  expires_at_utc TEXT NOT NULL,
  used_at_utc TEXT,
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_oauth_sessions_expiry ON oauth_sessions(expires_at_utc);

-- 2. AES-256-GCM Encrypted Token Vault (Zero Plaintext Tokens in D1)
CREATE TABLE IF NOT EXISTS encrypted_token_vault (
  id TEXT PRIMARY KEY,
  social_account_id TEXT NOT NULL REFERENCES social_accounts(id),
  business_unit_id TEXT NOT NULL CHECK(business_unit_id IN ('HQ', 'MAYURIX', 'SKANDORA')) REFERENCES business_units(id),
  platform TEXT NOT NULL,
  key_version TEXT NOT NULL DEFAULT 'v1',
  iv_b64 TEXT NOT NULL,
  ciphertext_b64 TEXT NOT NULL,
  token_expires_at_utc TEXT,
  rotated_at_utc TEXT,
  revoked_at_utc TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'rotated', 'revoked')),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_token_vault_account ON encrypted_token_vault(social_account_id, status);

-- 3. Enforce Database-Level Duplicate-Publication Prevention per Approved Rendition + Account
CREATE UNIQUE INDEX IF NOT EXISTS idx_publications_dedup_rendition_account
  ON publications(rendition_sha256, social_account_id);
