/**
 * Veloryn Group - Independent Uptime & Availability Monitor
 * Probes live Cloudflare Worker API, Pages Portal, and demonstrates failure/unavailable detection.
 * Zero external cost (RM0.00). Operates independently of internal Worker logic.
 */

const API_BASE = process.env.VELORYN_API_URL || 'https://veloryn-api.veloryn-hq.workers.dev';
const PORTAL_BASE = process.env.VELORYN_PORTAL_URL || 'https://veloryn-portal.pages.dev';

console.log('====================================================');
console.log('VELORYN GROUP - INDEPENDENT UPTIME & AVAILABILITY MONITOR');
console.log('====================================================\n');

async function probeEndpoint(name, url, expectedStatus, expectNetworkFailure = false) {
  const start = performance.now();
  try {
    const res = await fetch(url);
    const duration = (performance.now() - start).toFixed(1);
    const isExpected = res.status === expectedStatus;

    let preview = '';
    try {
      const json = await res.json();
      preview = JSON.stringify(json);
    } catch {
      preview = '(text/html payload)';
    }

    if (expectNetworkFailure) {
      console.error(`[FAIL] ${name} - Expected network failure/offline, but got HTTP ${res.status}`);
      return { ok: false, duration, status: res.status };
    }

    if (isExpected) {
      console.log(`[PASS] ${name}`);
      console.log(`       URL: ${url}`);
      console.log(`       Status: ${res.status} (Expected: ${expectedStatus}) | Latency: ${duration}ms`);
      console.log(`       Response: ${preview.substring(0, 120)}\n`);
      return { ok: true, duration, status: res.status };
    } else {
      console.error(`[FAIL] ${name}`);
      console.error(`       URL: ${url}`);
      console.error(`       Got HTTP ${res.status}, Expected: ${expectedStatus} | Latency: ${duration}ms\n`);
      return { ok: false, duration, status: res.status };
    }
  } catch (err) {
    const duration = (performance.now() - start).toFixed(1);
    if (expectNetworkFailure) {
      console.log(`[PASS] ${name}`);
      console.log(`       URL: ${url}`);
      console.log(`       Successfully detected unavailable endpoint / connection error: "${err.message}" (${duration}ms)\n`);
      return { ok: true, duration, expectedError: err.message };
    }
    console.error(`[FAIL] ${name} - Unexpected Network Error`);
    console.error(`       URL: ${url}`);
    console.error(`       Error: ${err.message} | Latency: ${duration}ms\n`);
    return { ok: false, duration, error: err.message };
  }
}

async function run() {
  console.log(`Target API Gateway: ${API_BASE}`);
  console.log(`Target Pages Portal: ${PORTAL_BASE}\n`);

  const results = [];

  // 1. Liveness Endpoint
  results.push(await probeEndpoint('Probe 1: API Gateway Liveness', `${API_BASE}/api/v1/system/liveness`, 200));

  // 2. Health Evaluator Endpoint
  results.push(await probeEndpoint('Probe 2: API Gateway Capability Health', `${API_BASE}/api/v1/health`, 200));

  // 3. Portal Web Shell
  results.push(await probeEndpoint('Probe 3: Pages Management Portal Shell', PORTAL_BASE, 200));

  // 4. Fail-Closed Authentication Barrier
  results.push(await probeEndpoint('Probe 4: Security Barrier Rejection (Unauthenticated API)', `${API_BASE}/api/v1/workforce/agents`, 401));

  // 5. Genuine Detection of Unavailable Endpoint (Negative Test / Defect Detection)
  console.log('--- Exercising Downtime & Unavailable Endpoint Detection ---');
  results.push(await probeEndpoint('Probe 5: Unavailable Endpoint Detection (Negative Assert)', 'https://unavailable-service-probe.veloryn.invalid/health', null, true));

  const allPassed = results.every(r => r.ok);

  console.log('====================================================');
  if (allPassed) {
    console.log('UPTIME MONITOR VERDICT: 100% OPERATIONAL (5/5 PROBES VERIFIED)');
    console.log('Independent uptime confirmed. Downtime detection asserted.');
    console.log('====================================================');
    process.exit(0);
  } else {
    console.error('UPTIME MONITOR VERDICT: SYSTEM DEGRADED OR MONITOR FAILED');
    console.error('====================================================');
    process.exit(1);
  }
}

run();
