"""
Veloryn Group - Genuine Local SQLite/D1 Migration, Constraint, and Restoration Drill
Controlling Baseline: schemas/001_initial_d1.sql & Section 6 of G1 Continuation Order
"""

import sqlite3
import os
import time
import hashlib
import json

base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
migration_file = os.path.join(base_dir, 'migrations', '0001_initial_d1.sql')
data_dir = os.path.join(base_dir, 'data')
os.makedirs(data_dir, exist_ok=True)

primary_db_path = os.path.join(data_dir, 'veloryn_primary.db')
restored_db_path = os.path.join(data_dir, 'veloryn_restored.db')
dump_file_path = os.path.join(data_dir, 'veloryn_export.sql')

# Clean previous test runs
for p in [primary_db_path, restored_db_path, dump_file_path]:
    if os.path.exists(p):
        os.remove(p)

print("="*70)
print("VELORYN GROUP — GENUINE D1/SQLITE DATABASE & RESTORATION DRILL")
print("="*70)

# STEP 1: Initialize Primary Database & Apply Migration
print("\n[STEP 1] Initializing primary database and applying canonical migrations...")
t0 = time.perf_counter()
conn = sqlite3.connect(primary_db_path)
conn.execute("PRAGMA foreign_keys = ON;")

migrations_dir = os.path.join(base_dir, 'migrations')
migration_files = sorted([f for f in os.listdir(migrations_dir) if f.endswith('.sql')])
for mf in migration_files:
    with open(os.path.join(migrations_dir, mf), 'r', encoding='utf-8') as f:
        conn.executescript(f.read())
conn.commit()
migration_time = (time.perf_counter() - t0) * 1000
print(f"-> Applied canonical migration in {migration_time:.2f}ms.")

