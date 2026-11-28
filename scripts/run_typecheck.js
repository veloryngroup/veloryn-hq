/**
 * Veloryn Group - TypeScript Interface & Compiler Typecheck Guard
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

console.log('Running TypeScript compiler and contract typecheck validation...');

// 1. Contract Structure Check
const contractsPath = path.join(rootDir, 'packages', 'contracts', 'src', 'index.ts');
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

if (missing > 0) {
  console.error(`FAIL: Missing ${missing} contract definitions`);
  process.exit(1);
}
console.log(`[PASS] All ${expectedTypes.length} canonical contract definitions verified.`);

// 2. Real TypeScript Compiler Execution
try {
  execSync('node ./node_modules/typescript/bin/tsc --project tsconfig.json', {
    cwd: rootDir,
    stdio: 'inherit'
  });
  console.log('[PASS] Full monorepo TypeScript compiler check passed (0 errors).');
} catch (err) {
  console.error('FAIL: TypeScript compilation errors found!');
  process.exit(1);
}
