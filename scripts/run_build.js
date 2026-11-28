/**
 * Veloryn Group - Automated Monorepo Build Pipeline (Backend & Frontend)
 */
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

console.log('====================================================');
console.log('VELORYN GROUP - PRODUCTION BUILD PIPELINE');
console.log('====================================================\n');

try {
  // 1. Build TypeScript Libraries and Worker API
  console.log('[STEP 1/2] Compiling TypeScript backend and shared packages...');
  execSync('node ./node_modules/typescript/bin/tsc -p tsconfig.build.json', {
    cwd: rootDir,
    stdio: 'inherit'
  });
  console.log('-> Backend TypeScript compilation successful (dist/).\n');

  // 2. Build Frontend 2D Portal with Vite
  console.log('[STEP 2/2] Bundling frontend portal with Vite...');
  execSync('node ./node_modules/vite/bin/vite.js build apps/portal/src --outDir ../../../dist/portal --emptyOutDir', {
    cwd: rootDir,
    stdio: 'inherit'
  });
  console.log('-> Frontend production bundle generated (dist/portal/).\n');

  console.log('====================================================');
  console.log('BUILD COMPLETE: ALL ARTIFACTS GENERATED SUCCESSFULLY');
  console.log('====================================================');
} catch (err) {
  console.error('FAIL: Build process encountered an error:', err);
  process.exit(1);
}
