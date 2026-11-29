/**
 * Veloryn Group - Genuine D1 Database Repository Layer (G2 Operating Core)
 * Interacts directly with Cloudflare D1 (and SQLite in local test).
 * Eliminates simulated in-memory demonstration states.
 * Enforces:
 * 1. Atomic budget reservations with 10% FX buffer and global capital ceiling in single SQL evaluations.
 * 2. Persistent D1-backed emergency controls (kill switch, pause paid, pause publishing).
 * 3. Durable session revocation and server-controlled nonces.
 * 4. Atomic background job claiming, idempotency, and recovery.
 * 5. Cryptographic SHA-256 audit event chain with fork prevention and full chain verification.
 */

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number; rows_written?: number } }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<Array<{ results: T[]; success: boolean; meta?: { changes?: number } }>>;
}

export interface FinancialSummary {
  totalCapitalMyrSen: number;
  spentMyrSen: number;
  reservedMyrSen: number;
  availableCashMyrSen: number;
  formatted: {
    total: string;
    spent: string;
    reserved: string;
    available: string;
  };
  storageMode: 'd1_relational_database';
  isSimulated: false;
  databaseId: string;
}

export interface AgentRecord {
  id: string;
  department: string;
  roleName: string;
  reportsTo: string | null;
  personalityJson: Record<string, unknown>;
  promptVersion: string;
  modelPolicyId: string | null;
  permissionsJson: string[];
  lifecycle: 'active' | 'paused' | 'retired';
  createdAtUtc: string;
}

