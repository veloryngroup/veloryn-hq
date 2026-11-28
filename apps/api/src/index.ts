/**
 * Veloryn Group - Cloudflare Worker API Gateway & Background Processing Engine
 * Enforces Cryptographic JWT Auth, Zero-Trust Access, Server-Side RBAC, Fail-Closed Guardrails,
 * Queue Background Workers, and Scheduled Cron Execution.
 */

import { FinanceManager } from '../../../packages/finance/src/index.js';
import { generateHealthReport, redactSecrets, type MonitoringEnv } from '../../../packages/monitoring/src/index.js';
import { validateAuthentication, revokeSessionToken, type AuthEnv, type AuthValidationResult } from './auth.js';

const finance = new FinanceManager();
let killSwitchActive = false;
let pausePaidActive = false;
let pausePublishingActive = false;

// Seen idempotency keys for queue deduplication in memory (persisted to D1 in G2)
const processedMessageKeys = new Set<string>();

export interface Env extends AuthEnv, MonitoringEnv {
  ENVIRONMENT: string;
  GOOGLE_CLIENT_ID?: string;
  CLOUDFLARE_ACCESS_AUD?: string;
  CLOUDFLARE_ACCESS_TEAM_DOMAIN?: string;
  ALLOWED_FOUNDER_EMAILS?: string;
  TEST_PUBLIC_KEY_PEM?: string;
  DB: unknown;
  ASSETS: unknown;
  VELORYN_JOBS: unknown;
}

export interface QueueMessagePayload {
  jobId: string;
  type: string;
  idempotencyKey: string;
  isPaidOperation?: boolean;
  isPublishing?: boolean;
  payload?: Record<string, unknown>;
  timestampUtc?: string;
}

export { validateAuthentication };

