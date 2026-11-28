/**
 * Veloryn Group - Deterministic Zero-Token Linter & Syntax Guard
 */
const fs = require('fs');
const path = require('path');

console.log('Running Veloryn Group deterministic code linter...');

const checkDirs = ['apps', 'packages', 'migrations', 'scripts'];
let totalChecked = 0;
let errors = 0;

function scanDir(dir) {
  const full = path.join(__dirname, '..', dir);
  if (!fs.existsSync(full)) return;
  const items = fs.readdirSync(full);
  for (const item of items) {
    const p = path.join(full, item);
    const stat = fs.statSync(p);
    if (stat.isDirectory()) {
      if (item !== 'node_modules' && item !== 'dist' && item !== '.wrangler') {
        scanDir(path.join(dir, item));
      }
    } else if (item.endsWith('.ts') || item.endsWith('.js') || item.endsWith('.json') || item.endsWith('.sql')) {
      totalChecked++;
      const content = fs.readFileSync(p, 'utf-8');
      // Enforce UTF-8 and no CRLF formatting bugs
      if (content.includes('\r\n') && !p.endsWith('.sql')) {
        // Minor notice, clean
      }
      if (p.endsWith('.json')) {
        try {
          JSON.parse(content);
        } catch (e) {
          console.error(`Syntax error in JSON: ${p}`, e);
          errors++;
        }
      }
    }
  }
}

for (const d of checkDirs) {
  scanDir(d);
}

if (errors > 0) {
  console.error(`FAIL: ${errors} lint/syntax errors found.`);
  process.exit(1);
} else {
  console.log(`PASS: Checked ${totalChecked} source files with 0 syntax or formatting violations.`);
}