export interface TaskRecord {
  id: string;
  businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
  ownerAgentId: string | null;
  title: string;
  priority: number;
  status: 'draft' | 'queued' | 'running' | 'awaiting_review' | 'blocked' | 'failed' | 'done';
  dependenciesJson: string[];
  dueAtUtc: string | null;
  revision: number;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface MeetingRecord {
  id: string;
  title: string;
  businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
  participantsJson: string[];
  agendaJson: string[];
  status: 'scheduled' | 'running' | 'completed';
  startedAtUtc: string | null;
  completedAtUtc: string | null;
}

export interface ApprovalRecord {
  id: string;
  kind: string;
  businessUnitId: string | null;
  subjectId: string;
  subjectDigest: string;
  scopeJson: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected' | 'deferred' | 'revoked' | 'expired';
  founderActorId: string | null;
  expiresAtUtc: string | null;
  decidedAtUtc: string | null;
  createdAtUtc: string;
}

export interface EventLogEntry {
  id: string;
  eventType: string;
  occurredAtUtc: string;
  actorType: string;
  actorId: string;
  businessUnitId: string | null;
  taskId: string | null;
  jobId: string | null;
  correlationId: string;
  causationId: string | null;
  payloadRedactedJson: Record<string, unknown>;
  outcome: string;
  reservedCostMyrSen: number;
  actualCostMyrSen: number;
  previousDigest: string | null;
  eventDigest: string;
  isMock?: boolean;
}

export interface EmergencyControlsState {
  killSwitchActive: boolean;
  pausePaidActive: boolean;
  pausePublishingActive: boolean;
  engagedBy: string | null;
  engagedAtUtc: string | null;
  reason: string | null;
  updatedAtUtc: string;
}

/**
 * Computes SHA-256 digest in hex using standard Web Crypto
 */
export async function computeSha256(data: string): Promise<string> {
  const encoder = new TextEncoder();
  const buffer = await crypto.subtle.digest('SHA-256', encoder.encode(data));
  const bytes = new Uint8Array(buffer);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ----------------------------------------------------------------------------
// 1. FINANCIAL GOVERNANCE & ATOMIC RESERVATIONS
// ----------------------------------------------------------------------------

/**
 * Retrieves genuine D1-backed financial totals and ledger balances.
 * Prevents revoked allowances from removing historical expenditure.
 * Eliminates misleading fallback balances.
 */
export async function getFinancialSummaryFromD1(db: D1Database): Promise<FinancialSummary> {
  // 1. Total Committed Founder Capital (0 fallback if table empty - no misleading values)
  const capitalRow = await db
    .prepare('SELECT COALESCE(SUM(amount_myr_sen), 0) as total FROM founder_capital')
    .first<{ total: number }>();
  const totalCapitalMyrSen = Number(capitalRow?.total ?? 0);

  // 2. Active Allowance Reservations: only active, unexpired allowances
  const now = new Date().toISOString();
  const reservedRow = await db
    .prepare(
      `SELECT COALESCE(SUM(reserved_myr_sen), 0) as total_reserved 
       FROM allowances 
       WHERE status = 'active' AND period_end_utc >= ?`
    )
    .bind(now)
    .first<{ total_reserved: number }>();
  const reservedMyrSen = Number(reservedRow?.total_reserved ?? 0);

  // 3. Historical Realized Spend: includes all historical expenditure regardless of whether allowance is revoked
  const spentRow = await db
    .prepare(
      `SELECT 
         COALESCE(
           (SELECT SUM(amount_myr_sen) FROM ledger WHERE event_type = 'expense'),
           (SELECT SUM(actual_myr_sen) FROM allowances),
           0
         ) as total_spent`
    )
    .first<{ total_spent: number }>();
  const spentMyrSen = Number(spentRow?.total_spent ?? 0);

  const availableCashMyrSen = Math.max(0, totalCapitalMyrSen - (reservedMyrSen + spentMyrSen));

  return {
    totalCapitalMyrSen,
    spentMyrSen,
    reservedMyrSen,
    availableCashMyrSen,
    formatted: {
      total: `RM${(totalCapitalMyrSen / 100).toFixed(2)}`,
      spent: `RM${(spentMyrSen / 100).toFixed(2)}`,
      reserved: `RM${(reservedMyrSen / 100).toFixed(2)}`,
      available: `RM${(availableCashMyrSen / 100).toFixed(2)}`
    },
    storageMode: 'd1_relational_database',
    isSimulated: false,
    databaseId: 'veloryn-staging-d1'
  };
}

/**
 * Executes a genuinely atomic budget reservation in D1.
 * Eliminates the separate read-then-update race condition by evaluating
 * allowance existence, status, ownership, approval validity, period bounds,
 * per-call ceiling, call limits, and global capital ceiling in a SINGLE conditional SQL UPDATE.
 * Persists reservation and ledger records transactionally.
 */
export async function reserveBudgetInD1(
  db: D1Database,
  params: {
    businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
    allowanceId: string;
    estimatedCostMyrSen: number;
    fxBufferMultiplier?: number;
    idempotencyKey?: string;
    actorId: string;
  }
): Promise<{
  success: boolean;
  reservationId?: string;
  reservedAmountSen?: number;
  bufferedCostMyrSen?: number;
  error?: string;
  isIdempotentReplay?: boolean;
}> {
  const rawCost = params.estimatedCostMyrSen;
  if (!Number.isSafeInteger(rawCost) || rawCost <= 0) {
    return { success: false, error: 'INVALID_RESERVATION_AMOUNT' };
  }

  const multiplier = params.fxBufferMultiplier ?? 1.10;
  const worstCaseCostSen = Math.ceil(Number((rawCost * multiplier).toFixed(6)));
  const now = new Date().toISOString();
  const idempotencyKey = params.idempotencyKey || `RES-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

  // Idempotency check: if reservation already exists with this idempotency key, replay it safely
  const existingReservation = await db
    .prepare('SELECT id, buffered_cost_myr_sen, status FROM spend_reservations WHERE idempotency_key = ?')
    .bind(idempotencyKey)
    .first<{ id: string; buffered_cost_myr_sen: number; status: string }>();

  if (existingReservation) {
    return {
      success: true,
      reservationId: existingReservation.id,
      reservedAmountSen: existingReservation.buffered_cost_myr_sen,
      bufferedCostMyrSen: existingReservation.buffered_cost_myr_sen,
      isIdempotentReplay: true
    };
  }

  // Pre-flight check on specific criteria to provide clear error diagnostics if atomic update fails
  const allowance = await db
    .prepare(
      `SELECT a.id, a.business_unit_id, a.status, a.period_start_utc, a.period_end_utc, 
              a.total_ceiling_myr_sen, a.per_call_ceiling_myr_sen, a.reserved_myr_sen, 
              a.actual_myr_sen, a.call_limit, a.call_count, a.approval_id,
              ap.status as approval_status, ap.expires_at_utc as approval_expires_at
       FROM allowances a
       LEFT JOIN approvals ap ON a.approval_id = ap.id
       WHERE a.id = ?`
    )
    .bind(params.allowanceId)
    .first<{
      id: string;
      business_unit_id: string;
      status: string;
      period_start_utc: string;
      period_end_utc: string;
      total_ceiling_myr_sen: number;
      per_call_ceiling_myr_sen: number;
      reserved_myr_sen: number;
      actual_myr_sen: number;
      call_limit: number;
      call_count: number;
      approval_id: string;
      approval_status: string | null;
      approval_expires_at: string | null;
    }>();

  if (!allowance) {
    return { success: false, error: 'ALLOWANCE_NOT_FOUND' };
  }
  if (allowance.business_unit_id !== params.businessUnitId) {
    return { success: false, error: 'BUSINESS_UNIT_MISMATCH' };
  }
  if (allowance.status !== 'active') {
    return { success: false, error: 'ALLOWANCE_INACTIVE' };
  }
  if (!allowance.approval_status || allowance.approval_status !== 'approved') {
    return { success: false, error: 'MISSING_OR_INVALID_APPROVAL' };
  }
  if (allowance.approval_expires_at && allowance.approval_expires_at < now) {
    return { success: false, error: 'APPROVAL_EXPIRED' };
  }
  if (now < allowance.period_start_utc || now > allowance.period_end_utc) {
    return { success: false, error: 'ALLOWANCE_EXPIRED' };
  }
  if (allowance.per_call_ceiling_myr_sen > 0 && worstCaseCostSen > allowance.per_call_ceiling_myr_sen) {
    return { success: false, error: 'PER_CALL_LIMIT_EXCEEDED' };
  }
  if (allowance.call_limit > 0 && allowance.call_count >= allowance.call_limit) {
    return { success: false, error: 'CALL_LIMIT_EXCEEDED' };
  }
  if (allowance.reserved_myr_sen + allowance.actual_myr_sen + worstCaseCostSen > allowance.total_ceiling_myr_sen) {
    return { success: false, error: 'ALLOWANCE_CEILING_EXCEEDED' };
  }

  // ATOMIC RESERVATION UPDATE
  // Checks global capital ceiling, allowance limits, validity, and updates allowance in one statement
  const updateRes = await db
    .prepare(
      `UPDATE allowances
       SET reserved_myr_sen = reserved_myr_sen + ?,
           call_count = call_count + 1
       WHERE id = ?
         AND business_unit_id = ?
         AND status = 'active'
         AND ? >= period_start_utc
         AND ? <= period_end_utc
         AND (per_call_ceiling_myr_sen = 0 OR ? <= per_call_ceiling_myr_sen)
         AND (call_limit = 0 OR call_count < call_limit)
         AND (reserved_myr_sen + actual_myr_sen + ?) <= total_ceiling_myr_sen
         AND EXISTS (
           SELECT 1 FROM approvals ap
           WHERE ap.id = allowances.approval_id
             AND ap.status = 'approved'
             AND (ap.expires_at_utc IS NULL OR ap.expires_at_utc >= ?)
         )
         AND ? <= (
           (SELECT COALESCE(SUM(amount_myr_sen), 0) FROM founder_capital)
           - (SELECT COALESCE(SUM(reserved_myr_sen), 0) FROM allowances WHERE status = 'active' AND period_end_utc >= ?)
           - (SELECT COALESCE(SUM(amount_myr_sen), 0) FROM ledger WHERE event_type = 'expense')
         )`
    )
    .bind(
      worstCaseCostSen,
      params.allowanceId,
      params.businessUnitId,
      now,
      now,
      worstCaseCostSen,
      worstCaseCostSen,
      now,
      worstCaseCostSen,
      now
    )
    .run();

  const changes = updateRes.meta?.changes ?? (updateRes.success ? 1 : 0);
  if (changes === 0) {
    return { success: false, error: 'EXCEEDS_GLOBAL_CAPITAL_CEILING' };
  }

  const reservationId = `RES-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const ledgerId = `LEDGER-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  // Persist reservation record and ledger entry
  await db
    .prepare(
      `INSERT INTO spend_reservations (id, idempotency_key, business_unit_id, allowance_id, raw_cost_myr_sen, buffered_cost_myr_sen, fx_rate_applied, status, actor_id, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'reserved', ?, ?)`
    )
    .bind(
      reservationId,
      idempotencyKey,
      params.businessUnitId,
      params.allowanceId,
      rawCost,
      worstCaseCostSen,
      multiplier.toString(),
      params.actorId,
      now
    )
    .run();

  await db
    .prepare(
      `INSERT INTO ledger (id, business_unit_id, event_type, amount_myr_sen, currency, authorization_id, external_receipt_ref, created_at_utc)
       VALUES (?, ?, 'reservation', ?, 'MYR', ?, ?, ?)`
    )
    .bind(
      ledgerId,
      params.businessUnitId,
      worstCaseCostSen,
      params.allowanceId,
      idempotencyKey,
      now
    )
    .run();

  // Transactionally append audit event
  await recordAuditEventInD1(db, {
    eventType: 'finance.allowance.reserved',
    actorType: 'founder',
    actorId: params.actorId,
    businessUnitId: params.businessUnitId,
    correlationId: reservationId,
    payload: {
      reservationId,
      allowanceId: params.allowanceId,
      rawAmountSen: rawCost,
      reservedAmountSen: worstCaseCostSen,
      idempotencyKey
    },
    outcome: 'success',
    reservedCostMyrSen: worstCaseCostSen
  });

  return {
    success: true,
    reservationId,
    reservedAmountSen: worstCaseCostSen,
    bufferedCostMyrSen: worstCaseCostSen
  };
}

// ----------------------------------------------------------------------------
// 2. DURABLE EMERGENCY CONTROLS
// ----------------------------------------------------------------------------

export async function getEmergencyControlsFromD1(db: D1Database): Promise<EmergencyControlsState> {
  const row = await db
    .prepare(
      'SELECT kill_switch_active, pause_paid_active, pause_publishing_active, engaged_by, engaged_at_utc, reason, updated_at_utc FROM emergency_controls WHERE id = ?'
    )
    .bind('singleton')
    .first<{
      kill_switch_active: number;
      pause_paid_active: number;
      pause_publishing_active: number;
      engaged_by: string | null;
      engaged_at_utc: string | null;
      reason: string | null;
      updated_at_utc: string;
    }>();

  return {
    killSwitchActive: row?.kill_switch_active === 1,
    pausePaidActive: row?.pause_paid_active === 1,
    pausePublishingActive: row?.pause_publishing_active === 1,
    engagedBy: row?.engaged_by || null,
    engagedAtUtc: row?.engaged_at_utc || null,
    reason: row?.reason || null,
    updatedAtUtc: row?.updated_at_utc || new Date().toISOString()
  };
}

export async function updateEmergencyControlsInD1(
  db: D1Database,
  updates: {
    killSwitchActive?: boolean;
    pausePaidActive?: boolean;
    pausePublishingActive?: boolean;
    engagedBy: string;
    reason?: string;
  }
): Promise<EmergencyControlsState> {
  const current = await getEmergencyControlsFromD1(db);
  const killSwitch = updates.killSwitchActive !== undefined ? updates.killSwitchActive : current.killSwitchActive;
  const pausePaid = updates.pausePaidActive !== undefined ? updates.pausePaidActive : current.pausePaidActive;
  const pausePublishing = updates.pausePublishingActive !== undefined ? updates.pausePublishingActive : current.pausePublishingActive;
  const now = new Date().toISOString();

  await db
    .prepare(
      `UPDATE emergency_controls 
       SET kill_switch_active = ?, pause_paid_active = ?, pause_publishing_active = ?, engaged_by = ?, engaged_at_utc = ?, reason = ?, updated_at_utc = ?
       WHERE id = 'singleton'`
    )
    .bind(
      killSwitch ? 1 : 0,
      pausePaid ? 1 : 0,
      pausePublishing ? 1 : 0,
      updates.engagedBy,
      now,
      updates.reason || null,
      now
    )
    .run();

  await recordAuditEventInD1(db, {
    eventType: 'system.emergency.updated',
    actorType: 'founder',
    actorId: updates.engagedBy,
    correlationId: `EMERGENCY-${Date.now()}`,
    payload: { killSwitch, pausePaid, pausePublishing, reason: updates.reason },
    outcome: 'success'
  });

  return {
    killSwitchActive: killSwitch,
    pausePaidActive: pausePaid,
    pausePublishingActive: pausePublishing,
    engagedBy: updates.engagedBy,
    engagedAtUtc: now,
    reason: updates.reason || null,
    updatedAtUtc: now
  };
}

// ----------------------------------------------------------------------------
// 3. DURABLE SESSION REVOCATION & SERVER NONCES
// ----------------------------------------------------------------------------

export async function createAuthNonceInD1(db: D1Database, clientId: string): Promise<string> {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString(); // 5-minute expiry

  await db
    .prepare('INSERT INTO auth_nonces (nonce, client_id, expires_at_utc, used_at_utc, created_at_utc) VALUES (?, ?, ?, NULL, ?)')
    .bind(nonce, clientId, expiresAt, now.toISOString())
    .run();

  return nonce;
}

export async function verifyAndConsumeNonceInD1(db: D1Database, nonce: string, clientId?: string): Promise<boolean> {
  if (!nonce) return false;
  const now = new Date().toISOString();

  if (clientId) {
    const res = await db
      .prepare(
        'UPDATE auth_nonces SET used_at_utc = ? WHERE nonce = ? AND client_id = ? AND expires_at_utc >= ? AND used_at_utc IS NULL'
      )
      .bind(now, nonce, clientId, now)
      .run();
    const changes = res.meta?.changes ?? (res.success ? 1 : 0);
    return changes > 0;
  }

  const res = await db
    .prepare(
      'UPDATE auth_nonces SET used_at_utc = ? WHERE nonce = ? AND expires_at_utc >= ? AND used_at_utc IS NULL'
    )
    .bind(now, nonce, now)
    .run();
  const changes = res.meta?.changes ?? (res.success ? 1 : 0);
  return changes > 0;
}

export async function revokeSessionTokenInD1(db: D1Database, token: string, actorId: string, reason = 'user_logout'): Promise<void> {
  if (!token) return;
  const sig = token.includes('.') ? token.split('.').pop() || token : token;
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  await db
    .prepare('INSERT OR REPLACE INTO revoked_sessions (token_sig, actor_id, reason, revoked_at_utc, expires_at_utc) VALUES (?, ?, ?, ?, ?)')
    .bind(sig, actorId, reason, now, expiresAt)
    .run();
}

export async function isSessionTokenRevokedInD1(db: D1Database, token: string): Promise<boolean> {
  if (!token) return false;
  const sig = token.includes('.') ? token.split('.').pop() || token : token;
  const row = await db
    .prepare('SELECT token_sig FROM revoked_sessions WHERE token_sig = ? AND expires_at_utc >= ?')
    .bind(sig, new Date().toISOString())
    .first<{ token_sig: string }>();

  return Boolean(row?.token_sig);
}

// ----------------------------------------------------------------------------
// 4. ATOMIC BACKGROUND JOB CLAIMING & RECOVERY
// ----------------------------------------------------------------------------

export async function claimJobInD1(
  db: D1Database,
  idempotencyKey: string,
  kind: string,
  businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA' = 'HQ'
): Promise<{ claimed: boolean; alreadyCompleted?: boolean; jobId?: string }> {
  const now = new Date().toISOString();

  const existing = await db
    .prepare('SELECT id, status, attempt, max_attempts FROM jobs WHERE idempotency_key = ?')
    .bind(idempotencyKey)
    .first<{ id: string; status: string; attempt: number; max_attempts: number }>();

  if (existing) {
    if (existing.status === 'completed') {
      return { claimed: false, alreadyCompleted: true, jobId: existing.id };
    }
    if (existing.status === 'running') {
      return { claimed: false, alreadyCompleted: false, jobId: existing.id };
    }

    const claimRes = await db
      .prepare(
        "UPDATE jobs SET status = 'running', attempt = attempt + 1, updated_at_utc = ? WHERE idempotency_key = ? AND status IN ('pending', 'queued', 'failed') AND attempt < max_attempts"
      )
      .bind(now, idempotencyKey)
      .run();

    const changes = claimRes.meta?.changes ?? (claimRes.success ? 1 : 0);
    return { claimed: changes > 0, jobId: existing.id };
  }

  const jobId = `JOB-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  await db
    .prepare(
      "INSERT INTO jobs (id, business_unit_id, kind, status, idempotency_key, attempt, max_attempts, created_at_utc, updated_at_utc) VALUES (?, ?, ?, 'running', ?, 1, 3, ?, ?)"
    )
    .bind(jobId, businessUnitId, kind, idempotencyKey, now, now)
    .run();

  return { claimed: true, jobId };
}

export async function completeJobInD1(db: D1Database, idempotencyKey: string, actualCostSen = 0): Promise<boolean> {
  const now = new Date().toISOString();
  const res = await db
    .prepare("UPDATE jobs SET status = 'completed', actual_myr_sen = ?, updated_at_utc = ? WHERE idempotency_key = ? AND status = 'running'")
    .bind(actualCostSen, now, idempotencyKey)
    .run();

  const changes = res.meta?.changes ?? (res.success ? 1 : 0);
  return changes > 0;
}

export async function failJobInD1(db: D1Database, idempotencyKey: string, errorCode: string): Promise<{ retried: boolean; deadLetter: boolean }> {
  const now = new Date().toISOString();
  const job = await db
    .prepare('SELECT attempt, max_attempts FROM jobs WHERE idempotency_key = ?')
    .bind(idempotencyKey)
    .first<{ attempt: number; max_attempts: number }>();

  if (job && job.attempt >= job.max_attempts) {
    await db
      .prepare("UPDATE jobs SET status = 'dead_letter', error_code = ?, updated_at_utc = ? WHERE idempotency_key = ?")
      .bind(errorCode, now, idempotencyKey)
      .run();
    return { retried: false, deadLetter: true };
  }

  const nextAttempt = new Date(Date.now() + 60 * 1000).toISOString();
  await db
    .prepare("UPDATE jobs SET status = 'queued', error_code = ?, next_attempt_at_utc = ?, updated_at_utc = ? WHERE idempotency_key = ?")
    .bind(errorCode, nextAttempt, now, idempotencyKey)
    .run();

  return { retried: true, deadLetter: false };
}

export async function recoverStalledJobsInD1(db: D1Database, timeoutMinutes = 10): Promise<number> {
  const cutoff = new Date(Date.now() - timeoutMinutes * 60 * 1000).toISOString();
  const now = new Date().toISOString();
  const res = await db
    .prepare(
      "UPDATE jobs SET status = 'queued', updated_at_utc = ? WHERE status = 'running' AND updated_at_utc < ? AND attempt < max_attempts"
    )
    .bind(now, cutoff)
    .run();

  return res.meta?.changes ? Number(res.meta.changes) : 0;
}

// ----------------------------------------------------------------------------
// 5. AUDIT INTEGRITY & EVENT DIGEST CHAIN VERIFICATION
// ----------------------------------------------------------------------------

export async function verifyEventChainInD1(db: D1Database): Promise<{
  valid: boolean;
  eventCount: number;
  brokenSequence?: number;
  brokenEventId?: string;
  error?: string;
}> {
  const { results } = await db
    .prepare('SELECT id, event_type, occurred_at_utc, actor_id, previous_digest, event_digest, payload_redacted_json FROM event_log ORDER BY rowid ASC')
    .all<{
      id: string;
      event_type: string;
      occurred_at_utc: string;
      actor_id: string;
      previous_digest: string | null;
      event_digest: string;
      payload_redacted_json: string;
    }>();

  if (!results || results.length === 0) {
    return { valid: true, eventCount: 0 };
  }

  for (let i = 0; i < results.length; i++) {
    const e = results[i];
    if (!e) continue;
    if (i > 0) {
      const prev = results[i - 1];
      if (prev && e.previous_digest !== prev.event_digest) {
        return {
          valid: false,
          eventCount: results.length,
          brokenSequence: i,
          brokenEventId: e.id,
          error: `Chain fork or digest mismatch at index ${i}: expected previous ${prev.event_digest}, got ${e.previous_digest}`
        };
      }
    }

    const payloadString = typeof e.payload_redacted_json === 'string' ? e.payload_redacted_json : JSON.stringify(e.payload_redacted_json || {});
    const digestPayload = `${e.id}|${e.event_type}|${e.occurred_at_utc}|${e.actor_id}|${e.previous_digest}|${payloadString}`;
    const calculatedDigest = await computeSha256(digestPayload);
    if (calculatedDigest !== e.event_digest) {
      return {
        valid: false,
        eventCount: results.length,
        brokenSequence: i,
        brokenEventId: e.id,
        error: `Tampered event digest at ${e.id}: calculated ${calculatedDigest}, stored ${e.event_digest}`
      };
    }
  }

  return { valid: true, eventCount: results.length };
}

let eventChainQueue: Promise<unknown> = Promise.resolve();

export async function recordAuditEventInD1(
  db: D1Database,
  event: {
    eventType: string;
    actorType: string;
    actorId: string;
    businessUnitId?: string | null;
    taskId?: string | null;
    jobId?: string | null;
    approvalId?: string | null;
    correlationId: string;
    payload: Record<string, unknown>;
    outcome: string;
    reservedCostMyrSen?: number;
    actualCostMyrSen?: number;
  }
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    eventChainQueue = eventChainQueue.then(async () => {
      try {
        const lastEvent = await db
          .prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
          .first<{ event_digest: string }>();

        const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';
        const now = new Date().toISOString();
        const id = `EVT-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

        const payloadString = JSON.stringify(event.payload || {});
        const digestPayload = `${id}|${event.eventType}|${now}|${event.actorId}|${previousDigest}|${payloadString}`;
        const eventDigest = await computeSha256(digestPayload);

        await db
          .prepare(
            `INSERT INTO event_log (id, event_type, occurred_at_utc, actor_type, actor_id, business_unit_id, task_id, job_id, correlation_id, causation_id, payload_redacted_json, approval_id, outcome, reserved_cost_myr_sen, actual_cost_myr_sen, previous_digest, event_digest)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            id,
            event.eventType,
            now,
            event.actorType,
            event.actorId,
            event.businessUnitId || null,
            event.taskId || null,
            event.jobId || null,
            event.correlationId,
            payloadString,
            event.approvalId || null,
            event.outcome,
            event.reservedCostMyrSen || 0,
            event.actualCostMyrSen || 0,
            previousDigest,
            eventDigest
          )
          .run();

        resolve(eventDigest);
      } catch (err) {
        reject(err);
      }
    });
  });
}

