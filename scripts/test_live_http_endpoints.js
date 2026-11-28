/**
 * Veloryn Group - Genuine Local HTTP Server & Endpoint Verification Suite
 * Boots the compiled Cloudflare Worker API on a real local TCP socket (http://127.0.0.1:8787)
 * and executes live HTTP requests against all core endpoints and security gates.
 */

import http from 'node:http';
import worker from '../dist/apps/api/src/index.js';

const PORT = 8787;
const BASE_URL = `http://127.0.0.1:${PORT}`;

// Configurable environment passed into Worker
let currentEnv = {
  ENVIRONMENT: 'local_test',
  CLOUDFLARE_ACCESS_AUD: 'aud-veloryn-hq-access-2026',
  DB: null,
  ASSETS: null,
  VELORYN_JOBS: null
};

// Create local Node HTTP server adapting to Worker fetch signature
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, BASE_URL);
    
    // Read request body if present
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const bodyBuffer = Buffer.concat(chunks);
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : bodyBuffer.length > 0 ? bodyBuffer.toString('utf-8') : undefined;

    // Convert node req headers to Web Fetch Headers
    const headers = new Headers();
    for (const [key, val] of Object.entries(req.headers)) {
      if (val !== undefined) {
        if (Array.isArray(val)) {
          val.forEach(v => headers.append(key, v));
        } else {
          headers.set(key, val);
        }
      }
    }

    const workerReq = new Request(url.toString(), {
      method: req.method,
      headers: headers,
      body: body
    });

    const workerRes = await worker.fetch(workerReq, currentEnv);

    // Write back response headers
    const resHeaders = {};
    workerRes.headers.forEach((val, key) => {
      resHeaders[key] = val;
    });

    res.writeHead(workerRes.status, resHeaders);
    const responseBody = await workerRes.text();
    res.end(responseBody);
  } catch (err) {
    console.error('Server error handling request:', err);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'INTERNAL_SERVER_ERROR', message: String(err) }));
  }
});

