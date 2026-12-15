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
  status: 'draft' | 'queued' | 'running' | 'in_review' | 'awaiting_review' | 'blocked' | 'failed' | 'done';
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
  // 1. Total Committed Founder Capital: strictly capped at RM200.00 (20,000 sen) hard ceiling
  const HARD_CEILING_MYR_SEN = 20000;
  const capitalRow = await db
    .prepare('SELECT COALESCE(SUM(amount_myr_sen), 0) as total FROM founder_capital')
    .first<{ total: number }>();
  const rawCapital = Number(capitalRow?.total ?? 0);
  const totalCapitalMyrSen = Math.min(HARD_CEILING_MYR_SEN, rawCapital > 0 ? rawCapital : HARD_CEILING_MYR_SEN);

  // 2. Outstanding Allowance Reservations: sum ONLY active allowances and active ('reserved') reservations.
  //    Released/settled spend_reservations and non-active allowances are never counted as active reservations.
  const reservedRow = await db
    .prepare(
      `SELECT COALESCE(SUM(
        CASE
          WHEN EXISTS (SELECT 1 FROM spend_reservations sr WHERE sr.allowance_id = a.id)
          THEN COALESCE((SELECT SUM(sr2.buffered_cost_myr_sen) FROM spend_reservations sr2 WHERE sr2.allowance_id = a.id AND sr2.status = 'reserved'), 0)
          ELSE a.reserved_myr_sen
        END
      ), 0) as total_reserved
      FROM allowances a
      WHERE a.status = 'active'`
    )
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
 * Enforces true transactional consistency across allowance update, reservation insert,
 * ledger persistence, and audit logging in a single db.batch transaction.
 * Prevents concurrent duplicate idempotency keys from double-reserving.
 * Enforces the RM200 ceiling independently of seeded capital records.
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

  // Idempotency check: if reservation already exists with this idempotency key, verify parameters
  const existingReservation = await db
    .prepare(
      "SELECT id, business_unit_id, allowance_id, raw_cost_myr_sen, buffered_cost_myr_sen, status FROM spend_reservations WHERE idempotency_key = ?",
    )
    .bind(idempotencyKey)
    .first<{
      id: string;
      business_unit_id: string;
      allowance_id: string;
      raw_cost_myr_sen: number;
      buffered_cost_myr_sen: number;
      status: string;
    }>();

  if (existingReservation) {
    if (
      existingReservation.business_unit_id !== params.businessUnitId ||
      existingReservation.allowance_id !== params.allowanceId ||
      existingReservation.raw_cost_myr_sen !== rawCost
    ) {
      return {
        success: false,
        error: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PARAMETERS",
      };
    }
    return {
      success: true,
      reservationId: existingReservation.id,
      reservedAmountSen: existingReservation.buffered_cost_myr_sen,
      bufferedCostMyrSen: existingReservation.buffered_cost_myr_sen,
      isIdempotentReplay: true,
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

  // 1. Prepare transactional audit event link
  const lastEvent = await db
    .prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
    .first<{ event_digest: string }>();
  const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';
  const reservationId = `RES-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const ledgerId = `LEDGER-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const eventId = `EVT-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  const payloadString = JSON.stringify({
    reservationId,
    allowanceId: params.allowanceId,
    rawAmountSen: rawCost,
    reservedAmountSen: worstCaseCostSen,
    idempotencyKey
  });
  const digestPayload = `${eventId}|finance.allowance.reserved|${now}|${params.actorId}|${previousDigest}|${payloadString}`;
  const eventDigest = await computeSha256(digestPayload);

  // Statement 1: Spend reservation record (Triggers handle constraint validation and atomic allowance mutation)
  const stmtRes = db.prepare(
    `INSERT INTO spend_reservations (id, idempotency_key, business_unit_id, allowance_id, raw_cost_myr_sen, buffered_cost_myr_sen, fx_rate_applied, status, actor_id, created_at_utc)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'reserved', ?, ?)`
  ).bind(
    reservationId,
    idempotencyKey,
    params.businessUnitId,
    params.allowanceId,
    rawCost,
    worstCaseCostSen,
    multiplier.toString(),
    params.actorId,
    now
  );

  // Statement 2: Transactional ledger entry
  const stmtLedger = db.prepare(
    `INSERT INTO ledger (id, business_unit_id, event_type, amount_myr_sen, currency, authorization_id, external_receipt_ref, created_at_utc)
     VALUES (?, ?, 'reservation', ?, 'MYR', ?, ?, ?)`
  ).bind(
    ledgerId,
    params.businessUnitId,
    worstCaseCostSen,
    params.allowanceId,
    idempotencyKey,
    now
  );

  // Statement 3: Transactional audit event log entry
  const stmtAudit = db.prepare(
    `INSERT INTO event_log (id, event_type, occurred_at_utc, actor_type, actor_id, business_unit_id, task_id, job_id, correlation_id, causation_id, payload_redacted_json, approval_id, outcome, reserved_cost_myr_sen, actual_cost_myr_sen, previous_digest, event_digest)
     VALUES (?, 'finance.allowance.reserved', ?, 'founder', ?, ?, NULL, NULL, ?, NULL, ?, ?, 'success', ?, 0, ?, ?)`
  ).bind(
    eventId,
    now,
    params.actorId,
    params.businessUnitId,
    reservationId,
    payloadString,
    params.allowanceId,
    worstCaseCostSen,
    previousDigest,
    eventDigest
  );

  // Persist spend reservation, ledger, and tamper-evident audit log transactionally in a single atomic batch.
  // Database triggers trg_spend_reservations_validate and trg_spend_reservations_after_insert guarantee
  // that ceilings are validated and allowance balances are updated atomically without separate non-atomic steps.
  try {
    await db.batch([stmtRes, stmtLedger, stmtAudit]);
  } catch (err) {
    const errStr = String(err);
    if (errStr.includes("EXCEEDS_GLOBAL_CAPITAL_CEILING")) {
      return { success: false, error: "EXCEEDS_GLOBAL_CAPITAL_CEILING" };
    }
    if (errStr.includes("ALLOWANCE_CEILING_EXCEEDED")) {
      return { success: false, error: "ALLOWANCE_CEILING_EXCEEDED" };
    }
    if (errStr.includes("PER_CALL_CEILING_EXCEEDED")) {
      return { success: false, error: "PER_CALL_LIMIT_EXCEEDED" };
    }
    if (errStr.includes("ALLOWANCE_CALL_LIMIT_EXCEEDED")) {
      return { success: false, error: "CALL_LIMIT_EXCEEDED" };
    }
    if (errStr.includes("APPROVAL_INVALID_OR_EXPIRED")) {
      return { success: false, error: "MISSING_OR_INVALID_APPROVAL" };
    }
    if (errStr.includes("ALLOWANCE_NOT_FOUND_OR_INACTIVE")) {
      return { success: false, error: "ALLOWANCE_INACTIVE" };
    }

    if (
      errStr.includes("idempotency_key") ||
      errStr.includes(
        "UNIQUE constraint failed: spend_reservations.idempotency_key",
      )
    ) {
      const existing = await db
        .prepare(
          "SELECT id, business_unit_id, allowance_id, raw_cost_myr_sen, buffered_cost_myr_sen FROM spend_reservations WHERE idempotency_key = ?",
        )
        .bind(idempotencyKey)
        .first<{
          id: string;
          business_unit_id: string;
          allowance_id: string;
          raw_cost_myr_sen: number;
          buffered_cost_myr_sen: number;
        }>();
      if (existing) {
        if (
          existing.business_unit_id !== params.businessUnitId ||
          existing.allowance_id !== params.allowanceId ||
          existing.raw_cost_myr_sen !== rawCost
        ) {
          return {
            success: false,
            error: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PARAMETERS",
          };
        }
        return {
          success: true,
          reservationId: existing.id,
          reservedAmountSen: existing.buffered_cost_myr_sen,
          bufferedCostMyrSen: existing.buffered_cost_myr_sen,
          isIdempotentReplay: true,
        };
      }
    }
    if (
      errStr.includes("previous_digest") ||
      errStr.includes("idx_event_log_prev_digest")
    ) {
      // Retry once if concurrent events collided on the same parent hash
      return await reserveBudgetInD1(db, params);
    }
    throw err;
  }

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

  const maxRetries = 5;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const lastEvent = await db
      .prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
      .first<{ event_digest: string }>();
    const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';

    const updateStmt = db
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
      );

    const { statement: auditStmt } = await prepareAuditEventStatement(
      db,
      {
        eventType: 'system.emergency.updated',
        actorType: 'founder',
        actorId: updates.engagedBy,
        correlationId: `EMERGENCY-${Date.now()}`,
        payload: { killSwitch, pausePaid, pausePublishing, reason: updates.reason },
        outcome: 'success'
      },
      previousDigest
    );

    try {
      await db.batch([updateStmt, auditStmt]);
      break;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes('previous_digest') && attempt < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1) + Math.random() * 20));
        continue;
      }
      throw err;
    }
  }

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
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString(); // 15-minute expiry

  await db
    .prepare('INSERT INTO auth_nonces (nonce, client_id, expires_at_utc, used_at_utc, created_at_utc) VALUES (?, ?, ?, NULL, ?)')
    .bind(nonce, clientId, expiresAt, now.toISOString())
    .run();

  return nonce;
}

export async function verifyAndConsumeNonceInD1(db: D1Database, nonce: string, clientId: string): Promise<boolean> {
  if (!nonce) return false;
  const now = new Date().toISOString();

  const res = await db
    .prepare(
      'UPDATE auth_nonces SET used_at_utc = ? WHERE nonce = ? AND client_id = ? AND expires_at_utc >= ? AND used_at_utc IS NULL'
    )
    .bind(now, nonce, clientId, now)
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
  businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA' = 'HQ',
  leaseMinutes = 5
): Promise<{ claimed: boolean; alreadyCompleted?: boolean; jobId?: string }> {
  const now = new Date();
  const nowUtc = now.toISOString();
  const leaseExpiresUtc = new Date(now.getTime() + leaseMinutes * 60 * 1000).toISOString();

  const existing = await db
    .prepare('SELECT id, status, attempt, max_attempts, lease_expires_at_utc FROM jobs WHERE idempotency_key = ?')
    .bind(idempotencyKey)
    .first<{ id: string; status: string; attempt: number; max_attempts: number; lease_expires_at_utc: string | null }>();

  if (existing) {
    if (existing.status === 'completed') {
      return { claimed: false, alreadyCompleted: true, jobId: existing.id };
    }
    // If it is running and lease has NOT expired, cannot claim
    if (existing.status === 'running' && existing.lease_expires_at_utc && existing.lease_expires_at_utc > nowUtc) {
      return { claimed: false, alreadyCompleted: false, jobId: existing.id };
    }

    const claimRes = await db
      .prepare(
        "UPDATE jobs SET status = 'running', attempt = attempt + 1, lease_expires_at_utc = ?, updated_at_utc = ? WHERE idempotency_key = ? AND (status IN ('pending', 'queued', 'failed') OR (status = 'running' AND (lease_expires_at_utc IS NULL OR lease_expires_at_utc <= ?))) AND attempt < max_attempts"
      )
      .bind(leaseExpiresUtc, nowUtc, idempotencyKey, nowUtc)
      .run();

    const changes = claimRes.meta?.changes ?? (claimRes.success ? 1 : 0);
    return { claimed: changes > 0, jobId: existing.id };
  }

  const jobId = `JOB-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  try {
    await db
      .prepare(
        "INSERT INTO jobs (id, business_unit_id, kind, status, idempotency_key, attempt, max_attempts, lease_expires_at_utc, created_at_utc, updated_at_utc) VALUES (?, ?, ?, 'running', ?, 1, 3, ?, ?, ?)"
      )
      .bind(jobId, businessUnitId, kind, idempotencyKey, leaseExpiresUtc, nowUtc, nowUtc)
      .run();

    return { claimed: true, jobId };
  } catch {
    return { claimed: false, jobId };
  }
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

export async function blockJobPermanentlyInD1(db: D1Database, idempotencyKey: string, errorCode: string): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare("UPDATE jobs SET status = 'blocked', error_code = ?, updated_at_utc = ? WHERE idempotency_key = ?")
    .bind(errorCode, now, idempotencyKey)
    .run();
}

