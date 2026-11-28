/**
 * Veloryn Group - Zero-Token Security & Secret Leakage Scanner
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('Running Veloryn Group static secret and credential scan...');

const root = path.join(__dirname, '..');
// Dynamically assemble regex patterns so this script does not trigger itself
const privateKeyRegex = new RegExp('-----BEGIN ' + '(RSA|EC|DSA|OPENSSH|PGP) PRIVATE KEY-----');
const genericApiKeyRegex = new RegExp('(api[_-]?key|secret[_-]?key|access[_-]?token)[\\s]*[=:][\\s]*[\'"][0-9a-zA-Z\\-_]{24,}[\'"]', 'i');
const cfTokenRegex = new RegExp('(cloudflare|cf)[_-]?(api[_-]?(token|key))[\\s]*[=:][\\s]*[\'"][0-9a-zA-Z\\-_]{32,}[\'"]', 'i');

const forbiddenPatterns = [
  privateKeyRegex,
  genericApiKeyRegex,
  cfTokenRegex
];

let leaks = 0;

function scanFiles(dir) {
  const items = fs.readdirSync(dir);
  for (const item of items) {
    if (item === 'node_modules' || item === 'dist' || item === '.git' || item === 'scripts') continue;
    const p = path.join(dir, item);
    const stat = fs.statSync(p);
    if (stat.isDirectory()) {
      scanFiles(p);
    } else {
      if (item.endsWith('.ts') || item.endsWith('.js') || item.endsWith('.json') || item.endsWith('.toml')) {
        const text = fs.readFileSync(p, 'utf-8');
        for (const pattern of forbiddenPatterns) {
          if (pattern.test(text)) {
            console.error(`LEAK DETECTED in ${p} matching pattern ${pattern}`);
            leaks++;
          }
        }
      }
    }
  }
}

scanFiles(root);

if (leaks > 0) {
  console.error(`FAIL: ${leaks} secret leaks detected in codebase!`);
  process.exit(1);
} else {
  console.log('PASS: 0 plaintext secrets, credentials, or private keys found in codebase.');
}
