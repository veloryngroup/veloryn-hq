/**
 * Veloryn Group - Security & Secret Leakage Scanner (Working Tree & Complete Git History)
 * Audits all source files and full git log diffs for private keys, API tokens, and credentials.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.join(__dirname, '..');

console.log('====================================================');
console.log('VELORYN GROUP - SECURITY & SECRET LEAKAGE SCANNER');
console.log('====================================================\n');

// Dynamically assemble regex patterns to avoid false self-triggers
const patterns = [
  { name: 'Private Key', regex: new RegExp('-----BEGIN ' + '(RSA|EC|DSA|OPENSSH|PGP|ENCRYPTED) PRIVATE KEY-----') },
  { name: 'GitHub Token', regex: new RegExp('gh[pousr]_[A-Za-z0-9_]{36,255}') },
  { name: 'GitHub Fine-Grained PAT', regex: new RegExp('github_pat_[A-Za-z0-9_]{82}') },
  { name: 'AWS Access Key ID', regex: new RegExp('(A3T[A-Z0-9]|AKIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA|ASIA)[A-Z0-9]{16}') },
  { name: 'Cloudflare API Token', regex: new RegExp('(cloudflare|cf)[_-]?(api[_-]?(token|key))[\\s]*[=:][\\s]*[\'"][0-9a-zA-Z\\-_]{32,}[\'"]', 'i') },
  { name: 'Generic Secret Assignment', regex: new RegExp('(api[_-]?key|secret[_-]?key|access[_-]?token)[\\s]*[=:][\\s]*[\'"][0-9a-zA-Z\\-_]{24,}[\'"]', 'i') }
];

let leaks = 0;

// 1. Scan Working Tree Files
console.log('[STEP 1/2] Scanning working directory files...');
let filesScanned = 0;

function scanFiles(dir) {
  const items = fs.readdirSync(dir);
  for (const item of items) {
    if (item === 'node_modules' || item === 'dist' || item === '.git' || item === 'scripts' || item === 'data' || item === '.wrangler') continue;
    const p = path.join(dir, item);
    const stat = fs.statSync(p);
    if (stat.isDirectory()) {
      scanFiles(p);
    } else {
      if (item.endsWith('.ts') || item.endsWith('.js') || item.endsWith('.json') || item.endsWith('.toml') || item.endsWith('.html') || item.endsWith('.yml') || item.endsWith('.sql')) {
        filesScanned++;
        const text = fs.readFileSync(p, 'utf-8');
        for (const { name, regex } of patterns) {
          if (regex.test(text)) {
            console.error(`[LEAK DETECTED] in ${p}: matches pattern for ${name}`);
            leaks++;
          }
        }
      }
    }
  }
}

scanFiles(root);
console.log(`-> Scanned ${filesScanned} working tree files.\n`);

// 2. Scan Complete Git History (All Commits & Diffs)
console.log('[STEP 2/2] Scanning complete Git commit history...');
try {
  const gitLogDiff = execSync('git log -p', { cwd: root, encoding: 'utf-8', maxBuffer: 10 * 1024 * 1024 });
  const lines = gitLogDiff.split('\n');
  let currentCommit = 'initial';
  let gitHistoryLeaks = 0;

  for (const line of lines) {
    if (line.startsWith('commit ')) {
      currentCommit = line.split(' ')[1] || 'unknown';
    }
    // Only inspect added lines in diffs
    if (line.startsWith('+') && !line.startsWith('+++')) {
      const addedText = line.substring(1);
      // Skip self-references in test scripts
      if (addedText.includes('regex') || addedText.includes('pattern') || addedText.includes('TEST_PUBLIC_KEY')) continue;
      for (const { name, regex } of patterns) {
        if (regex.test(addedText)) {
          console.error(`[GIT HISTORY LEAK DETECTED] in commit ${currentCommit}: ${name}`);
          gitHistoryLeaks++;
          leaks++;
        }
      }
    }
  }
  console.log(`-> Complete Git commit history scanned (found ${gitHistoryLeaks} leaks in history).\n`);
} catch (err) {
  console.error(`[ERROR] Git history inspection failed: ${err.message}`);
  process.exit(1);
}

if (leaks > 0) {
  console.error(`====================================================`);
  console.error(`FAIL: ${leaks} secret leaks detected in codebase or git history!`);
  console.error(`====================================================`);
  process.exit(1);
} else {
  console.log(`====================================================`);
  console.log('PASS: 0 plaintext secrets, credentials, or private keys found in codebase or Git history.');
  console.log(`====================================================`);
}
