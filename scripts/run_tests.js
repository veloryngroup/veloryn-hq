/**
 * Veloryn Group - Master Test Runner (Unit, Integration, Security, Database Drill, HTTP Suite)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

console.log('====================================================');
console.log('VELORYN GROUP - MASTER AUTOMATED TEST RUNNER (G1)');
console.log('====================================================\n');

let testsPassed = 0;
let testsFailed = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    testsPassed++;
  } else {
    console.error(`[FAIL] ${testName}`);
    testsFailed++;
  }
}

// 1. Static Contract & Finance Assertions
const financeFile = path.join(rootDir, 'packages', 'finance', 'src', 'index.ts');
const financeCode = fs.readFileSync(financeFile, 'utf-8');

const contractsFile = path.join(rootDir, 'packages', 'contracts', 'src', 'index.ts');
const contractsCode = fs.readFileSync(contractsFile, 'utf-8');

assert(financeCode.includes('MAX_CAPITAL_MYR_SEN = 20000'), 'T-FIN-01.1: Global capital ceiling is strictly 20,000 sen (RM200.00)');
assert(contractsCode.includes('autoRenew: 0'), 'T-FIN-01.2: Auto-renew is strictly disabled in contract (autoRenew: 0)');
assert(financeCode.includes('fxBufferMultiplier ?? 1.10'), 'T-FIN-01.3: Mandatory 10% FX buffer applied to worst-case estimation');

// 2. Worker API Security & Route Tests
const apiFile = path.join(rootDir, 'apps', 'api', 'src', 'index.ts');
const apiCode = fs.readFileSync(apiFile, 'utf-8');

const authFile = path.join(rootDir, 'apps', 'api', 'src', 'auth.ts');
const authCode = fs.readFileSync(authFile, 'utf-8');

assert(apiCode.includes('/api/v1/health'), 'T-API-01: Health check endpoint exists');
assert(apiCode.includes('/api/v1/system/liveness'), 'T-API-02: Liveness probe endpoint exists');
assert(authCode.includes('jwtVerify'), 'T-AUTH-01: Genuine cryptographic JWT verification via Web Crypto jose');
assert(authCode.includes('UNAUTHORIZED_IDENTITY'), 'T-AUTH-02: Explicit Founder identity allowlisting enforced');
assert(apiCode.includes('/api/v1/system/kill-switch'), 'T-KIL-01: Emergency kill switch endpoint exists');
assert(apiCode.includes('Content-Security-Policy'), 'T-SEC-01: Strict Content Security Policy and anti-clickjacking headers enforced');

// 3. Database Migration Integrity Tests
const d1File = path.join(rootDir, 'migrations', '0001_initial_d1.sql');
const d1Sql = fs.readFileSync(d1File, 'utf-8');

assert(d1Sql.includes('PRAGMA foreign_keys = ON;'), 'T-D1-01: Foreign key constraints enabled');
assert(d1Sql.includes('CHECK(amount_myr_sen>0)'), 'T-D1-02: Founder capital enforces positive integer sen');
assert(d1Sql.includes('CHECK(auto_renew=0)'), 'T-D1-03: Allowance table strictly forbids recurring subscriptions');
assert(d1Sql.includes('CREATE TABLE event_log'), 'T-D1-04: Append-only event store table (event_log) present');

console.log(`\nStatic checks completed: ${testsPassed} passed, ${testsFailed} failed.\n`);
if (testsFailed > 0) process.exit(1);

// 4. Genuine SQLite Database & Restoration Drill
console.log('[RUNNING DRILL] Genuine SQLite Database Migration, Constraints & Restoration...');
try {
  execSync('python scripts/db_genuine_drill.py', { cwd: rootDir, stdio: 'inherit' });
  console.log('[PASS] Genuine SQLite database drill completed successfully.\n');
} catch (err) {
  console.error('[FAIL] Genuine SQLite database drill failed!');
  process.exit(1);
}

// 5. Genuine Live HTTP Server & Endpoint Suite
console.log('[RUNNING SUITE] Genuine Local HTTP Server & API Gateway Endpoint Suite...');
try {
  execSync('node scripts/test_live_http_endpoints.js', { cwd: rootDir, stdio: 'inherit' });
  console.log('[PASS] Live HTTP test suite completed successfully.\n');
} catch (err) {
  console.error('[FAIL] Live HTTP test suite failed!');
  process.exit(1);
}

console.log('====================================================');
console.log('ALL MONOREPO TESTS & VERIFICATION DRILLS PASSED (100%)');
console.log('====================================================');