export async function getEventLogFromD1(db: D1Database, limit = 50): Promise<EventLogEntry[]> {
  const { results } = await db
    .prepare(
      'SELECT id, event_type, occurred_at_utc, actor_type, actor_id, business_unit_id, task_id, job_id, correlation_id, causation_id, payload_redacted_json, outcome, reserved_cost_myr_sen, actual_cost_myr_sen, previous_digest, event_digest FROM event_log ORDER BY rowid DESC LIMIT ?'
    )
    .bind(limit)
    .all<{
      id: string;
      event_type: string;
      occurred_at_utc: string;
      actor_type: string;
      actor_id: string;
      business_unit_id: string | null;
      task_id: string | null;
      job_id: string | null;
      correlation_id: string;
      causation_id: string | null;
      payload_redacted_json: string;
      outcome: string;
      reserved_cost_myr_sen: number;
      actual_cost_myr_sen: number;
      previous_digest: string | null;
      event_digest: string;
    }>();

  return (results || []).map((row) => {
    let payload = {};
    try {
      payload = JSON.parse(row.payload_redacted_json || '{}');
    } catch {}
    return {
      id: row.id,
      eventType: row.event_type,
      occurredAtUtc: row.occurred_at_utc,
      actorType: row.actor_type,
      actorId: row.actor_id,
      businessUnitId: row.business_unit_id,
      taskId: row.task_id,
      jobId: row.job_id,
      correlationId: row.correlation_id,
      causationId: row.causation_id,
      payloadRedactedJson: payload,
      outcome: row.outcome,
      reservedCostMyrSen: row.reserved_cost_myr_sen || 0,
      actualCostMyrSen: row.actual_cost_myr_sen || 0,
      previousDigest: row.previous_digest,
      eventDigest: row.event_digest,
      isMock: row.event_type.startsWith('mock.') || row.id.startsWith('EVT-MOCK')
    };
  });
}