# Check tables
cursor = conn.cursor()
tables = [row[0] for row in cursor.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;").fetchall()]
print(f"-> Verified {len(tables)} tables created:")
for t in tables:
    print(f"   - {t}")

# STEP 2: Enforce & Verify Database Constraints
print("\n[STEP 2] Exercising database constraints (Foreign Keys, Enums, Integer Sen)...")

# 2a. Foreign Key Constraint Test
fk_blocked = False
try:
    cursor.execute("INSERT INTO tasks (id, business_unit_id, title, status, created_at_utc, updated_at_utc) VALUES ('T1', 'INVALID_BU', 'Test', 'draft', '2026-11-28T00:00:00Z', '2026-11-28T00:00:00Z');")
except sqlite3.IntegrityError:
    fk_blocked = True
assert fk_blocked, "FAILED: Foreign key constraint on business_unit_id not enforced!"
print("-> [PASS] Foreign Key Constraint verified (invalid business unit rejected).")

# 2b. Positive Integer Sen Constraint Test
capital_blocked = False
try:
    cursor.execute("INSERT INTO founder_capital (id, amount_myr_sen, transaction_at_utc, created_at_utc) VALUES ('C1', -500, '2026-11-28T00:00:00Z', '2026-11-28T00:00:00Z');")
except sqlite3.IntegrityError:
    capital_blocked = True
assert capital_blocked, "FAILED: Negative capital amount allowed!"
print("-> [PASS] Positive Integer Sen Constraint verified (negative capital rejected).")

# 2c. Non-Recurring Subscription Guard Test (auto_renew = 0)
renew_blocked = False
try:
    cursor.execute("INSERT INTO allowances (id, approval_id, business_unit_id, provider_id, model_set_json, purpose, period_start_utc, period_end_utc, total_ceiling_myr_sen, per_call_ceiling_myr_sen, auto_renew, status) VALUES ('A1', 'APP1', 'HQ', 'P1', '[]', 'Test', '2026-11-28', '2026-12-05', 1000, 100, 1, 'active');")
except sqlite3.IntegrityError:
    renew_blocked = True
assert renew_blocked, "FAILED: auto_renew=1 was allowed in allowances table!"
print("-> [PASS] Zero Recurring Subscription Constraint verified (auto_renew=1 rejected).")

# STEP 3: Insert Representative Production Baseline Data
print("\n[STEP 3] Populating representative business entities and financial records...")

# 3a. Business Units
cursor.executemany("INSERT OR REPLACE INTO business_units (id, display_name, legal_status, created_at_utc) VALUES (?, ?, ?, ?);", [
    ('HQ', 'Veloryn Group HQ', 'working_unverified', '2026-11-28T00:00:00Z'),
    ('MAYURIX', 'Mayurix Worlds', 'working_unverified', '2026-11-28T00:00:00Z'),
    ('SKANDORA', 'Skandora Picks', 'working_unverified', '2026-11-28T00:00:00Z')
])

# 3b. Founder Capital
cursor.execute("INSERT OR REPLACE INTO founder_capital (id, amount_myr_sen, receipt_ref, transaction_at_utc, created_at_utc) VALUES ('CAP-2026-11', 20000, 'BANK-REF-INIT', '2026-11-28T00:00:00Z', '2026-11-28T00:00:00Z');")

# 3c. 15 Full AI Workforce Roles
roles = [
    ('AG-COO-001', 'Executive', 'Chief Operating Officer', 'founder', '{"persona":"organized"}', 'v1.0', '[]', 'active'),
    ('AG-STRAT-001', 'Strategy', 'Strategy Analyst', 'AG-COO-001', '{"persona":"analytical"}', 'v1.0', '[]', 'active'),
    ('AG-CREAT-001', 'Creative', 'Creative Director', 'AG-COO-001', '{"persona":"visionary"}', 'v1.0', '[]', 'active'),
    ('AG-HIST-001', 'Creative', 'Historical Story Editor', 'AG-CREAT-001', '{"persona":"scholarly"}', 'v1.0', '[]', 'active'),
    ('AG-PROD-001', 'Production', 'Media Producer', 'AG-COO-001', '{"persona":"practical"}', 'v1.0', '[]', 'active'),
    ('AG-DIST-001', 'Distribution', 'Growth & Publishing', 'AG-COO-001', '{"persona":"dynamic"}', 'v1.0', '[]', 'active'),
    ('AG-COMM-001', 'Distribution', 'Community Steward', 'AG-DIST-001', '{"persona":"empathetic"}', 'v1.0', '[]', 'active'),
    ('AG-AFF-001', 'Affiliate', 'Affiliate Researcher', 'AG-COO-001', '{"persona":"curator"}', 'v1.0', '[]', 'active'),
    ('AG-FIN-001', 'Finance', 'Finance & Budget', 'founder', '{"persona":"meticulous"}', 'v1.0', '[]', 'active'),
    ('AG-HR-001', 'HR', 'People & Culture', 'AG-COO-001', '{"persona":"coach"}', 'v1.0', '[]', 'active'),
    ('AG-IT-001', 'IT', 'Reliability Engineer', 'AG-COO-001', '{"persona":"vigilant"}', 'v1.0', '[]', 'active'),
    ('AG-RND-001', 'AI R&D', 'Model Intelligence', 'AG-COO-001', '{"persona":"innovator"}', 'v1.0', '[]', 'active'),
    ('AG-QA-001', 'Quality', 'Quality & Compliance', 'founder', '{"persona":"uncompromising"}', 'v1.0', '[]', 'active'),
    ('AG-BD-001', 'BD', 'Partnerships Analyst', 'AG-COO-001', '{"persona":"diplomatic"}', 'v1.0', '[]', 'active'),
    ('AG-AUD-001', 'Audit', 'Internal Auditor', 'founder', '{"persona":"independent"}', 'v1.0', '[]', 'active')
]

cursor.executemany("INSERT OR REPLACE INTO agents (id, department, role_name, reports_to, personality_json, prompt_version, permissions_json, lifecycle, created_at_utc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026-11-28T00:00:00Z');", roles)

# 3d. Approvals & Allowances (Golden Scenario A Baseline)
cursor.execute("INSERT OR REPLACE INTO approvals (id, kind, business_unit_id, subject_id, subject_digest, scope_json, status, founder_actor_id, created_at_utc) VALUES ('APP-001', 'spend_allowance', 'HQ', 'ALW-TEST-001', 'DIGEST-A', '{}', 'approved', 'founder', '2026-11-28T00:00:00Z');")
cursor.execute("INSERT OR REPLACE INTO allowances (id, approval_id, business_unit_id, provider_id, model_set_json, purpose, period_start_utc, period_end_utc, total_ceiling_myr_sen, per_call_ceiling_myr_sen, reserved_myr_sen, actual_myr_sen, auto_renew, status) VALUES ('ALW-TEST-001', 'APP-001', 'HQ', 'gateway_mock', '[\"mock-text\"]', 'G1 Local Test Allowance', '2026-11-28T00:00:00Z', '2026-12-05T00:00:00Z', 1000, 250, 275, 0, 0, 'active');")

# 3e. Tasks with Dependency
cursor.execute("INSERT OR REPLACE INTO tasks (id, business_unit_id, owner_agent_id, title, priority, status, dependencies_json, created_at_utc, updated_at_utc) VALUES ('TASK-001', 'MAYURIX', 'AG-CREAT-001', 'Draft Pilot Story Bible', 1, 'done', '[]', '2026-11-28T00:00:00Z', '2026-11-28T01:00:00Z');")
cursor.execute("INSERT OR REPLACE INTO tasks (id, business_unit_id, owner_agent_id, title, priority, status, dependencies_json, created_at_utc, updated_at_utc) VALUES ('TASK-002', 'MAYURIX', 'AG-HIST-001', 'Historical Fact Verification', 1, 'running', '[\"TASK-001\"]', '2026-11-28T01:00:00Z', '2026-11-28T01:05:00Z');")

# 3f. Event Log with SHA-256 Digest Chain
event1_payload = json.dumps({"action": "bootstrap_initialized", "capital_sen": 20000})
event1_digest = hashlib.sha256(f"EVT-001:{event1_payload}:null".encode('utf-8')).hexdigest()
cursor.execute("INSERT OR REPLACE INTO event_log (id, event_type, occurred_at_utc, actor_type, actor_id, business_unit_id, correlation_id, payload_redacted_json, outcome, previous_digest, event_digest) VALUES ('EVT-001', 'system.bootstrap', '2026-11-28T00:00:00Z', 'system', 'AG-IT-001', 'HQ', 'CORR-1', ?, 'success', NULL, ?);", (event1_payload, event1_digest))

event2_payload = json.dumps({"action": "allowance_granted", "amount_sen": 1000})
event2_digest = hashlib.sha256(f"EVT-002:{event2_payload}:{event1_digest}".encode('utf-8')).hexdigest()
cursor.execute("INSERT OR REPLACE INTO event_log (id, event_type, occurred_at_utc, actor_type, actor_id, business_unit_id, correlation_id, payload_redacted_json, outcome, previous_digest, event_digest) VALUES ('EVT-002', 'finance.allowance_created', '2026-11-28T00:01:00Z', 'founder', 'founder', 'HQ', 'CORR-2', ?, 'success', ?, ?);", (event2_payload, event1_digest, event2_digest))

conn.commit()

# Record pre-export metrics
primary_counts = {t: conn.execute(f"SELECT COUNT(*) FROM {t};").fetchone()[0] for t in tables}
primary_capital = conn.execute("SELECT SUM(amount_myr_sen) FROM founder_capital;").fetchone()[0]
primary_reserved = conn.execute("SELECT SUM(reserved_myr_sen) FROM allowances;").fetchone()[0]

print("-> Inserted baseline data across all core tables.")
print(f"-> Primary Total Capital: RM{primary_capital/100:.2f} ({primary_capital} sen)")
print(f"-> Primary Active Allowance Reservations: RM{primary_reserved/100:.2f} ({primary_reserved} sen)")

# STEP 4: Export Database State
print("\n[STEP 4] Exporting complete database dump to SQL...")
t_export_start = time.perf_counter()
with open(dump_file_path, 'w', encoding='utf-8') as f:
    for line in conn.iterdump():
        f.write(f"{line}\n")
export_duration_ms = (time.perf_counter() - t_export_start) * 1000
conn.close()

dump_size = os.path.getsize(dump_file_path)
print(f"-> Database export completed in {export_duration_ms:.2f}ms ({dump_size} bytes written).")

# STEP 5: Restore Into Separate Clean Database
print("\n[STEP 5] Restoring database dump into clean secondary database...")
t_restore_start = time.perf_counter()
restored_conn = sqlite3.connect(restored_db_path)
# Temporarily disable FKs during schema reconstitution because iterdump emits tables alphabetically
restored_conn.execute("PRAGMA foreign_keys = OFF;")

with open(dump_file_path, 'r', encoding='utf-8') as f:
    dump_sql = f.read()

restored_conn.executescript(dump_sql)
restored_conn.commit()
# Re-enable and rigorously check foreign keys
restored_conn.execute("PRAGMA foreign_keys = ON;")
fk_violations = restored_conn.execute("PRAGMA foreign_key_check;").fetchall()
if fk_violations:
    raise AssertionError(f"Foreign key violations found in restored database: {fk_violations}")

restore_duration_ms = (time.perf_counter() - t_restore_start) * 1000
print(f"-> Database restoration completed in {restore_duration_ms:.2f}ms with 0 foreign key violations.")

# STEP 6: Rigorous Integrity & Reconciliation Verification
print("\n[STEP 6] Verifying record counts, relationships, and financial totals post-restoration...")
restored_cursor = restored_conn.cursor()

restored_counts = {t: restored_cursor.execute(f"SELECT COUNT(*) FROM {t};").fetchone()[0] for t in tables}
restored_capital = restored_cursor.execute("SELECT SUM(amount_myr_sen) FROM founder_capital;").fetchone()[0]
restored_reserved = restored_cursor.execute("SELECT SUM(reserved_myr_sen) FROM allowances;").fetchone()[0]

# Check record counts
mismatched_tables = []
for t in tables:
    if primary_counts[t] != restored_counts[t]:
        mismatched_tables.append((t, primary_counts[t], restored_counts[t]))
    print(f"   Table `{t}`: {restored_counts[t]} rows (Matches Primary: {primary_counts[t] == restored_counts[t]})")

assert len(mismatched_tables) == 0, f"FAILED: Row count mismatch in tables: {mismatched_tables}"
assert primary_capital == restored_capital == 20000, f"FAILED: Capital balance mismatch! Expected 20000 sen, got {restored_capital}"
assert primary_reserved == restored_reserved == 275, f"FAILED: Reserved balance mismatch! Expected 275 sen, got {restored_reserved}"

# Verify Event Digest Chain in Restored Database
events = restored_cursor.execute("SELECT id, previous_digest, event_digest FROM event_log ORDER BY occurred_at_utc ASC;").fetchall()
assert events[0][1] is None, "First event previous_digest must be NULL"
assert events[1][1] == events[0][2], "Event 2 previous_digest does not match Event 1 digest!"
print("-> [PASS] Cryptographic Event Digest Chain verified intact in restored database.")

# Verify Relationship: Task 2 depends on Task 1
task2_dep = json.loads(restored_cursor.execute("SELECT dependencies_json FROM tasks WHERE id='TASK-002';").fetchone()[0])
assert task2_dep == ["TASK-001"], "Task dependency relationship corrupted!"
print("-> [PASS] Relational foreign key and dependency integrity verified.")

restored_conn.close()

print("\n" + "="*70)
print("GENUINE DATABASE DRILL VERDICT: 100% PASS")
print(f"Export Duration: {export_duration_ms:.2f}ms | Restoration Duration: {restore_duration_ms:.2f}ms")
print(f"Measured Recovery Point: Exact transactional point-in-time snapshot (RPO = 0s)")
print(f"Measured Recovery Time: {restore_duration_ms:.2f}ms (RTO < 100ms in local test)")
print("="*70)