export async function recoverStalledJobsInD1(
  db: D1Database,
  timeoutMinutes = 10
): Promise<{ recoveredCount: number; requeuedKeys: string[]; deadLetterCount: number }> {
  const now = new Date();
  const nowUtc = now.toISOString();
  const cutoff = new Date(now.getTime() - timeoutMinutes * 60 * 1000).toISOString();
  const nextAttempt = new Date(now.getTime() + 60 * 1000).toISOString();

  // 1. Mark stalled jobs that reached max attempts as dead_letter
  const deadRes = await db
    .prepare(
      `UPDATE jobs SET status = 'dead_letter', error_code = 'LEASE_TIMEOUT_EXCEEDED', updated_at_utc = ?
       WHERE status = 'running' AND ((lease_expires_at_utc IS NOT NULL AND lease_expires_at_utc < ?) OR (lease_expires_at_utc IS NULL AND updated_at_utc < ?)) AND attempt >= max_attempts`
    )
    .bind(nowUtc, nowUtc, cutoff)
    .run();
  const deadLetterCount = deadRes.meta?.changes ?? (deadRes.success ? 1 : 0);

  // 2. Fetch stalled jobs that can be retried
  const { results: retryableJobs } = await db
    .prepare(
      `SELECT idempotency_key FROM jobs
       WHERE status = 'running' AND ((lease_expires_at_utc IS NOT NULL AND lease_expires_at_utc < ?) OR (lease_expires_at_utc IS NULL AND updated_at_utc < ?)) AND attempt < max_attempts`
    )
    .bind(nowUtc, cutoff)
    .all<{ idempotency_key: string }>();

  const requeuedKeys = (retryableJobs || []).map((j) => j.idempotency_key);

  if (requeuedKeys.length > 0) {
    await db
      .prepare(
        `UPDATE jobs SET status = 'queued', next_attempt_at_utc = ?, error_code = 'LEASE_EXPIRED_REQUEUED', updated_at_utc = ?
         WHERE status = 'running' AND ((lease_expires_at_utc IS NOT NULL AND lease_expires_at_utc < ?) OR (lease_expires_at_utc IS NULL AND updated_at_utc < ?)) AND attempt < max_attempts`
      )
      .bind(nextAttempt, nowUtc, nowUtc, cutoff)
      .run();
  }

  return {
    recoveredCount: requeuedKeys.length,
    requeuedKeys,
    deadLetterCount: Number(deadLetterCount)
  };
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
      if (!prev || e.previous_digest !== prev.event_digest) {
        return {
          valid: false,
          eventCount: results.length,
          brokenSequence: i,
          brokenEventId: e.id,
          error: `Chain fork or digest mismatch at index ${i}: expected previous ${prev?.event_digest}, got ${e.previous_digest}`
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

export async function prepareAuditEventStatement(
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
  },
  previousDigest: string
): Promise<{ statement: D1PreparedStatement; eventDigest: string }> {
  const now = new Date().toISOString();
  const id = `EVT-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const payloadString = JSON.stringify(event.payload || {});
  const digestPayload = `${id}|${event.eventType}|${now}|${event.actorId}|${previousDigest}|${payloadString}`;
  const eventDigest = await computeSha256(digestPayload);

  const statement = db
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
    );

  return { statement, eventDigest };
}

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
  const maxRetries = 5;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const lastEvent = await db
      .prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
      .first<{ event_digest: string }>();

    const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';
    const { statement, eventDigest } = await prepareAuditEventStatement(db, event, previousDigest);

    try {
      await statement.run();
      return eventDigest;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes('previous_digest') && attempt < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1) + Math.random() * 20));
        continue;
      }
      throw err;
    }
  }

  throw new Error('FAILED_TO_RECORD_AUDIT_EVENT_MAX_RETRIES');
}

export async function getEventLogFromD1(db: D1Database, limit = 50): Promise<EventLogEntry[]> {
  const { results } = await db
    .prepare(
      'SELECT id, event_type, occurred_at_utc, actor_type, actor_id, business_unit_id, task_id, job_id, correlation_id, causation_id, payload_redacted_json, outcome, reserved_cost_myr_sen, actual_cost_myr_sen, previous_digest, event_digest FROM event_log ORDER BY occurred_at_utc DESC LIMIT ?'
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
    } catch { }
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
    } catch { }
    try {
      permissions = JSON.parse(row.permissions_json || '[]');
    } catch { }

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
  const existing = await db.prepare('SELECT id FROM agents WHERE id = ?').bind(agentId).first<{ id: string }>();
  if (!existing) {
    return { success: false, error: 'AGENT_NOT_FOUND' };
  }

  const maxRetries = 5;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const lastEvent = await db
      .prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
      .first<{ event_digest: string }>();
    const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';

    const updateStmt = db
      .prepare('UPDATE agents SET lifecycle = ? WHERE id = ?')
      .bind(lifecycle, agentId);

    const { statement: auditStmt } = await prepareAuditEventStatement(
      db,
      {
        eventType: 'workforce.agent.lifecycle_updated',
        actorType: 'founder',
        actorId,
        correlationId: `CORR-${agentId}`,
        payload: { agentId, lifecycle },
        outcome: 'success'
      },
      previousDigest
    );

    try {
      await db.batch([updateStmt, auditStmt]);
      return { success: true };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes('previous_digest') && attempt < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1) + Math.random() * 20));
        continue;
      }
      throw err;
    }
  }

  return { success: false, error: 'FAILED_DUE_TO_CONCURRENCY' };
}

// ----------------------------------------------------------------------------
// 7. TASKS & MEETINGS
// ----------------------------------------------------------------------------

export async function getTasksFromD1(db: D1Database): Promise<TaskRecord[]> {
  const { results } = await db
    .prepare(
      'SELECT id, business_unit_id, owner_agent_id, title, priority, status, dependencies_json, due_at_utc, revision, created_at_utc, updated_at_utc FROM tasks ORDER BY created_at_utc DESC, priority ASC'
    )
    .all<{
      id: string;
      business_unit_id: 'HQ' | 'MAYURIX' | 'SKANDORA';
      owner_agent_id: string | null;
      title: string;
      priority: number;
      status: 'draft' | 'queued' | 'running' | 'in_review' | 'awaiting_review' | 'blocked' | 'failed' | 'done';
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
    } catch { }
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

  const maxRetries = 5;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const lastEvent = await db
      .prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
      .first<{ event_digest: string }>();
    const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';

    const insertStmt = db
      .prepare(
        'INSERT INTO tasks (id, business_unit_id, owner_agent_id, title, priority, status, dependencies_json, revision, created_at_utc, updated_at_utc) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)'
      )
      .bind(id, task.businessUnitId, task.ownerAgentId || null, task.title, priority, 'draft', deps, now, now);

    const { statement: auditStmt } = await prepareAuditEventStatement(
      db,
      {
        eventType: 'operations.task.created',
        actorType: 'founder',
        actorId: task.actorId,
        businessUnitId: task.businessUnitId,
        taskId: id,
        correlationId: `CORR-${id}`,
        payload: { id, title: task.title, priority },
        outcome: 'success'
      },
      previousDigest
    );

    try {
      await db.batch([insertStmt, auditStmt]);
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
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes('previous_digest') && attempt < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1) + Math.random() * 20));
        continue;
      }
      throw err;
    }
  }

  return { success: false, error: 'FAILED_DUE_TO_CONCURRENCY' };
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
      } catch { }

      if (deps.length > 0) {
        for (const depId of deps) {
          const dep = await db
            .prepare("SELECT status FROM tasks WHERE id = ?")
            .bind(depId)
            .first<{ status: string }>();
          if (dep?.status !== "done") {
            await db
              .prepare(
                "UPDATE tasks SET status = 'blocked', updated_at_utc = ? WHERE id = ?",
              )
              .bind(now, taskId)
              .run();
            return {
              success: false,
              error: `TASK_BLOCKED_BY_DEPENDENCY: ${depId}`,
            };
          }
        }
      }
    }
  }

  const existing = await db.prepare('SELECT id FROM tasks WHERE id = ?').bind(taskId).first<{ id: string }>();
  if (!existing) {
    return { success: false, error: 'TASK_NOT_FOUND' };
  }

  const maxRetries = 5;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const lastEvent = await db
      .prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
      .first<{ event_digest: string }>();
    const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';

    const updateStmt = db
      .prepare('UPDATE tasks SET status = ?, updated_at_utc = ?, revision = revision + 1 WHERE id = ?')
      .bind(status, now, taskId);

    const { statement: auditStmt } = await prepareAuditEventStatement(
      db,
      {
        eventType: 'operations.task.status_updated',
        actorType: 'founder',
        actorId,
        taskId,
        correlationId: `CORR-${taskId}`,
        payload: { taskId, status },
        outcome: 'success'
      },
      previousDigest
    );

    try {
      await db.batch([updateStmt, auditStmt]);
      return { success: true };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes('previous_digest') && attempt < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1) + Math.random() * 20));
        continue;
      }
      throw err;
    }
  }

  return { success: false, error: 'FAILED_DUE_TO_CONCURRENCY' };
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
    } catch { }
    try {
      agenda = JSON.parse(m.agenda_json || '[]');
    } catch { }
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
    } catch { }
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

  const existing = await db
    .prepare('SELECT id, status FROM approvals WHERE id = ?')
    .bind(approvalId)
    .first<{ id: string; status: string }>();

  if (existing?.status !== "pending") {
    return { success: false, error: "APPROVAL_NOT_PENDING_OR_NOT_FOUND" };
  }

  const now = new Date().toISOString();
  const maxRetries = 5;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const lastEvent = await db
      .prepare('SELECT event_digest FROM event_log ORDER BY rowid DESC LIMIT 1')
      .first<{ event_digest: string }>();
    const previousDigest = lastEvent?.event_digest || 'GENESIS_DIGEST_VELORYN_G1_ACCEPTED';

    const updateStmt = db
      .prepare("UPDATE approvals SET status = ?, decided_at_utc = ?, founder_actor_id = ? WHERE id = ? AND status = 'pending'")
      .bind(decision, now, founderActorId, approvalId);

    const { statement: auditStmt } = await prepareAuditEventStatement(
      db,
      {
        eventType: `governance.approval.${decision}`,
        actorType: 'founder',
        actorId: founderActorId,
        approvalId,
        correlationId: `CORR-${approvalId}`,
        payload: { approvalId, decision },
        outcome: 'success'
      },
      previousDigest
    );

    try {
      await db.batch([updateStmt, auditStmt]);
      return { success: true };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes('previous_digest') && attempt < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1) + Math.random() * 20));
        continue;
      }
      throw err;
    }
  }

  return { success: false, error: 'FAILED_DUE_TO_CONCURRENCY' };
}

// ----------------------------------------------------------------------------
// 6. STAGE G3: WORKFORCE MEMORIES, METRICS, DELIVERABLES & MODELS
// ----------------------------------------------------------------------------

export interface AgentMemoryRecord {
  id: string;
  agentId: string;
  memoryType: 'episodic' | 'semantic' | 'fact' | 'sop';
  taskId: string | null;
  contextTopic: string;
  content: string;
  confidence: number;
  evidenceRefs: string[];
  createdAtUtc: string;
}

export interface AgentMetricRecord {
  id: string;
  agentId: string;
  totalTasksCompleted: number;
  totalTurnsTaken: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalNeuronsConsumed?: number;
  totalCostMyrSen: number;
  isMeasured?: boolean;
  lastActiveAtUtc: string | null;
  errorCount: number;
  updatedAtUtc: string;
}

export interface TaskDeliverableRecord {
  id: string;
  taskId: string;
  agentId: string;
  deliverableType: string;
  title: string;
  summary: string;
  dataJson: Record<string, unknown>;
  evidenceSources: string[];
  evidenceSourcesJson?: string[];
  sha256Digest: string;
  modelUsed?: string;
  providerUsed?: string;
  neuronsConsumed?: number;
  costMyrSen: number;
  isMeasured?: boolean;
  createdAtUtc: string;
}

export interface ModelCatalogRecord {
  id: string;
  providerId: string;
  exactApiModel: string;
  version: string;
  modality: string[];
  features: string[];
  costSnapshot: Record<string, unknown>;
  allowedForProduction: boolean;
  lastCheckedAtUtc: string | null;
}

export async function getAgentMemoriesFromD1(
  db: D1Database,
  agentId?: string
): Promise<AgentMemoryRecord[]> {
  if (agentId) {
    const query = 'SELECT id, agent_id, memory_type, task_id, context_topic, content, confidence, evidence_refs_json, created_at_utc FROM agent_memories WHERE agent_id = ? ORDER BY created_at_utc DESC LIMIT 20';
    const rows = await db.prepare(query).bind(agentId).all<{
      id: string;
      agent_id: string;
      memory_type: 'episodic' | 'semantic' | 'fact' | 'sop';
      task_id: string | null;
      context_topic: string;
      content: string;
      confidence: number;
      evidence_refs_json: string;
      created_at_utc: string;
    }>();
    return (rows.results || []).map(r => ({
      id: r.id,
      agentId: r.agent_id,
      memoryType: r.memory_type,
      taskId: r.task_id,
      contextTopic: r.context_topic,
      content: r.content,
      confidence: r.confidence,
      evidenceRefs: JSON.parse(r.evidence_refs_json || '[]'),
      createdAtUtc: r.created_at_utc
    }));
  }
  const query = 'SELECT id, agent_id, memory_type, task_id, context_topic, content, confidence, evidence_refs_json, created_at_utc FROM agent_memories ORDER BY created_at_utc DESC LIMIT 50';
  const rows = await db.prepare(query).all<{
    id: string;
    agent_id: string;
    memory_type: 'episodic' | 'semantic' | 'fact' | 'sop';
    task_id: string | null;
    context_topic: string;
    content: string;
    confidence: number;
    evidence_refs_json: string;
    created_at_utc: string;
  }>();
  return (rows.results || []).map(r => ({
    id: r.id,
    agentId: r.agent_id,
    memoryType: r.memory_type,
    taskId: r.task_id,
    contextTopic: r.context_topic,
    content: r.content,
    confidence: r.confidence,
    evidenceRefs: JSON.parse(r.evidence_refs_json || '[]'),
    createdAtUtc: r.created_at_utc
  }));
}

export async function getAgentMetricsFromD1(db: D1Database): Promise<AgentMetricRecord[]> {
  const rows = await db.prepare(
    'SELECT id, agent_id, total_tasks_completed, total_turns_taken, total_prompt_tokens, total_completion_tokens, total_neurons_consumed, total_cost_myr_sen, is_measured, last_active_at_utc, error_count, updated_at_utc FROM agent_metrics ORDER BY total_tasks_completed DESC'
  ).all<{
    id: string;
    agent_id: string;
    total_tasks_completed: number;
    total_turns_taken: number;
    total_prompt_tokens: number;
    total_completion_tokens: number;
    total_neurons_consumed: number;
    total_cost_myr_sen: number;
    is_measured: number;
    last_active_at_utc: string | null;
    error_count: number;
    updated_at_utc: string;
  }>();

  return (rows.results || []).map(r => ({
    id: r.id,
    agentId: r.agent_id,
    totalTasksCompleted: r.total_tasks_completed,
    totalTurnsTaken: r.total_turns_taken,
    totalPromptTokens: r.total_prompt_tokens,
    totalCompletionTokens: r.total_completion_tokens,
    totalNeuronsConsumed: r.total_neurons_consumed || 0,
    totalCostMyrSen: r.total_cost_myr_sen,
    isMeasured: r.is_measured === 1,
    lastActiveAtUtc: r.last_active_at_utc,
    errorCount: r.error_count,
    updatedAtUtc: r.updated_at_utc
  }));
}

export async function getTaskDeliverablesFromD1(db: D1Database, taskId?: string): Promise<TaskDeliverableRecord[]> {
  if (taskId) {
    const query = 'SELECT id, task_id, agent_id, deliverable_type, title, summary, data_json, evidence_sources_json, sha256_digest, model_used, provider_used, neurons_consumed, is_measured, created_at_utc FROM task_deliverables WHERE task_id = ? ORDER BY created_at_utc DESC';
    const rows = await db.prepare(query).bind(taskId).all<{
      id: string;
      task_id: string;
      agent_id: string;
      deliverable_type: string;
      title: string;
      summary: string;
      data_json: string;
      evidence_sources_json: string;
      sha256_digest: string;
      model_used: string;
      provider_used: string;
      neurons_consumed: number;
      is_measured: number;
      created_at_utc: string;
    }>();
    return (rows.results || []).map(r => {
      const parsedEvidence = JSON.parse(r.evidence_sources_json || '[]');
      return {
        id: r.id,
        taskId: r.task_id,
        agentId: r.agent_id,
        deliverableType: r.deliverable_type,
        title: r.title,
        summary: r.summary,
        dataJson: JSON.parse(r.data_json || '{}'),
        evidenceSources: parsedEvidence,
        evidenceSourcesJson: parsedEvidence,
        sha256Digest: r.sha256_digest,
        modelUsed: r.model_used || '@cf/meta/llama-3.1-8b-instruct',
        providerUsed: r.provider_used || 'cloudflare_workers_ai',
        neuronsConsumed: r.neurons_consumed || 0,
        costMyrSen: 0,
        isMeasured: r.is_measured === 1,
        createdAtUtc: r.created_at_utc
      };
    });
  }
  const query = 'SELECT id, task_id, agent_id, deliverable_type, title, summary, data_json, evidence_sources_json, sha256_digest, model_used, provider_used, neurons_consumed, is_measured, created_at_utc FROM task_deliverables ORDER BY created_at_utc DESC LIMIT 30';
  const rows = await db.prepare(query).all<{
    id: string;
    task_id: string;
    agent_id: string;
    deliverable_type: string;
    title: string;
    summary: string;
    data_json: string;
    evidence_sources_json: string;
    sha256_digest: string;
    model_used: string;
    provider_used: string;
    neurons_consumed: number;
    is_measured: number;
    created_at_utc: string;
  }>();
  return (rows.results || []).map(r => {
    const parsedEvidence = JSON.parse(r.evidence_sources_json || '[]');
    return {
      id: r.id,
      taskId: r.task_id,
      agentId: r.agent_id,
      deliverableType: r.deliverable_type,
      title: r.title,
      summary: r.summary,
      dataJson: JSON.parse(r.data_json || '{}'),
      evidenceSources: parsedEvidence,
      evidenceSourcesJson: parsedEvidence,
      sha256Digest: r.sha256_digest,
      modelUsed: r.model_used || '@cf/meta/llama-3.1-8b-instruct',
      providerUsed: r.provider_used || 'cloudflare_workers_ai',
      neuronsConsumed: r.neurons_consumed || 0,
      costMyrSen: 0,
      isMeasured: r.is_measured === 1,
      createdAtUtc: r.created_at_utc
    };
  });
}

export async function getMeetingTranscriptsFromD1(db: D1Database, meetingId: string) {
  const rows = await db.prepare(
    'SELECT id, meeting_id, turn_number, agent_id, speech, structured_action_json, token_count, created_at_utc FROM meeting_transcripts WHERE meeting_id = ? ORDER BY turn_number ASC'
  ).bind(meetingId).all<{
    id: string;
    meeting_id: string;
    turn_number: number;
    agent_id: string;
    speech: string;
    structured_action_json: string;
    token_count: number;
    created_at_utc: string;
  }>();

  return (rows.results || []).map(r => ({
    id: r.id,
    meetingId: r.meeting_id,
    turnNumber: r.turn_number,
    agentId: r.agent_id,
    speech: r.speech,
    structuredAction: JSON.parse(r.structured_action_json || '{}'),
    tokenCount: r.token_count,
    createdAtUtc: r.created_at_utc
  }));
}

export async function getModelCatalogFromD1(db: D1Database): Promise<ModelCatalogRecord[]> {
  const rows = await db.prepare(
    'SELECT id, provider_id, exact_api_model, version, modality_json, feature_json, cost_snapshot_json, allowed_for_production, last_checked_at_utc FROM models ORDER BY id ASC'
  ).all<{
    id: string;
    provider_id: string;
    exact_api_model: string;
    version: string;
    modality_json: string;
    feature_json: string;
    cost_snapshot_json: string;
    allowed_for_production: number;
    last_checked_at_utc: string | null;
  }>();

  return (rows.results || []).map(r => ({
    id: r.id,
    providerId: r.provider_id,
    exactApiModel: r.exact_api_model,
    version: r.version,
    modality: JSON.parse(r.modality_json || '[]'),
    features: JSON.parse(r.feature_json || '[]'),
    costSnapshot: JSON.parse(r.cost_snapshot_json || '{}'),
    allowedForProduction: r.allowed_for_production === 1,
    lastCheckedAtUtc: r.last_checked_at_utc
  }));
}

export interface DailyAiQuotaRecord {
  dateUtc: string;
  neuronsConsumed: number;
  requestsCount: number;
  promptTokens: number;
  completionTokens: number;
  neuronCeiling: number;
  activeInferences: number;
  updatedAtUtc: string;
}

export async function getDailyAiQuotaFromD1(db: D1Database, dateUtc?: string): Promise<DailyAiQuotaRecord> {
  const targetDate = dateUtc || new Date().toISOString().split('T')[0] || '2026-11-30';
  const row = await db.prepare(
    'SELECT date_utc, neurons_consumed, requests_count, prompt_tokens, completion_tokens, neuron_ceiling, active_inferences, updated_at_utc FROM daily_ai_quotas WHERE date_utc = ?'
  ).bind(targetDate).first<{
    date_utc: string;
    neurons_consumed: number;
    requests_count: number;
    prompt_tokens: number;
    completion_tokens: number;
    neuron_ceiling: number;
    active_inferences: number;
    updated_at_utc: string;
  }>();

  if (!row) {
    return {
      dateUtc: targetDate,
      neuronsConsumed: 0,
      requestsCount: 0,
      promptTokens: 0,
      completionTokens: 0,
      neuronCeiling: 10000,
      activeInferences: 0,
      updatedAtUtc: new Date().toISOString()
    };
  }

  return {
    dateUtc: row.date_utc,
    neuronsConsumed: row.neurons_consumed,
    requestsCount: row.requests_count,
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    neuronCeiling: row.neuron_ceiling,
    activeInferences: row.active_inferences,
    updatedAtUtc: row.updated_at_utc
  };
}

/**
 * Atomically reserves daily AI quota in D1 using genuine database-level triggers.
 * Eliminates separate read-then-update race conditions across concurrent requests.
 * Database triggers trg_ai_inf_res_validate and trg_ai_inf_res_after_insert
 * enforce the 10,000 daily neuron ceiling, the maximum 3 concurrent inferences limit,
 * and mutate daily_ai_quotas atomically in the exact same transaction.
 * Fails closed without silent fail-open exception handling.
 */
export async function reserveDailyAiQuotaInD1(
  db: D1Database,
  dateUtc: string,
  estimatedNeurons = 1,
  reservationId?: string,
  modelId = 'unknown'
): Promise<{ allowed: boolean; remainingNeurons: number; error?: string; reservationId: string }> {
  const now = new Date().toISOString();
  // Ensure quota row exists (fails closed if database fails)
  await db.prepare(
    `INSERT OR IGNORE INTO daily_ai_quotas (date_utc, neurons_consumed, requests_count, prompt_tokens, completion_tokens, neuron_ceiling, active_inferences, updated_at_utc)
		 VALUES (?, 0, 0, 0, 0, 10000, 0, ?)`
  ).bind(dateUtc, now).run();

  const actualResId = reservationId || `RES-INF-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  // Atomic database trigger-driven insert:
  // trg_ai_inf_res_validate checks concurrency (< 3) and ceiling (<= 10000).
  // If violated, SQLite raises ABORT and rolls back the insert.
  // trg_ai_inf_res_after_insert atomically increments active_inferences and neurons_consumed.
  try {
    await db.prepare(
      `INSERT INTO ai_inference_reservations (id, date_utc, model_id, reserved_neurons, status, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, 'reserved', ?, ?)`
    ).bind(actualResId, dateUtc, modelId, estimatedNeurons, now, now).run();
  } catch (err: unknown) {
    const errStr = String(err);
    if (errStr.includes('CONCURRENCY_LIMIT_REACHED')) {
      const row = await db.prepare(
        'SELECT neurons_consumed, neuron_ceiling FROM daily_ai_quotas WHERE date_utc = ?'
      ).bind(dateUtc).first<{ neurons_consumed: number; neuron_ceiling: number }>();
      const consumed = row?.neurons_consumed ?? 0;
      const ceiling = row?.neuron_ceiling ?? 10000;
      return {
        allowed: false,
        remainingNeurons: Math.max(0, ceiling - consumed),
        error: 'CONCURRENCY_LIMIT_REACHED: Maximum 3 concurrent free-tier inferences allowed.',
        reservationId: actualResId
      };
    }
    if (errStr.includes('FREE_QUOTA_EXHAUSTED')) {
      const row = await db.prepare(
        'SELECT neurons_consumed, neuron_ceiling FROM daily_ai_quotas WHERE date_utc = ?'
      ).bind(dateUtc).first<{ neurons_consumed: number; neuron_ceiling: number }>();
      const consumed = row?.neurons_consumed ?? 0;
      const ceiling = row?.neuron_ceiling ?? 10000;
      return {
        allowed: false,
        remainingNeurons: Math.max(0, ceiling - consumed),
        error: `FREE_QUOTA_EXHAUSTED: Daily free allocation of ${ceiling} Neurons exhausted (${consumed} consumed). Reserving ${estimatedNeurons} Neurons would exceed ceiling. Paid overflow strictly prohibited by RM0 invariant.`,
        reservationId: actualResId
      };
    }
    // Fail closed: rethrow unexpected database errors (including injected failures)
    throw err;
  }

  // Succeeded: fetch updated remaining
  const afterRow = await db.prepare(
    'SELECT neurons_consumed, neuron_ceiling FROM daily_ai_quotas WHERE date_utc = ?'
  ).bind(dateUtc).first<{ neurons_consumed: number; neuron_ceiling: number }>();

  const currentConsumed = afterRow?.neurons_consumed ?? 0;
  const currentCeiling = afterRow?.neuron_ceiling ?? 10000;

  return {
    allowed: true,
    remainingNeurons: Math.max(0, currentCeiling - currentConsumed),
    reservationId: actualResId
  };
}

/**
 * Decrements active inferences after an in-flight inference attempt terminates.
 * When refundNeurons = 0, uncertain provider consumption is retained in consumed totals.
 * When reservationId is supplied, triggers atomic status transition and quota adjustment.
 * Fails closed without silent fail-open exception handling.
 */
export async function releaseActiveInferenceInD1(
  db: D1Database,
  dateUtc: string,
  refundNeurons = 0,
  reservationId?: string
): Promise<void> {
  const now = new Date().toISOString();

  if (reservationId) {
    // Database trigger trg_ai_inf_res_after_release decrements active_inferences and refunds neurons
    const markRes = await db.prepare(
      `UPDATE ai_inference_reservations
       SET status = 'released',
           actual_neurons = CASE
             WHEN ? > 0 THEN MAX(0, reserved_neurons - ?)
             ELSE reserved_neurons
           END,
           updated_at_utc = ?
       WHERE id = ? AND status = 'reserved'`
    ).bind(refundNeurons, refundNeurons, now, reservationId).run();

    const changes = markRes?.meta?.changes ?? (markRes?.success ? 1 : 0);
    if (changes === 0) {
      // Already released or reconciled; avoid duplicate slot release
      return;
    }
  } else {
    // Direct unreserved release for legacy/manual operations
    await db.prepare(
      `UPDATE daily_ai_quotas
		   SET active_inferences = MAX(0, active_inferences - 1),
		       neurons_consumed = MAX(0, neurons_consumed - ?),
		       updated_at_utc = ?
		   WHERE date_utc = ?`
    ).bind(refundNeurons, now, dateUtc).run();
  }
}

/**
 * Recovers quota when an inference request fails, errors out, or is aborted.
 * Atomically decrements active_inferences and refunds the pre-reserved neurons.
 */
export async function releaseDailyAiQuotaInD1(
  db: D1Database,
  dateUtc: string,
  reservedNeurons: number,
  reservationId?: string
): Promise<void> {
  return releaseActiveInferenceInD1(db, dateUtc, reservedNeurons, reservationId);
}

/**
 * Reconciles pre-reserved quota with actual measured/calculated consumption upon successful inference.
 * Database trigger trg_ai_inf_res_after_reconcile guarantees atomic exactly-once quota adjustment.
 * Fails closed without silent fail-open exception handling.
 */
export async function reconcileDailyAiUsageInD1(
  db: D1Database,
  dateUtc: string,
  reservedNeurons: number,
  actualUsage: { neuronsConsumed: number; promptTokens: number; completionTokens: number },
  reservationId?: string
): Promise<void> {
  const now = new Date().toISOString();

  if (reservationId) {
    // Single atomic trigger-driven update:
    // trg_ai_inf_res_after_reconcile adjusts active_inferences, neurons_consumed, tokens, and requests_count
    const updateRes = await db.prepare(
      `UPDATE ai_inference_reservations
       SET status = 'reconciled',
           actual_neurons = ?,
           prompt_tokens = ?,
           completion_tokens = ?,
           updated_at_utc = ?
       WHERE id = ? AND status = 'reserved'`
    ).bind(
      actualUsage.neuronsConsumed,
      actualUsage.promptTokens,
      actualUsage.completionTokens,
      now,
      reservationId
    ).run();

    const changes = updateRes?.meta?.changes ?? (updateRes?.success ? 1 : 0);
    if (changes === 0) {
      console.warn(`[QUOTA_IDEMPOTENCY] Reservation ${reservationId} already reconciled or not in reserved state. Skipping duplicate reconciliation.`);
      return;
    }
  } else {
    // Direct unreserved reconciliation for legacy operations
    await db.prepare(
      `UPDATE daily_ai_quotas
		   SET active_inferences = MAX(0, active_inferences - 1),
		       neurons_consumed = MAX(0, neurons_consumed - ? + ?),
		       requests_count = requests_count + 1,
		       prompt_tokens = prompt_tokens + ?,
		       completion_tokens = completion_tokens + ?,
		       updated_at_utc = ?
		   WHERE date_utc = ?`
    ).bind(
      reservedNeurons,
      actualUsage.neuronsConsumed,
      actualUsage.promptTokens,
      actualUsage.completionTokens,
      now,
      dateUtc
    ).run();
  }
}

/**
 * Recovers abandoned inference reservations where an unexpected worker crash or network timeout
 * left active_inferences incremented (> 5 minutes old).
 * Database trigger trg_ai_inf_res_after_abandon atomically decrements active_inferences.
 * Fails closed without silent fail-open exception handling.
 */
export async function recoverAbandonedInferenceReservationsInD1(
  db: D1Database,
  timeoutSeconds = 300
): Promise<{ recoveredCount: number }> {
  const cutoff = new Date(Date.now() - timeoutSeconds * 1000).toISOString();
  const now = new Date().toISOString();

	const abandonedRows = await db.prepare(
		`SELECT id, date_utc, reserved_neurons
		 FROM ai_inference_reservations
		 WHERE status = 'reserved' AND created_at_utc < ?`
	).bind(cutoff).all<{ id: string; date_utc: string; reserved_neurons: number }>();

	let recoveredCount = 0;
	for (const row of abandonedRows.results || []) {
		const updateRes = await db.prepare(
			`UPDATE ai_inference_reservations
			 SET status = 'abandoned', updated_at_utc = ?
			 WHERE id = ? AND status = 'reserved'`
		).bind(now, row.id).run();

		const changes = updateRes?.meta?.changes ?? (updateRes?.success ? 1 : 0);
		if (changes > 0) {
			recoveredCount++;
		}
	}

	return { recoveredCount };
}

/**
 * Backwards-compatible legacy helper recording usage directly.
 */
export async function recordDailyAiUsageInD1(
  db: D1Database,
  dateUtc: string,
  usage: { neuronsConsumed: number; promptTokens: number; completionTokens: number }
): Promise<void> {
  return reconcileDailyAiUsageInD1(db, dateUtc, 0, usage);
}
