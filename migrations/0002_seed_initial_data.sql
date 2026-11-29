-- Veloryn Group Canonical Initial Baseline Seed
-- Seed Business Units
INSERT OR IGNORE INTO business_units (id, display_name, legal_status, created_at_utc) VALUES
('HQ', 'Veloryn Group HQ', 'working_unverified', '2026-11-28T00:00:00Z'),
('MAYURIX', 'Mayurix Worlds', 'working_unverified', '2026-11-28T00:00:00Z'),
('SKANDORA', 'Skandora Picks', 'working_unverified', '2026-11-28T00:00:00Z');

-- Founder Capital (RM200.00 / 20,000 sen cumulative ceiling)
INSERT OR IGNORE INTO founder_capital (id, amount_myr_sen, receipt_ref, transaction_at_utc, created_at_utc) VALUES
('CAP-2026-11', 20000, 'BANK-REF-INIT', '2026-11-28T00:00:00Z', '2026-11-28T00:00:00Z');

-- 15 Canonical AI Workforce Roles
INSERT OR IGNORE INTO agents (id, department, role_name, reports_to, personality_json, prompt_version, permissions_json, lifecycle, created_at_utc) VALUES
('AG-COO-001', 'Executive', 'Chief Operating Officer', 'founder', '{"persona":"organized"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-STRAT-001', 'Strategy', 'Strategy Analyst', 'AG-COO-001', '{"persona":"analytical"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-CREAT-001', 'Creative', 'Creative Director', 'AG-COO-001', '{"persona":"visionary"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-HIST-001', 'Creative', 'Historical Story Editor', 'AG-CREAT-001', '{"persona":"scholarly"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-PROD-001', 'Production', 'Media Producer', 'AG-COO-001', '{"persona":"practical"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-DIST-001', 'Distribution', 'Growth & Publishing', 'AG-COO-001', '{"persona":"dynamic"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-COMM-001', 'Distribution', 'Community Steward', 'AG-DIST-001', '{"persona":"empathetic"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-AFF-001', 'Affiliate', 'Affiliate Researcher', 'AG-COO-001', '{"persona":"curator"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-FIN-001', 'Finance', 'Finance & Budget', 'founder', '{"persona":"meticulous"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-HR-001', 'HR', 'People & Culture', 'AG-COO-001', '{"persona":"coach"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-IT-001', 'IT', 'Reliability Engineer', 'AG-COO-001', '{"persona":"vigilant"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-RND-001', 'AI R&D', 'Model Intelligence', 'AG-COO-001', '{"persona":"innovator"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-QA-001', 'Quality', 'Quality & Compliance', 'founder', '{"persona":"uncompromising"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-BD-001', 'BD', 'Partnerships Analyst', 'AG-COO-001', '{"persona":"diplomatic"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z'),
('AG-AUD-001', 'Audit', 'Internal Auditor', 'founder', '{"persona":"independent"}', 'v1.0', '[]', 'active', '2026-11-28T00:00:00Z');

-- Initial Approved Golden Scenario Allowance Baseline
INSERT OR IGNORE INTO approvals (id, kind, business_unit_id, subject_id, subject_digest, scope_json, status, founder_actor_id, created_at_utc) VALUES
('APP-001', 'spend_allowance', 'HQ', 'ALW-TEST-001', 'DIGEST-A', '{}', 'approved', 'founder', '2026-11-28T00:00:00Z'),
('APP-MAYURIX-001', 'spend_allowance', 'MAYURIX', 'ALW-P1-001', 'DIGEST-M1', '{"max_spend_myr_sen":5000}', 'approved', 'founder', '2026-11-28T00:00:00Z'),
('APP-MAYURIX-002', 'spend_allowance', 'MAYURIX', 'ALW-P1-002', 'DIGEST-M2', '{"max_spend_myr_sen":5000}', 'approved', 'founder', '2026-11-28T00:00:00Z'),
('APP-SKANDORA-001', 'spend_allowance', 'SKANDORA', 'ALW-SKANDORA-001', 'DIGEST-S1', '{"max_spend_myr_sen":5000}', 'approved', 'founder', '2026-11-28T00:00:00Z'),
('APP-UNAPPROVED-001', 'spend_allowance', 'MAYURIX', 'ALW-UNAPPROVED-001', 'DIGEST-U1', '{}', 'pending', 'founder', '2026-11-28T00:00:00Z');

INSERT OR IGNORE INTO allowances (id, approval_id, business_unit_id, provider_id, model_set_json, purpose, period_start_utc, period_end_utc, total_ceiling_myr_sen, per_call_ceiling_myr_sen, reserved_myr_sen, actual_myr_sen, auto_renew, status) VALUES
('ALW-TEST-001', 'APP-001', 'HQ', 'gateway_mock', '["mock-text"]', 'G1 Baseline Allowance', '2026-11-28T00:00:00Z', '2026-12-05T00:00:00Z', 1000, 250, 0, 0, 0, 'active'),
('ALW-P1-001', 'APP-MAYURIX-001', 'MAYURIX', 'gateway_mock', '["mock-text"]', 'Mayurix Drama Generation Test', '2026-11-28T00:00:00Z', '2026-12-31T00:00:00Z', 5000, 1000, 0, 0, 0, 'active'),
('ALW-P1-002', 'APP-MAYURIX-002', 'MAYURIX', 'gateway_mock', '["mock-text"]', 'Mayurix Short Generation Test', '2026-11-28T00:00:00Z', '2026-12-31T00:00:00Z', 5000, 1000, 0, 0, 0, 'active'),
('ALW-SKANDORA-001', 'APP-SKANDORA-001', 'SKANDORA', 'gateway_mock', '["mock-text"]', 'Skandora Product Scraping Test', '2026-11-28T00:00:00Z', '2026-12-31T00:00:00Z', 5000, 1000, 0, 0, 0, 'active'),
('ALW-UNAPPROVED-001', 'APP-UNAPPROVED-001', 'MAYURIX', 'gateway_mock', '["mock-text"]', 'Unapproved Test Allowance', '2026-11-28T00:00:00Z', '2026-12-31T00:00:00Z', 5000, 1000, 0, 0, 0, 'active');
