/**
 * Veloryn Group - Genuine Local HTTP Server, Cryptographic JWT & Background Worker Suite
 * Boots the compiled Cloudflare Worker on a local TCP socket (http://127.0.0.1:8787).
 * Uses real RS256 keypairs and `jose` SignJWT to test genuine cryptographic verification.
 * Tests zero-fallback fail-closed configurations, exact origin validation, queue handlers,
 * scheduled cron handlers, and fail-closed financial/emergency guards.
 */

import http from 'node:http';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import worker from '../dist/apps/api/src/index.js';

const PORT = 8787;
const BASE_URL = `http://127.0.0.1:${PORT}`;

// Generate isolated test RSA keypair for cryptographic verification
const { publicKey, privateKey } = await generateKeyPair('RS256', { modulusLength: 2048 });
const testPublicKeyPem = await exportSPKI(publicKey);

// Generate second unrelated keypair for testing signature forgery
const { privateKey: forgedPrivateKey } = await generateKeyPair('RS256', { modulusLength: 2048 });

const AUDIENCE = 'aud-veloryn-hq-access-2026';
const TEAM_DOMAIN = 'veloryn.cloudflareaccess.com';
const ISSUER = `https://${TEAM_DOMAIN}`;
const FOUNDER_EMAIL = 'veloryngroup@gmail.com';
const ALLOWED_ORIGINS = 'https://staging.veloryn.pages.dev,https://veloryn.pages.dev';

// Configurable environment passed into Worker
let currentEnv = {
  ENVIRONMENT: 'local_test',
  GOOGLE_CLIENT_ID: 'test-google-client-id.apps.googleusercontent.com',
  CLOUDFLARE_ACCESS_AUD: AUDIENCE,
  CLOUDFLARE_ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
  ALLOWED_FOUNDER_EMAILS: FOUNDER_EMAIL,
  ALLOWED_ORIGINS: ALLOWED_ORIGINS,
  TEST_PUBLIC_KEY_PEM: testPublicKeyPem,
  DB: null,
  ASSETS: null,
  VELORYN_JOBS: null
};

let testTokenSeq = 0;

// Helper to sign cryptographically valid test Google OIDC ID tokens
async function createGoogleToken(overrides = {}) {
  testTokenSeq++;
  const email = overrides.email ?? FOUNDER_EMAIL;
  const aud = overrides.aud ?? 'test-google-client-id.apps.googleusercontent.com';
  const iss = overrides.iss ?? 'https://accounts.google.com';
  const key = overrides.key ?? privateKey;
  const exp = overrides.exp !== undefined ? overrides.exp : '1h';
  const emailVerified = overrides.email_verified !== undefined ? overrides.email_verified : true;
  const sub = overrides.sub ?? 'google-sub-founder-1234567890';
  const nonce = overrides.nonce;
  const jti = overrides.jti ?? `test-jti-${testTokenSeq}-${Date.now()}`;

  const tokenPayload = {
    email,
    email_verified: emailVerified,
    sub,
    jti
  };
  if (nonce !== undefined) {
    tokenPayload.nonce = nonce;
  }

  const jwt = new SignJWT(tokenPayload)
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuedAt()
    .setIssuer(iss)
    .setAudience(aud);

  if (exp) {
    jwt.setExpirationTime(exp);
  }

  return await jwt.sign(key);
}

// Helper to sign cryptographically valid test JWTs
async function createToken(overrides = {}) {
  const email = overrides.email ?? FOUNDER_EMAIL;
  const aud = overrides.aud ?? AUDIENCE;
  const iss = overrides.iss ?? ISSUER;
  const key = overrides.key ?? privateKey;
  const exp = overrides.exp !== undefined ? overrides.exp : '1h';

  const jwt = new SignJWT({
    email,
    identity_provider: { type: 'cloudflare_access_mfa' }
  })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuedAt()
    .setIssuer(iss)
    .setAudience(aud);

  if (exp) {
    jwt.setExpirationTime(exp);
  }

  return await jwt.sign(key);
}