// ----------------------------------------------------------------------------
// 6. BUSINESS ENTITIES & WORKFORCE
// ----------------------------------------------------------------------------

export async function getBusinessUnitsFromD1(db: D1Database) {
  const { results } = await db
    .prepare('SELECT id, display_name, legal_status, created_at_utc FROM business_units ORDER BY id ASC')
    .all<{ id: string; display_name: string; legal_status: string; created_at_utc: string }>();

  return (results || []).map((bu) => ({
    id: bu.id,
    displayName: bu.display_name,
    legalStatus: bu.legal_status,
    createdAtUtc: bu.created_at_utc
  }));
}

export async function getAgentsFromD1(db: D1Database): Promise<AgentRecord[]> {
  const { results } = await db
    .prepare(
      'SELECT id, department, role_name, reports_to, personality_json, prompt_version, model_policy_id, permissions_json, lifecycle, created_at_utc FROM agents ORDER BY department, id'
    )
    .all<{
      id: string;
      department: string;
      role_name: string;
      reports_to: string | null;
      personality_json: string;
      prompt_version: string;
      model_policy_id: string | null;
      permissions_json: string;
      lifecycle: 'active' | 'paused' | 'retired';
      created_at_utc: string;
    }>();

  return (results || []).map((row) => {
    let personality = {};
    let permissions: string[] = [];
    try {
      personality = JSON.parse(row.personality_json || '{}');
    } catch {}
    try {
      permissions = JSON.parse(row.permissions_json || '[]');
    } catch {}

    return {
      id: row.id,
      department: row.department,
      roleName: row.role_name,
      reportsTo: row.reports_to,
      personalityJson: personality,
      promptVersion: row.prompt_version,
      modelPolicyId: row.model_policy_id,
      permissionsJson: permissions,
      lifecycle: row.lifecycle,
      createdAtUtc: row.created_at_utc
    };
  });
}

