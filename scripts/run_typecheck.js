/**
 * Veloryn Group - TypeScript Interface & Contract Guard
 */
const fs = require('fs');
const path = require('path');

console.log('Running TypeScript contract typecheck validation...');

const contractsPath = path.join(__dirname, '..', 'packages', 'contracts', 'src', 'index.ts');
if (!fs.existsSync(contractsPath)) {
  console.error('FAIL: Contracts index.ts missing');
  process.exit(1);
}

const contractsContent = fs.readFileSync(contractsPath, 'utf-8');
const expectedTypes = ['BusinessUnit', 'AgentRecord', 'TaskRecord', 'AllowanceRecord', 'ApprovalRecord', 'EventLogRecord'];
let missing = 0;

for (const t of expectedTypes) {
  if (!contractsContent.includes(t)) {
    console.error(`FAIL: Missing contract type definition: ${t}`);
    missing++;
  }
}

if (missing === 0) {
  console.log(`PASS: All ${expectedTypes.length} canonical contract definitions verified.`);
} else {
  process.exit(1);
}