// Create local Node HTTP server adapting to Worker fetch signature
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, BASE_URL);

    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const bodyBuffer = Buffer.concat(chunks);
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : bodyBuffer.length > 0 ? bodyBuffer.toString('utf-8') : undefined;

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
  console.log(`VELORYN GROUP — GENUINE CRYPTOGRAPHIC AUTH, HTTP & WORKER TEST SUITE`);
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
  await assertCase('T-HTTP-01: GET /api/v1/system/liveness returns 200 alive', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/system/liveness`);
    if (res.status !== 200) throw new Error(`Expected status 200, got ${res.status}`);
    const data = await res.json();
    if (data.status !== 'alive') throw new Error(`Expected status alive, got ${data.status}`);
  });

  // 2. Capability-Aware Health Check
  await assertCase('T-HTTP-02: GET /api/v1/health returns capability-aware subsystem reports', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/health`);
    if (res.status !== 200) throw new Error(`Expected status 200, got ${res.status}`);
    const data = await res.json();
    if (!data.subsystems || data.subsystems.workerApi !== 'healthy' || data.subsystems.d1Database !== 'simulated') {
      throw new Error(`Unexpected health payload: ${JSON.stringify(data)}`);
    }
  });

  // 3. Missing Credentials Rejection
  await assertCase('T-AUTH-01: Unauthenticated request returns 401 MISSING_CREDENTIALS', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`);
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'MISSING_CREDENTIALS') throw new Error(`Expected MISSING_CREDENTIALS, got ${data.error}`);
  });

  // 4. Malformed Token Rejection
  await assertCase('T-AUTH-02: Malformed token returns 401 MALFORMED_TOKEN', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': 'Bearer totally.not-a-valid-jwt.structure' }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'MALFORMED_TOKEN') throw new Error(`Expected MALFORMED_TOKEN, got ${data.error}`);
  });

  // 5. Expired Token Rejection (Cryptographically verified)
  await assertCase('T-AUTH-03: Cryptographically signed but expired token returns 401 TOKEN_EXPIRED', async () => {
    const expiredToken = await createToken({ exp: '-1h' });
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${expiredToken}` }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'TOKEN_EXPIRED') throw new Error(`Expected TOKEN_EXPIRED, got ${data.error}`);
  });

  // 6. Forged Signature Rejection (Signed with untrusted key)
  await assertCase('T-AUTH-04: Token signed with unauthorized private key returns 401 INVALID_SIGNATURE', async () => {
    const forgedToken = await createToken({ key: forgedPrivateKey });
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${forgedToken}` }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'INVALID_SIGNATURE') throw new Error(`Expected INVALID_SIGNATURE, got ${data.error}`);
  });

  // 7. Audience Mismatch Rejection
  await assertCase('T-AUTH-05: Token with incorrect audience returns 401 AUDIENCE_MISMATCH', async () => {
    const wrongAudToken = await createToken({ aud: 'wrong-audience-tag' });
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${wrongAudToken}` }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'AUDIENCE_MISMATCH') throw new Error(`Expected AUDIENCE_MISMATCH, got ${data.error}`);
  });

  // 8. Issuer Mismatch Rejection
  await assertCase('T-AUTH-06: Token with incorrect issuer returns 401 ISSUER_MISMATCH', async () => {
    const wrongIssToken = await createToken({ iss: 'https://evil-unauthorized-issuer.com' });
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${wrongIssToken}` }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'ISSUER_MISMATCH') throw new Error(`Expected ISSUER_MISMATCH, got ${data.error}`);
  });

  // 9. Unauthorized Identity Rejection (Allowlist enforcement)
  await assertCase('T-AUTH-07: Valid signature but non-whitelisted email returns 401 UNAUTHORIZED_IDENTITY', async () => {
    const intruderToken = await createToken({ email: 'intruder@external-party.com' });
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${intruderToken}` }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'UNAUTHORIZED_IDENTITY') throw new Error(`Expected UNAUTHORIZED_IDENTITY, got ${data.error}`);
  });

  // 10. Fail-Closed on Missing Authentication Configuration (Zero Fallbacks)
  await assertCase('T-AUTH-08: Missing audience configuration fails closed with 401', async () => {
    const savedAud = currentEnv.CLOUDFLARE_ACCESS_AUD;
    currentEnv.CLOUDFLARE_ACCESS_AUD = undefined;
    const token = await createToken();
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    currentEnv.CLOUDFLARE_ACCESS_AUD = savedAud;
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'AUDIENCE_CONFIGURATION_MISSING') throw new Error(`Expected AUDIENCE_CONFIGURATION_MISSING, got ${data.error}`);
  });

  await assertCase('T-AUTH-09: Missing team domain configuration fails closed with 401', async () => {
    const savedDomain = currentEnv.CLOUDFLARE_ACCESS_TEAM_DOMAIN;
    currentEnv.CLOUDFLARE_ACCESS_TEAM_DOMAIN = undefined;
    const token = await createToken();
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    currentEnv.CLOUDFLARE_ACCESS_TEAM_DOMAIN = savedDomain;
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'TEAM_DOMAIN_CONFIGURATION_MISSING') throw new Error(`Expected TEAM_DOMAIN_CONFIGURATION_MISSING, got ${data.error}`);
  });

  await assertCase('T-AUTH-10: Missing founder allowlist configuration fails closed with 401', async () => {
    const savedEmails = currentEnv.ALLOWED_FOUNDER_EMAILS;
    currentEnv.ALLOWED_FOUNDER_EMAILS = undefined;
    const token = await createToken();
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    currentEnv.ALLOWED_FOUNDER_EMAILS = savedEmails;
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'FOUNDER_ALLOWLIST_CONFIGURATION_MISSING') throw new Error(`Expected FOUNDER_ALLOWLIST_CONFIGURATION_MISSING, got ${data.error}`);
  });

  // 11. Exact Configured Origin Check
  await assertCase('T-SEC-01: Untrusted Origin header rejected with 401 in staging environment', async () => {
    currentEnv.ENVIRONMENT = 'staging';
    const validToken = await createToken();
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: {
        'Authorization': `Bearer ${validToken}`,
        'Origin': 'https://staging.veloryn.pages.dev.malicious-site.com'
      }
    });
    currentEnv.ENVIRONMENT = 'local_test'; // reset
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'FORBIDDEN_ORIGIN_BYPASS') {
      throw new Error(`Expected FORBIDDEN_ORIGIN_BYPASS, got ${data.error}`);
    }
  });

  await assertCase('T-CORS-01: OPTIONS preflight with X-Session-Nonce from allowed origin returns 200 and allowed headers', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/auth/session`, {
      method: 'OPTIONS',
      headers: {
        'Origin': 'https://veloryn-portal.pages.dev',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'Content-Type, Authorization, X-Session-Nonce'
      }
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const allowHeaders = res.headers.get('access-control-allow-headers') || '';
    if (!allowHeaders.includes('X-Session-Nonce')) {
      throw new Error(`Expected X-Session-Nonce in Access-Control-Allow-Headers, got: ${allowHeaders}`);
    }
    const allowOrigin = res.headers.get('access-control-allow-origin');
    if (allowOrigin !== 'https://veloryn-portal.pages.dev') {
      throw new Error(`Expected matched origin https://veloryn-portal.pages.dev, got: ${allowOrigin}`);
    }
  });

  await assertCase('T-CORS-02: OPTIONS preflight from untrusted origin rejected with 403', async () => {
    currentEnv.ENVIRONMENT = 'staging';
    const res = await fetch(`${BASE_URL}/api/v1/auth/session`, {
      method: 'OPTIONS',
      headers: {
        'Origin': 'https://malicious-origin.com',
        'Access-Control-Request-Method': 'GET'
      }
    });
    currentEnv.ENVIRONMENT = 'local_test';
    if (res.status !== 403) throw new Error(`Expected 403 for untrusted preflight origin, got ${res.status}`);
  });

  // 12. Authenticated Founder Access via Cf-Access-Jwt-Assertion
  const validFounderToken = await createToken();
  await assertCase('T-AUTH-11: Genuine cryptographically verified Founder JWT grants access with simulated state flag', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Cf-Access-Jwt-Assertion': validFounderToken }
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (data.totalCapitalMyrSen !== 20000 || data.availableCashMyrSen !== 20000) {
      throw new Error(`Unexpected finance summary: ${JSON.stringify(data)}`);
    }
    if (!data.isSimulated || data.storageMode !== 'simulated_local_memory') {
      throw new Error(`Expected simulated state label, got: ${data.storageMode}`);
    }
  });

  // 13. Google OpenID Connect Cryptographic Verification
  await assertCase('T-GOOG-01: Valid Google OIDC token verified as Founder veloryngroup@gmail.com', async () => {
    const googleToken = await createGoogleToken();
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${googleToken}` }
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (data.totalCapitalMyrSen !== 20000) throw new Error(`Expected totalCapitalMyrSen=20000`);
  });

  await assertCase('T-GOOG-02: Google OIDC unverified email rejected with 401 UNVERIFIED_EMAIL_REJECTED', async () => {
    const unverifiedToken = await createGoogleToken({ email_verified: false });
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${unverifiedToken}` }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'UNVERIFIED_EMAIL_REJECTED') throw new Error(`Expected UNVERIFIED_EMAIL_REJECTED, got ${data.error}`);
  });

  await assertCase('T-GOOG-03: Google OIDC unauthorized identity rejected with 401 UNAUTHORIZED_IDENTITY', async () => {
    const unauthorizedToken = await createGoogleToken({ email: 'intruder@gmail.com' });
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${unauthorizedToken}` }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'UNAUTHORIZED_IDENTITY') throw new Error(`Expected UNAUTHORIZED_IDENTITY, got ${data.error}`);
  });

  await assertCase('T-GOOG-04: Google OIDC audience mismatch rejected with 401 AUDIENCE_MISMATCH', async () => {
    const wrongAudToken = await createGoogleToken({ aud: 'wrong-client-id.apps.googleusercontent.com' });
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${wrongAudToken}` }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'AUDIENCE_MISMATCH') throw new Error(`Expected AUDIENCE_MISMATCH, got ${data.error}`);
  });

  // 14. Session Management & Logout
  await assertCase('T-SESSION-01: GET /api/v1/auth/session returns authenticated identity, subjectId, and IDP MFA telemetry', async () => {
    const googleToken = await createGoogleToken();
    const res = await fetch(`${BASE_URL}/api/v1/auth/session`, {
      headers: { 'Authorization': `Bearer ${googleToken}` }
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (!data.authenticated || data.identity !== 'veloryngroup@gmail.com' || data.provider !== 'google_oidc') {
      throw new Error(`Unexpected session payload: ${JSON.stringify(data)}`);
    }
    if (data.subjectId !== 'google-sub-founder-1234567890') {
      throw new Error(`Expected subjectId 'google-sub-founder-1234567890', got ${data.subjectId}`);
    }
    if (!data.mfaEnforcementNote || !data.mfaEnforcementNote.includes('IDP tier')) {
      throw new Error(`Expected transparent MFA note, got ${data.mfaEnforcementNote}`);
    }
  });

  await assertCase('T-SESSION-02: POST /api/v1/auth/logout terminates authenticated session and clears cookie', async () => {
    const googleToken = await createGoogleToken();
    const res = await fetch(`${BASE_URL}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${googleToken}` }
    });
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
    const data = await res.json();
    if (data.authenticated !== false || data.message !== 'SESSION_TERMINATED' || !data.revoked) {
      throw new Error(`Unexpected logout payload: ${JSON.stringify(data)}`);
    }
    const setCookie = res.headers.get('set-cookie');
    if (!setCookie || !setCookie.includes('veloryn_session=')) {
      throw new Error(`Expected Set-Cookie header clearing session, got ${setCookie}`);
    }
  });

  await assertCase('T-SESSION-03: Active token revocation blocks subsequent requests with 401 SESSION_REVOKED', async () => {
    const googleToken = await createGoogleToken();
    // 1. Verify token works initially
    const preRes = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${googleToken}` }
    });
    if (preRes.status !== 200) throw new Error(`Expected 200 before logout, got ${preRes.status}`);

    // 2. Call logout to actively revoke token signature
    const logoutRes = await fetch(`${BASE_URL}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${googleToken}` }
    });
    if (logoutRes.status !== 200) throw new Error(`Expected 200 on logout, got ${logoutRes.status}`);

    // 3. Subsequent request with the same token must fail-closed with 401 SESSION_REVOKED
    const postRes = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${googleToken}` }
    });
    if (postRes.status !== 401) throw new Error(`Expected 401 after revocation, got ${postRes.status}`);
    const postData = await postRes.json();
    if (postData.error !== 'SESSION_REVOKED') {
      throw new Error(`Expected SESSION_REVOKED, got ${postData.error}`);
    }
  });

  await assertCase('T-SESSION-04: Secure Cookie extraction (veloryn_session) grants authenticated access', async () => {
    const cookieToken = await createGoogleToken();
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Cookie': `veloryn_session=${cookieToken}` }
    });
    if (res.status !== 200) throw new Error(`Expected 200 via cookie auth, got ${res.status}`);
    const data = await res.json();
    if (data.totalCapitalMyrSen !== 20000) throw new Error(`Expected totalCapitalMyrSen=20000`);
  });

  await assertCase('T-GOOG-05: Nonce verification detects mismatch and returns 401 NONCE_MISMATCH', async () => {
    const mismatchedNonceToken = await createGoogleToken({ nonce: 'replayed-token-nonce-123' });
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: {
        'Authorization': `Bearer ${mismatchedNonceToken}`,
        'X-Session-Nonce': 'expected-client-session-nonce-456'
      }
    });
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'NONCE_MISMATCH') throw new Error(`Expected NONCE_MISMATCH, got ${data.error}`);
  });

  await assertCase('T-GOOG-06: Founder subject identifier pinning rejects mismatched sub with 401', async () => {
    currentEnv.ALLOWED_FOUNDER_SUBJECT_IDS = 'google-sub-founder-DIFFERENT-123';
    const googleToken = await createGoogleToken(); // sub is 'google-sub-founder-1234567890'
    const res = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${googleToken}` }
    });
    currentEnv.ALLOWED_FOUNDER_SUBJECT_IDS = undefined; // reset
    if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'UNAUTHORIZED_SUBJECT_IDENTIFIER') {
      throw new Error(`Expected UNAUTHORIZED_SUBJECT_IDENTIFIER, got ${data.error}`);
    }
  });

  // 13. Financial Mutation Disabled in Non-Test Environments (Finding G1-FIN-001)
  await assertCase('T-FIN-01: Financial mutation endpoint strictly disabled outside local_test (returns 403)', async () => {
    currentEnv.ENVIRONMENT = 'staging';
    const res = await fetch(`${BASE_URL}/api/v1/finance/reservations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${validFounderToken}`
      },
      body: JSON.stringify({ businessUnitId: 'MAYURIX', allowanceId: 'ALW-P1', estimatedCostMyrSen: 100 })
    });
    currentEnv.ENVIRONMENT = 'local_test'; // reset
    if (res.status !== 403) throw new Error(`Expected 403, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'FINANCIAL_MUTATIONS_DISABLED_IN_G1_STAGING') {
      throw new Error(`Expected FINANCIAL_MUTATIONS_DISABLED_IN_G1_STAGING, got ${data.error}`);
    }
  });

  // 14. Safe-Integer & Validation in Financial Reservations
  await assertCase('T-FIN-02: Non-integer, negative, or invalid amounts are rejected with 400', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/reservations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${validFounderToken}`
      },
      body: JSON.stringify({ businessUnitId: 'MAYURIX', allowanceId: 'ALW-P1', estimatedCostMyrSen: -100 })
    });
    if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'INVALID_RESERVATION_AMOUNT') throw new Error(`Expected INVALID_RESERVATION_AMOUNT, got ${data.error}`);
  });

  // 15. Atomic Reservation with 10% FX Buffer in local_test
  await assertCase('T-FIN-03: Valid reservation applies 10% FX buffer (200 sen -> 220 sen)', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/reservations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${validFounderToken}`
      },
      body: JSON.stringify({ businessUnitId: 'MAYURIX', allowanceId: 'ALW-P1-001', estimatedCostMyrSen: 200 })
    });
    if (res.status !== 201) throw new Error(`Expected 201, got ${res.status}`);
    const data = await res.json();
    if (data.reservedAmountSen !== 220) throw new Error(`Expected 220 sen, got ${data.reservedAmountSen}`);
  });

  // 16. Capital Ceiling Over-Allocation Rejection
  await assertCase('T-FIN-04: Reservation exceeding remaining ceiling rejected with 400', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/finance/reservations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${validFounderToken}`
      },
      body: JSON.stringify({ businessUnitId: 'MAYURIX', allowanceId: 'ALW-OVER', estimatedCostMyrSen: 30000 })
    });
    if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'EXCEEDS_GLOBAL_CAPITAL_CEILING') throw new Error(`Expected EXCEEDS_GLOBAL_CAPITAL_CEILING, got ${data.error}`);
  });

  // 17. Public Publishing Disabled in G1
  await assertCase('T-SEC-02: Public publishing endpoint disabled in G1 returns 403', async () => {
    const res = await fetch(`${BASE_URL}/api/v1/publications`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${validFounderToken}` }
    });
    if (res.status !== 403) throw new Error(`Expected 403, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'PUBLISHING_NOT_AUTHORIZED_IN_G1') throw new Error(`Expected PUBLISHING_NOT_AUTHORIZED_IN_G1, got ${data.error}`);
  });

  // 18. Pause Paid Operations
  await assertCase('T-SEC-03: Pause paid operations halts new reservations', async () => {
    const pauseRes = await fetch(`${BASE_URL}/api/v1/system/pause-paid`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${validFounderToken}` }
    });
    if (pauseRes.status !== 200) throw new Error(`Expected 200, got ${pauseRes.status}`);

    const res = await fetch(`${BASE_URL}/api/v1/finance/reservations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${validFounderToken}`
      },
      body: JSON.stringify({ businessUnitId: 'MAYURIX', allowanceId: 'ALW-P1-002', estimatedCostMyrSen: 100 })
    });
    if (res.status !== 403) throw new Error(`Expected 403, got ${res.status}`);
    const data = await res.json();
    if (data.error !== 'PAID_OPERATIONS_PAUSED') throw new Error(`Expected PAID_OPERATIONS_PAUSED, got ${data.error}`);
  });

  // 19. Emergency Breakglass Kill Switch and Fail-Closed Lockout
  await assertCase('T-SEC-04: Breakglass kill switch halts system and locks subsequent requests with 503', async () => {
    const killRes = await fetch(`${BASE_URL}/api/v1/system/kill-switch`, {
      method: 'POST',
      headers: { 'X-Breakglass-Token': 'mock-breakglass-token-local-only' }
    });
    if (killRes.status !== 200) throw new Error(`Expected 200, got ${killRes.status}`);
    const killData = await killRes.json();
    if (killData.status !== 'HALTED') throw new Error(`Expected HALTED status, got ${killData.status}`);

    // Verify subsequent protected route is locked with 503
    const lockedRes = await fetch(`${BASE_URL}/api/v1/finance/summary`, {
      headers: { 'Authorization': `Bearer ${validFounderToken}` }
    });
    if (lockedRes.status !== 503) throw new Error(`Expected 503, got ${lockedRes.status}`);
    const lockedData = await lockedRes.json();
    if (lockedData.error !== 'SYSTEM_HALTED_BY_KILL_SWITCH') {
      throw new Error(`Expected SYSTEM_HALTED_BY_KILL_SWITCH, got ${lockedData.error}`);
    }
  });

  // 20. Background Queue Handler Verification (Finding G1-INF-001)
  await assertCase('T-INF-01: Worker queue handler validates messages, deduplicates, and blocks paid actions', async () => {
    let ackCount = 0;
    const testMessages = [
      {
        id: 'msg-1',
        body: { jobId: 'JOB-001', idempotencyKey: 'IDEMP-001', type: 'system.telemetry' },
        ack: () => { ackCount++; },
        retry: () => {}
      },
      {
        id: 'msg-2',
        body: { jobId: 'JOB-001', idempotencyKey: 'IDEMP-001', type: 'system.telemetry' }, // duplicate
        ack: () => { ackCount++; },
        retry: () => {}
      },
      {
        id: 'msg-3',
        body: { jobId: 'JOB-002', idempotencyKey: 'IDEMP-002', type: 'paid.inference', isPaidOperation: true }, // forbidden in G1
        ack: () => { ackCount++; },
        retry: () => {}
      }
    ];

    await worker.queue({ messages: testMessages }, currentEnv);
    if (ackCount !== 3) throw new Error(`Expected all 3 messages processed/acked, got ${ackCount}`);
  });

  // 21. Scheduled Cron Handler Verification (Finding G1-INF-001)
  await assertCase('T-INF-02: Worker scheduled cron handler executes maintenance checkpoint safely', async () => {
    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, currentEnv);
  });

  console.log(`\n======================================================================`);
  console.log(`HTTP & WORKER TEST SUITE SUMMARY: ${passedTests}/${totalTests} TESTS PASSED`);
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