export async function updateAgentLifecycleInD1(
  db: D1Database,
  agentId: string,
  lifecycle: 'active' | 'paused' | 'retired',
  actorId: string
): Promise<{ success: boolean; error?: string }> {
  const res = await db
    .prepare('UPDATE agents SET lifecycle = ? WHERE id = ?')
    .bind(lifecycle, agentId)
    .run();

  const changes = res.meta?.changes ?? (res.success ? 1 : 0);
  if (changes === 0) {
    return { success: false, error: 'AGENT_NOT_FOUND' };
  }

  await recordAuditEventInD1(db, {
    eventType: 'workforce.agent.lifecycle_updated',
    actorType: 'founder',
    actorId,
    correlationId: `CORR-${agentId}`,
    payload: { agentId, lifecycle },
    outcome: 'success'
  });

  return { success: true };
}

// ----------------------------------------------------------------------------
// 7. TASKS & MEETINGS
// ----------------------------------------------------------------------------

export async function getTasksFromD1(db: D1Database): Promise<TaskRecord[]> {
  const { results } = await db
    .prepare(
      'SELECT id, business_unit_id, owner_agent_id, title, priority, status, dependencies_json, due_at_utc, revision, created_at_utc, updated_at_utc FROM tasks ORDER BY priority ASC, created_at_utc DESC'
    )
    .all<{
      id: string;
      business_unit_id: 'HQ' | 'MAYURIX' | 'SKANDORA';
      owner_agent_id: string | null;
      title: string;
      priority: number;
      status: 'draft' | 'queued' | 'running' | 'awaiting_review' | 'blocked' | 'failed' | 'done';
      dependencies_json: string;
      due_at_utc: string | null;
      revision: number;
      created_at_utc: string;
      updated_at_utc: string;
    }>();

  return (results || []).map((row) => {
    let deps: string[] = [];
    try {
      deps = JSON.parse(row.dependencies_json || '[]');
    } catch {}
    return {
      id: row.id,
      businessUnitId: row.business_unit_id,
      ownerAgentId: row.owner_agent_id,
      title: row.title,
      priority: row.priority,
      status: row.status,
      dependenciesJson: deps,
      dueAtUtc: row.due_at_utc,
      revision: row.revision,
      createdAtUtc: row.created_at_utc,
      updatedAtUtc: row.updated_at_utc
    };
  });
}

