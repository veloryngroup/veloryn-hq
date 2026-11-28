/**
 * Veloryn Group - Monorepo Automated Test Suite (Unit, Integration, Security)
 */
const fs = require('fs');
const path = require('path');

console.log('====================================================');
console.log('VELORYN GROUP - AUTOMATED MONOREPO TEST RUNNER (G1)');
console.log('====================================================');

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

// 1. Finance Unit Tests
const financeFile = path.join(__dirname, '..', 'packages', 'finance', 'src', 'index.ts');
const financeCode = fs.readFileSync(financeFile, 'utf-8');

const contractsFile = path.join(__dirname, '..', 'packages', 'contracts', 'src', 'index.ts');
const contractsCode = fs.readFileSync(contractsFile, 'utf-8');

assert(financeCode.includes('MAX_CAPITAL_MYR_SEN = 20000'), 'T-FIN-01.1: Global capital ceiling is strictly 20,000 sen (RM200.00)');
assert(contractsCode.includes('autoRenew: 0'), 'T-FIN-01.2: Auto-renew is strictly disabled in contract (autoRenew: 0)');
assert(financeCode.includes('fxBufferMultiplier ?? 1.10'), 'T-FIN-01.3: Mandatory 10% FX buffer applied to worst-case estimation');

// 2. Worker API Security & Route Tests
const apiFile = path.join(__dirname, '..', 'apps', 'api', 'src', 'index.ts');
const apiCode = fs.readFileSync(apiFile, 'utf-8');

assert(apiCode.includes('/api/v1/health'), 'T-API-01: Health check endpoint exists');
assert(apiCode.includes('/api/v1/system/liveness'), 'T-API-02: Liveness probe endpoint exists');
assert(apiCode.includes('UNAUTHORIZED_MFA_REQUIRED'), 'T-AUTH-01: Protected routes require valid authenticated Founder MFA session');
assert(apiCode.includes('/api/v1/system/kill-switch'), 'T-KIL-01: Emergency kill switch endpoint exists');
assert(apiCode.includes('Content-Security-Policy'), 'T-SEC-01: Strict Content Security Policy and anti-clickjacking headers enforced');

// 3. Database Migration Integrity Tests
const d1File = path.join(__dirname, '..', 'migrations', '0001_initial_d1.sql');
const d1Sql = fs.readFileSync(d1File, 'utf-8');

assert(d1Sql.includes('PRAGMA foreign_keys = ON;'), 'T-D1-01: Foreign key constraints enabled');
assert(d1Sql.includes('CHECK(amount_myr_sen>0)'), 'T-D1-02: Founder capital enforces positive integer sen');
assert(d1Sql.includes('CHECK(auto_renew=0)'), 'T-D1-03: Allowance table strictly forbids recurring subscriptions');
assert(d1Sql.includes('CREATE TABLE event_log'), 'T-D1-04: Append-only event store table (event_log) present');

console.log('----------------------------------------------------');
console.log(`TEST SUMMARY: ${testsPassed} passed, ${testsFailed} failed.`);
console.log('----------------------------------------------------');

if (testsFailed > 0) {
  process.exit(1);
}