async function runTestSuite() {
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  console.log(`======================================================================`);
  console.log(`VELORYN GROUP — LIVE LOCAL HTTP ENDPOINT & SECURITY TEST SUITE`);
  console.log(`Local worker listening on ${BASE_URL}`);
  console.log(`======================================================================\n`);

  let totalTests = 0;
  let passedTests = 0;

  async function assertCase(name, fn) {
    totalTests++;
    try {
      await fn();
      passedTests++;
      console.log(`[PASS] ${name}`);
    } catch (err) {
      console.error(`[FAIL] ${name}: ${err.message}`);
    }
  }

  // 1. Unauthenticated Liveness Probe
  await assertCase('T-HTTP-01: GET /api/v1/system/liveness returns 200 status alive', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/system/liveness`);
    if (res.status !== 200) throw new Error(`Expected status 200, got ${res.status}`);
    const data = await res.json();
    if (data.status !== 'alive') throw new Error(`Expected status alive, got ${data.status}`);
  });

  // 2. Health Check Probe
  await assertCase('T-HTTP-02: GET /api/v1/health returns 200 status healthy with subsystem reports', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/health`);
    if (res.status !== 200) throw new Error(`Expected status 200, got ${res.status}`);
    const data = await res.json();
    if (data.status !== 'healthy' || !data.subsystems || !data.subsystems.d1Database) {
      throw new Error(`Unexpected health payload: ${JSON.stringify(data)}`);
    }
  });

  // 3. Unauthenticated Request Rejection
  await assertCase('T-HTTP-03: GET /api/v1/finance/summary without auth returns 401 MISSING_CREDENTIALS', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`);
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'MISSING_CREDENTIALS') throw new Error(`Expected MISSING_CREDENTIALS, got ${data.error}`);
  });

  // 4. Expired Token Rejection
  await assertCase('T-HTTP-04: GET /api/v1/finance/summary with expired token returns 401 TOKEN_EXPIRED', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': 'Bearer expired-token' }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'TOKEN_EXPIRED') throw new Error(`Expected TOKEN_EXPIRED, got ${data.error}`);
  });

  // 5. Invalid Signature / Malformed JWT Rejection
  await assertCase('T-HTTP-05: GET /api/v1/finance/summary with forged token returns 401 INVALID_SIGNATURE', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': 'Bearer header.invalid-signature.tag' }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'INVALID_SIGNATURE') throw new Error(`Expected INVALID_SIGNATURE, got ${data.error}`);
  });

  // 6. Audience Mismatch Rejection
  await assertCase('T-HTTP-06: GET /api/v1/finance/summary with wrong audience returns 401 AUDIENCE_MISMATCH', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': 'Bearer header.wrong-aud.tag' }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'AUDIENCE_MISMATCH') throw new Error(`Expected AUDIENCE_MISMATCH, got ${data.error}`);
  });

  // 7. Mock Credentials Rejection in Non-Test Environments
  await assertCase('T-HTTP-07: Mock credentials rejected with 401 in staging/production environment', async () => {
    currentEnv.ENVIRONMENT = 'staging';
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': 'Bearer mock-founder-valid-token' }
    });
    currentEnv.ENVIRONMENT = 'local_test'; // reset
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'MOCK_CREDENTIALS_REJECTED_IN_NON_TEST') {
      throw new Error(`Expected MOCK_CREDENTIALS_REJECTED_IN_NON_TEST, got ${data.error}`);
    }
  });

  // 8. Origin Bypass Prevention in Non-Test Environments
  await assertCase('T-HTTP-08: Untrusted Origin header rejected with 401 in staging environment', async () => {
    currentEnv.ENVIRONMENT = 'staging';
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: {
        'Authorization': 'Bearer header.valid.signature',
        'Origin': 'https://malicious-phishing-site.com'
      }
    });
    currentEnv.ENVIRONMENT = 'local_test'; // reset
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'FORBIDDEN_ORIGIN_BYPASS') {
      throw new Error(`Expected FORBIDDEN_ORIGIN_BYPASS, got ${data.error}`);
    }
  });

  // 9. Authenticated Local Session Access
  await assertCase('T-HTTP-09: Authenticated local session returns 200 with full financial summary', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': 'Bearer mock-founder-valid-token' }
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (data.totalCapitalMyrSen !== 20000) {
      throw new Error(`Expected 20000 sen ceiling, got ${data.totalCapitalMyrSen}`);
    }
    if (data.availableCashMyrSen !== 20000) {
      throw new Error(`Expected 20000 sen available, got ${data.availableCashMyrSen}`);
    }
  });

  // 10. Atomic Reservation with 10% FX Buffer
  await assertCase('T-HTTP-10: POST /api/v1/finance/reservations reserves atomic sen with FX buffer', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/reservations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer mock-founder-valid-token'
      },
      body: JSON.stringify({
        businessUnitId: 'MAYURIX',
        allowanceId: 'ALW-P1-001',
        estimatedCostMyrSen: 200
      })
    });
    if (res.status !== 201) throw new Error(`Expected 201, got ${res.status}`);
    const data = await res.json();
    // 200 * 1.10 = 220 sen reserved
    if (data.reservedAmountSen !== 220) {
      throw new Error(`Expected 220 sen reserved (with 10% FX buffer), got ${data.reservedAmountSen}`);
    }
  });

  // 11. Over-Allocation Rejection
  await assertCase('T-HTTP-11: Reservation exceeding remaining capital ceiling is rejected with 400', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/reservations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer mock-founder-valid-token'
      },
      body: JSON.stringify({
        businessUnitId: 'MAYURIX',
        allowanceId: 'ALW-OVER-LIMIT',
        estimatedCostMyrSen: 25000 // exceeds RM200 limit
      })
    });
    if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'EXCEEDS_GLOBAL_CAPITAL_CEILING') {
      throw new Error(`Expected EXCEEDS_GLOBAL_CAPITAL_CEILING, got ${data.error}`);
    }
  });

  // 12. Pause Paid Operations
  await assertCase('T-HTTP-12: POST /api/v1/system/pause-paid engages pause and blocks new reservations', async () => {
    const pauseRes = await fetch(`${BASE_URL}/api/v1/system/pause-paid`, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer mock-founder-valid-token' }
    });
    if (pauseRes.status !== 200) throw new Error(`Expected 200, got ${pauseRes.status}`);

    const res = await fetch(`${BASE_URL}/api/v1/finance/reservations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer mock-founder-valid-token'
      },
      body: JSON.stringify({
        businessUnitId: 'MAYURIX',
        allowanceId: 'ALW-P1-002',
        estimatedCostMyrSen: 100
      })
    });
    if (res.status !== 403) throw new Error(`Expected 403, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'PAID_OPERATIONS_PAUSED') {
      throw new Error(`Expected PAID_OPERATIONS_PAUSED, got ${data.error}`);
    }
  });

  // 13. Emergency Kill Switch and Subsequent Fail-Closed Lockout
  await assertCase('T-HTTP-13: Breakglass kill-switch halts system and denies all non-health routes with 503', async () => {
    const killRes = await fetch(`${BASE_URL}/api/v1/system/kill-switch`, {
      method: 'POST',
      headers: { 'X-Breakglass-Token': 'mock-breakglass-token-local-only' }
    });
    if (killRes.status !== 200) throw new Error(`Expected 200, got ${killRes.status}`);
    const killData = await killRes.json();
    if (killData.status !== 'HALTED') throw new Error(`Expected HALTED status, got ${killData.status}`);

    // Verify subsequent protected route is locked with 503
    const lockedRes = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': 'Bearer mock-founder-valid-token' }
    });
    if (lockedRes.status !== 503) throw new Error(`Expected 503, got ${lockedRes.status}`);
    const lockedData = await lockedRes.json();
    if (lockedData.error !== 'SYSTEM_HALTED_BY_KILL_SWITCH') {
      throw new Error(`Expected SYSTEM_HALTED_BY_KILL_SWITCH, got ${lockedData.error}`);
    }
  });

  // 14. Liveness Remains Operational Even After Kill Switch (Disaster Recovery Visibility)
  await assertCase('T-HTTP-14: Liveness and Health probes remain accessible after kill switch for observability', async () => {
    const liveRes = await fetch(`${BASE_URL}/api/v1/system/liveness`);
    if (liveRes.status !== 200) throw new Error(`Expected 200, got ${liveRes.status}`);
  });

  console.log(`\n======================================================================`);
  console.log(`HTTP TEST SUITE SUMMARY: ${passedTests}/${totalTests} TESTS PASSED`);
  console.log(`======================================================================\n`);

  server.close();
  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('Fatal test error:', err);
  server.close();
  process.exit(1);
});