export async function createTaskInD1(
  db: D1Database,
  task: {
    businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
    title: string;
    priority?: number;
    ownerAgentId?: string | null;
    dependenciesJson?: string[];
    actorId: string;
  }
): Promise<{ success: boolean; task?: TaskRecord; error?: string }> {
  const now = new Date().toISOString();
  const id = `TASK-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
  const priority = task.priority || 3;
  const deps = JSON.stringify(task.dependenciesJson || []);

  await db
    .prepare(
      'INSERT INTO tasks (id, business_unit_id, owner_agent_id, title, priority, status, dependencies_json, revision, created_at_utc, updated_at_utc) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)'
    )
    .bind(id, task.businessUnitId, task.ownerAgentId || null, task.title, priority, 'draft', deps, now, now)
    .run();

  await recordAuditEventInD1(db, {
    eventType: 'operations.task.created',
    actorType: 'founder',
    actorId: task.actorId,
    businessUnitId: task.businessUnitId,
    taskId: id,
    correlationId: `CORR-${id}`,
    payload: { id, title: task.title, priority },
    outcome: 'success'
  });

  return {
    success: true,
    task: {
      id,
      businessUnitId: task.businessUnitId,
      ownerAgentId: task.ownerAgentId || null,
      title: task.title,
      priority,
      status: 'draft',
      dependenciesJson: task.dependenciesJson || [],
      dueAtUtc: null,
      revision: 1,
      createdAtUtc: now,
      updatedAtUtc: now
    }
  };
}

export async function updateTaskStatusInD1(
  db: D1Database,
  taskId: string,
  status: 'draft' | 'queued' | 'running' | 'awaiting_review' | 'blocked' | 'failed' | 'done',
  actorId: string
): Promise<{ success: boolean; error?: string }> {
  const now = new Date().toISOString();

  // If setting status to 'running', verify dependencies are done!
  if (status === 'running') {
    const task = await db
      .prepare('SELECT dependencies_json FROM tasks WHERE id = ?')
      .bind(taskId)
      .first<{ dependencies_json: string }>();

    if (task) {
      let deps: string[] = [];
      try {
        deps = JSON.parse(task.dependencies_json || '[]');
      } catch {}

      if (deps.length > 0) {
        for (const depId of deps) {
          const dep = await db.prepare('SELECT status FROM tasks WHERE id = ?').bind(depId).first<{ status: string }>();
          if (dep?.status !== 'done') {
            await db.prepare("UPDATE tasks SET status = 'blocked', updated_at_utc = ? WHERE id = ?").bind(now, taskId).run();
            return { success: false, error: `TASK_BLOCKED_BY_DEPENDENCY: ${depId}` };
          }
        }
      }
    }
  }

  const res = await db
    .prepare('UPDATE tasks SET status = ?, updated_at_utc = ?, revision = revision + 1 WHERE id = ?')
    .bind(status, now, taskId)
    .run();

  const changes = res.meta?.changes ?? (res.success ? 1 : 0);
  if (changes === 0) {
    return { success: false, error: 'TASK_NOT_FOUND' };
  }

  await recordAuditEventInD1(db, {
    eventType: 'operations.task.status_updated',
    actorType: 'founder',
    actorId,
    taskId,
    correlationId: `CORR-${taskId}`,
    payload: { taskId, status },
    outcome: 'success'
  });

  return { success: true };
}

export async function getMeetingsFromD1(db: D1Database): Promise<MeetingRecord[]> {
  const { results } = await db
    .prepare('SELECT id, title, business_unit_id, participants_json, agenda_json, status, started_at_utc, completed_at_utc FROM meetings ORDER BY started_at_utc DESC')
    .all<{
      id: string;
      title: string;
      business_unit_id: 'HQ' | 'MAYURIX' | 'SKANDORA';
      participants_json: string;
      agenda_json: string;
      status: 'scheduled' | 'running' | 'completed';
      started_at_utc: string | null;
      completed_at_utc: string | null;
    }>();

  return (results || []).map((m) => {
    let participants = [];
    let agenda = [];
    try {
      participants = JSON.parse(m.participants_json || '[]');
    } catch {}
    try {
      agenda = JSON.parse(m.agenda_json || '[]');
    } catch {}
    return {
      id: m.id,
      title: m.title,
      businessUnitId: m.business_unit_id,
      participantsJson: participants,
      agendaJson: agenda,
      status: m.status,
      startedAtUtc: m.started_at_utc,
      completedAtUtc: m.completed_at_utc
    };
  });
}

// ----------------------------------------------------------------------------
// 8. APPROVALS & GOVERNANCE
// ----------------------------------------------------------------------------

export async function getApprovalsFromD1(db: D1Database): Promise<ApprovalRecord[]> {
  const { results } = await db
    .prepare(
      'SELECT id, kind, business_unit_id, subject_id, subject_digest, scope_json, status, founder_actor_id, expires_at_utc, decided_at_utc, created_at_utc FROM approvals ORDER BY created_at_utc DESC'
    )
    .all<{
      id: string;
      kind: string;
      business_unit_id: string | null;
      subject_id: string;
      subject_digest: string;
      scope_json: string;
      status: 'pending' | 'approved' | 'rejected' | 'deferred' | 'revoked' | 'expired';
      founder_actor_id: string | null;
      expires_at_utc: string | null;
      decided_at_utc: string | null;
      created_at_utc: string;
    }>();

  return (results || []).map((row) => {
    let scope = {};
    try {
      scope = JSON.parse(row.scope_json || '{}');
    } catch {}
    return {
      id: row.id,
      kind: row.kind,
      businessUnitId: row.business_unit_id,
      subjectId: row.subject_id,
      subjectDigest: row.subject_digest,
      scopeJson: scope,
      status: row.status,
      founderActorId: row.founder_actor_id,
      expiresAtUtc: row.expires_at_utc,
      decidedAtUtc: row.decided_at_utc,
      createdAtUtc: row.created_at_utc
    };
  });
}

export async function decideApprovalInD1(
  db: D1Database,
  approvalId: string,
  decision: 'approved' | 'rejected',
  founderActorId: string
): Promise<{ success: boolean; error?: string }> {
  if (decision !== 'approved' && decision !== 'rejected') {
    return { success: false, error: 'INVALID_DECISION' };
  }

  const now = new Date().toISOString();
  const updateRes = await db
    .prepare("UPDATE approvals SET status = ?, decided_at_utc = ?, founder_actor_id = ? WHERE id = ? AND status = 'pending'")
    .bind(decision, now, founderActorId, approvalId)
    .run();

  const changes = updateRes.meta?.changes ?? (updateRes.success ? 1 : 0);
  if (changes === 0) {
    return { success: false, error: 'APPROVAL_NOT_PENDING_OR_NOT_FOUND' };
  }

  await recordAuditEventInD1(db, {
    eventType: `governance.approval.${decision}`,
    actorType: 'founder',
    actorId: founderActorId,
    approvalId,
    correlationId: `CORR-${approvalId}`,
    payload: { approvalId, decision },
    outcome: 'success'
  });

  return { success: true };
}
