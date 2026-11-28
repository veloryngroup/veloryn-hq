# RUNBOOK: DISASTER RECOVERY & D1 DATABASE RESTORATION

## 1. Objective & Target Service Levels
- **Recovery Point Objective (RPO)**: <= 1 hour for high-value financial ledger and approval records.
- **Recovery Time Objective (RTO)**: <= 8 hours to restore staging/production to operational status.

## 2. Automated Backup Cadence
1. D1 daily automated backup snapshot executed at 00:00 UTC (08:00 MYT).
2. SQL export retained in private, encrypted R2 backup bucket (`veloryn-backups-d1`).
3. 7 daily snapshots + 4 weekly snapshots retained.

## 3. Restoration Procedure
1. Identify the latest clean snapshot timestamp.
2. If D1 database is corrupted, execute:
   ```bash
   npx wrangler d1 execute veloryn-staging-d1 --file=./backups/d1_snapshot_latest.sql
   ```
3. Run verification suite:
   ```bash
   node ./scripts/run_tests.js
   ```
4. Verify financial balances match pre-incident ledger state:
   ```bash
   curl -H "Authorization: Bearer <TOKEN>" https://staging-api.veloryn.workers.dev/api/v1/finance/summary
   ```
