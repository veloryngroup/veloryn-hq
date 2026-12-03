-- Veloryn Group - Stage G4.5 Forward-Only Provenance Remediation
-- Fixes RM-MAYURIX-G45-01 source_url to use the canonical founder://original/ scheme
-- without modifying the already-applied 0012 migration or weakening rights validation.
-- Preserves CNT-MAYURIX-G45-01 in awaiting_founder_approval (never auto-approves).
PRAGMA foreign_keys = ON;

UPDATE rights_manifests
SET source_url = 'founder://original/veloryn/mayurix/SB-MAYURIX-G45-01',
    updated_at_utc = '2026-12-03T15:26:00Z'
WHERE id = 'RM-MAYURIX-G45-01'
  AND source_url = 'internal://veloryn/mayurix/SB-MAYURIX-G45-01';