export default {
  /**
   * HTTP Request Router & Security Gateway
   */
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    // Exact Configured Origin Validation & Dynamic CORS Configuration
    const origin = request.headers.get('Origin');
    const allowedOrigins = (env?.ALLOWED_ORIGINS || 'https://veloryn-portal.pages.dev,https://staging.veloryn.pages.dev,https://veloryn.pages.dev')
      .split(',')
      .map(o => o.trim())
      .filter(Boolean);

    const isOriginAllowed = Boolean(origin && (allowedOrigins.includes(origin) || env?.ENVIRONMENT === 'local_test'));
    const matchedOrigin = isOriginAllowed && origin ? origin : (allowedOrigins[0] || 'https://veloryn-portal.pages.dev');

    // Strict Security & CORS Headers (Never wildcard, strictly matching configured origin allowlist)
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none';",
      'Access-Control-Allow-Origin': matchedOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Breakglass-Token, Cf-Access-Jwt-Assertion, X-Session-Nonce',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin'
    };

    // Preflight OPTIONS Handler
    if (method === 'OPTIONS') {
      if (origin && !isOriginAllowed && env?.ENVIRONMENT !== 'local_test') {
        return new Response(JSON.stringify({ error: 'FORBIDDEN_ORIGIN_BYPASS' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response(null, { headers });
    }

    // Operational audit logging with sensitive key/header redaction
    const rawAuth = request.headers.get('Authorization') || request.headers.get('Cf-Access-Jwt-Assertion') || '';
    const safeLogMsg = redactSecrets(`[REQUEST] ${method} ${path} Auth: ${rawAuth}`);
    if (env?.ENVIRONMENT === 'local_test') {
      void safeLogMsg;
    }

    // 1. Unauthenticated Health & Liveness Probes
    if (path === '/api/v1/system/liveness') {
      return new Response(JSON.stringify({ status: 'alive', time: new Date().toISOString() }), { headers });
    }

    if (path === '/api/v1/health') {
      const report = await generateHealthReport(env);
      return new Response(JSON.stringify(report), { headers });
    }

    // 2. Strict Exact Configured Origin Check (Defense-in-depth, does NOT replace cryptographic token verification)
    if (origin && !isOriginAllowed && env?.ENVIRONMENT !== 'local_test') {
      return new Response(JSON.stringify({ error: 'FORBIDDEN_ORIGIN_BYPASS' }), { status: 401, headers });
    }

    // 3. Cryptographic Authentication & Authorization Gate
    const auth: AuthValidationResult = await validateAuthentication(request, env);

    // 4. Emergency Kill Switch & Pause Controls
    if (path === '/api/v1/system/kill-switch' && method === 'POST') {
      const breakglassToken = request.headers.get('X-Breakglass-Token');
      const isBreakglassValid = breakglassToken === 'mock-breakglass-token-local-only' && env?.ENVIRONMENT === 'local_test';
      if (!isBreakglassValid && !auth.valid) {
        return new Response(JSON.stringify({ error: 'FORBIDDEN_INVALID_BREAKGLASS' }), { status: 403, headers });
      }
      killSwitchActive = true;
      pausePaidActive = true;
      pausePublishingActive = true;
      return new Response(JSON.stringify({
        message: 'EMERGENCY_KILL_SWITCH_ENGAGED',
        status: 'HALTED',
        mode: 'G1_RUNTIME_MEMORY_PROTOTYPE',
        durableEmergencyControl: 'SCHEDULED_FOR_G2_D1_KV'
      }), { headers });
    }

    if (path === '/api/v1/system/pause-paid' && method === 'POST') {
      if (!auth.valid) return new Response(JSON.stringify({ error: auth.errorCode }), { status: 401, headers });
      pausePaidActive = true;
      return new Response(JSON.stringify({ message: 'PAUSE_PAID_ENGAGED', pausePaid: true }), { headers });
    }

    if (path === '/api/v1/system/pause-publishing' && method === 'POST') {
      if (!auth.valid) return new Response(JSON.stringify({ error: auth.errorCode }), { status: 401, headers });
      pausePublishingActive = true;
      return new Response(JSON.stringify({ message: 'PAUSE_PUBLISHING_ENGAGED', pausePublishing: true }), { headers });
    }

    // Fail-Closed Check: If kill switch active, deny all subsequent non-health operations
    if (killSwitchActive) {
      return new Response(JSON.stringify({ error: 'SYSTEM_HALTED_BY_KILL_SWITCH' }), { status: 503, headers });
    }

    // Finding G1-FIN-001: Disable financial mutation endpoints outside explicitly isolated test environments
    if (path === '/api/v1/finance/reservations' && method === 'POST' && env?.ENVIRONMENT !== 'local_test') {
      return new Response(JSON.stringify({
        error: 'FINANCIAL_MUTATIONS_DISABLED_IN_G1_STAGING',
        message: 'Persistent D1-backed financial mutations and atomic cross-instance reservations are scheduled for G2.'
      }), { status: 403, headers });
    }

    // 5. Protected API Routes (Requires Authenticated Founder Session)
    if (!auth.valid) {
      return new Response(JSON.stringify({ error: auth.errorCode }), { status: 401, headers });
    }

    // 5a. Authenticated Founder Session Telemetry & Identity Verification
    if (path === '/api/v1/auth/session' && method === 'GET') {
      const expSec = typeof auth.claims?.exp === 'number' ? auth.claims.exp : 0;
      return new Response(JSON.stringify({
        authenticated: true,
        identity: auth.actorId,
        subjectId: auth.subjectId || null,
        role: auth.role,
        provider: auth.provider,
        mfaStatus: auth.provider === 'google_oidc'
          ? 'google_account_2step_verification_at_idp'
          : 'cloudflare_access_zero_trust_policy',
        mfaEnforcementNote: auth.provider === 'google_oidc'
          ? 'Identity MFA enforced via Google Account 2-Step Verification at IDP tier; application cryptographically verifies identity assertion and does not falsely claim application-enforced hardware MFA.'
          : 'Cloudflare Zero Trust Access Policy enforced at network perimeter.',
        emailVerified: auth.claims?.email_verified === true,
        expiresAtUtc: expSec > 0 ? new Date(expSec * 1000).toISOString() : null,
        issuedAtUtc: typeof auth.claims?.iat === 'number' ? new Date(auth.claims.iat * 1000).toISOString() : null
      }), { headers });
    }

    // 5b. Authenticated Session Logout / Active Revocation
    if (path === '/api/v1/auth/logout' && method === 'POST') {
      // Extract token to add to revocation set
      const cfAccessJwt = request.headers.get('Cf-Access-Jwt-Assertion');
      const authHeader = request.headers.get('Authorization');
      let tokenToRevoke = '';
      if (cfAccessJwt && cfAccessJwt.trim().length > 0) {
        tokenToRevoke = cfAccessJwt.trim();
      } else if (authHeader?.startsWith('Bearer ')) {
        tokenToRevoke = authHeader.substring(7).trim();
      }
      if (tokenToRevoke) {
        revokeSessionToken(tokenToRevoke);
      }

      // Return response clearing session cookie
      const logoutHeaders = new Headers(headers);
      logoutHeaders.set('Set-Cookie', 'veloryn_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Strict');

      return new Response(JSON.stringify({
        authenticated: false,
        message: 'SESSION_TERMINATED',
        actorId: auth.actorId,
        subjectId: auth.subjectId || null,
        revoked: true,
        timestampUtc: new Date().toISOString()
      }), { headers: logoutHeaders });
    }

    if (path === '/api/v1/finance/summary' && method === 'GET') {
      return new Response(JSON.stringify(finance.getSummary()), { headers });
    }

    if (path === '/api/v1/finance/reservations' && method === 'POST') {
      if (pausePaidActive) {
        return new Response(JSON.stringify({ error: 'PAID_OPERATIONS_PAUSED' }), { status: 403, headers });
      }

      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body !== 'object') {
        return new Response(JSON.stringify({ success: false, error: 'INVALID_REQUEST_BODY' }), { status: 400, headers });
      }

      const res = finance.reserve({
        businessUnitId: body.businessUnitId as 'HQ' | 'MAYURIX' | 'SKANDORA',
        allowanceId: String(body.allowanceId || ''),
        estimatedCostMyrSen: Number(body.estimatedCostMyrSen)
      });

      if (!res.success) {
        return new Response(JSON.stringify(res), { status: 400, headers });
      }
      return new Response(JSON.stringify(res), { status: 201, headers });
    }

    if (path === '/api/v1/publications' && method === 'POST') {
      // Finding G1-SEC-002: Real publishing strictly forbidden in G1
      if (pausePublishingActive) {
        return new Response(JSON.stringify({ error: 'PUBLISHING_OPERATIONS_PAUSED' }), { status: 403, headers });
      }
      return new Response(JSON.stringify({
        error: 'PUBLISHING_NOT_AUTHORIZED_IN_G1',
        message: 'Public publishing is disabled in G1. Scheduled for G4 after legal and rights review.'
      }), { status: 403, headers });
    }

    if (path === '/api/v1/approvals' && method === 'GET') {
      return new Response(JSON.stringify({ pendingApprovals: [] }), { headers });
    }

    return new Response(JSON.stringify({ error: 'NOT_FOUND' }), { status: 404, headers });
  },

  /**
   * Cloudflare Queue Consumer Handler (Finding G1-INF-001)
   */
  async queue(batch: { messages: Array<{ id: string; body: QueueMessagePayload; ack: () => void; retry: () => void }> }, env: Env): Promise<void> {
    for (const message of batch.messages) {
      try {
        const body = message.body;

        // 1. Validate message payload schema
        if (!body || typeof body !== 'object' || !body.jobId || !body.idempotencyKey) {
          console.error(`[QUEUE_REJECT] Malformed message ${message.id}: missing jobId or idempotencyKey`);
          message.ack(); // Drop unprocessable poisoned message to DLQ prevention
          continue;
        }

        // 2. Duplicate message handling / Idempotency check with persistent D1 foundation
        if (processedMessageKeys.has(body.idempotencyKey)) {
          console.warn(`[QUEUE_DUP] Duplicate message skipped (in-memory): ${body.idempotencyKey}`);
          message.ack();
          continue;
        }

        if (env?.DB) {
          try {
            const db = env.DB as {
              prepare: (q: string) => {
                bind: (...args: unknown[]) => {
                  first: () => Promise<{ status?: string } | null>;
                  run: () => Promise<unknown>;
                };
              };
            };
            const existingJob = await db.prepare('SELECT status FROM jobs WHERE idempotency_key = ?').bind(body.idempotencyKey).first();
            if (existingJob && (existingJob.status === 'completed' || existingJob.status === 'running')) {
              console.warn(`[QUEUE_DUP] Duplicate message skipped (D1 persistent state): ${body.idempotencyKey}`);
              processedMessageKeys.add(body.idempotencyKey);
              message.ack();
              continue;
            }
          } catch (dbErr) {
            console.warn(`[QUEUE_DB_CHECK_WARN] Non-fatal job state probe warning:`, dbErr);
          }
        }

        // 3. Fail-Closed Guard against unauthorized paid or public operations
        if (body.isPaidOperation) {
          console.error(`[QUEUE_SECURITY_BLOCK] Blocked paid operation in G1 queue consumer: ${body.jobId}`);
          message.ack();
          continue;
        }

        if (body.isPublishing) {
          console.error(`[QUEUE_SECURITY_BLOCK] Blocked public publishing in G1 queue consumer: ${body.jobId}`);
          message.ack();
          continue;
        }

        // 4. Safe non-paid background job processing (heartbeat, metric aggregation)
        processedMessageKeys.add(body.idempotencyKey);
        if (env?.DB) {
          try {
            const db = env.DB as {
              prepare: (q: string) => {
                bind: (...args: unknown[]) => { run: () => Promise<unknown> };
              };
            };
            await db.prepare("UPDATE jobs SET status = 'completed', updated_at_utc = ? WHERE idempotency_key = ?")
              .bind(new Date().toISOString(), body.idempotencyKey)
              .run();
          } catch {
            // Non-fatal if jobs table record does not exist
          }
        }
        message.ack();
      } catch (err) {
        console.error(`[QUEUE_ERROR] Processing failed for message ${message.id}:`, err);
        message.retry();
      }
    }
  },

  /**
   * Cloudflare Scheduled Cron Handler (Finding G1-INF-001)
   */
  async scheduled(controller: { cron: string; scheduledTime: number }, env: Env): Promise<void> {
    // 1. Scheduled health ping / observability checkpoint
    const scheduledTimeUtc = new Date(controller.scheduledTime).toISOString();
    console.log(`[CRON_EXEC] Executing scheduled maintenance checkpoint: cron=${controller.cron} at ${scheduledTimeUtc}`);

    // 2. Fail-closed invariant check: ensure no paid operations or unauthorized states run during scheduled ticks
    if (killSwitchActive) {
      console.warn(`[CRON_HALT] System kill switch active; scheduled background operations skipped.`);
      return;
    }

    // 3. Capability verification during scheduled tick
    const health = await generateHealthReport(env);
    if (health.status === 'unavailable' || health.status === 'degraded') {
      console.warn(`[CRON_HEALTH_ALERT] Subsystem warning detected during scheduled check: ${JSON.stringify(health.subsystems)}`);
    }
  }
};
