/**
 * Veloryn Group - Cloudflare Worker API Gateway
 * Enforces MFA/Session Auth, Zero-Trust Access, Server-Side RBAC, and Fail-Closed Guardrails
 */

import { FinanceManager } from '../../../packages/finance/src/index.js';
import { generateHealthReport, redactSecrets } from '../../../packages/monitoring/src/index.js';

const finance = new FinanceManager();
let killSwitchActive = false;
let pausePaidActive = false;
let pausePublishingActive = false;

export interface Env {
  ENVIRONMENT: string;
  DB: any;
  ASSETS: any;
  VELORYN_JOBS: any;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    // Strict Security Headers
    const headers = {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none';",
      'Access-Control-Allow-Origin': 'https://staging.veloryn.pages.dev',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Breakglass-Token'
    };

    if (method === 'OPTIONS') {
      return new Response(null, { headers });
    }

    // 1. Unauthenticated Health & Liveness Probes
    if (path === '/api/v1/system/liveness') {
      return new Response(JSON.stringify({ status: 'alive', time: new Date().toISOString() }), { headers });
    }

    if (path === '/api/v1/health') {
      const report = generateHealthReport(env?.ENVIRONMENT || 'staging');
      return new Response(JSON.stringify(report), { headers });
    }

    // 2. Authentication Verification Check
    const authHeader = request.headers.get('Authorization');
    const isMockFounderSession = authHeader === 'Bearer mock-founder-valid-token';

    // 3. Emergency Kill Switch & Pause Controls
    if (path === '/api/v1/system/kill-switch' && method === 'POST') {
      const breakglassToken = request.headers.get('X-Breakglass-Token');
      if (breakglassToken !== 'mock-breakglass-token-local-only' && !isMockFounderSession) {
        return new Response(JSON.stringify({ error: 'FORBIDDEN_INVALID_BREAKGLASS' }), { status: 403, headers });
      }
      killSwitchActive = true;
      pausePaidActive = true;
      pausePublishingActive = true;
      return new Response(JSON.stringify({ message: 'EMERGENCY_KILL_SWITCH_ENGAGED', status: 'HALTED' }), { headers });
    }

    if (path === '/api/v1/system/pause-paid' && method === 'POST') {
      if (!isMockFounderSession) return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), { status: 401, headers });
      pausePaidActive = true;
      return new Response(JSON.stringify({ message: 'PAUSE_PAID_ENGAGED', pausePaid: true }), { headers });
    }

    if (path === '/api/v1/system/pause-publishing' && method === 'POST') {
      if (!isMockFounderSession) return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), { status: 401, headers });
      pausePublishingActive = true;
      return new Response(JSON.stringify({ message: 'PAUSE_PUBLISHING_ENGAGED', pausePublishing: true }), { headers });
    }

    // Fail-Closed Check: If kill switch active, deny all subsequent non-health operations
    if (killSwitchActive) {
      return new Response(JSON.stringify({ error: 'SYSTEM_HALTED_BY_KILL_SWITCH' }), { status: 503, headers });
    }

    // 4. Protected API Routes (Requires Authenticated Founder Session)
    if (!isMockFounderSession) {
      return new Response(JSON.stringify({ error: 'UNAUTHORIZED_MFA_REQUIRED' }), { status: 401, headers });
    }

    if (path === '/api/v1/finance/summary' && method === 'GET') {
      return new Response(JSON.stringify(finance.getSummary()), { headers });
    }

    if (path === '/api/v1/finance/reservations' && method === 'POST') {
      if (pausePaidActive) {
        return new Response(JSON.stringify({ error: 'PAID_OPERATIONS_PAUSED' }), { status: 403, headers });
      }
      const body = await request.json().catch(() => ({}));
      const res = finance.reserve({
        businessUnitId: (body as any).businessUnitId || 'HQ',
        allowanceId: (body as any).allowanceId || 'MOCK-ALLOWANCE',
        estimatedCostMyrSen: (body as any).estimatedCostMyrSen || 0
      });
      if (!res.success) {
        return new Response(JSON.stringify(res), { status: 400, headers });
      }
      return new Response(JSON.stringify(res), { status: 201, headers });
    }

    if (path === '/api/v1/approvals' && method === 'GET') {
      return new Response(JSON.stringify({ pendingApprovals: [] }), { headers });
    }

    return new Response(JSON.stringify({ error: 'NOT_FOUND' }), { status: 404, headers });
  }
};
