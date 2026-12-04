#!/usr/bin/env node
/**
 * Safe Self-Healing Broken-Locator Drill. Run: npm run drill   (or: npm run drill -- again)
 * Picks a passing ZincBank Playwright spec, snapshots EVERY assertion signature into
 * artifacts/heal-baseline.json, and swaps one real data-testid for a realistic stale name
 * (simulating a frontend UI refactor). `npm run heal:check` then proves the test-healer
 * repaired ONLY the locator and touched zero assertions.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { contractCatalog } from './lib/pipeline.mjs';
import { OUT_DIR, assertionMap, parseSpec, reportTests, specFiles } from './lib/specs.mjs';

const basePath = `${OUT_DIR}/heal-baseline.json`;
if (existsSync(basePath) && process.argv[2] !== 'again') {
  const b = JSON.parse(readFileSync(basePath, 'utf8'));
  const healed = existsSync(b.file) && !readFileSync(b.file, 'utf8').includes(b.to);
  console.log(`Drill already active (${b.at}): ${b.file} uses "${b.to}" instead of "${b.from}". Healed: ${healed ? 'yes' : 'not yet'}.`);
  console.log(healed ? 'Run again with: npm run drill -- again' : 'Next: run `npm run spec`, then failure-investigator, then test-healer, then `npm run heal:check`.');
  process.exit(0);
}

const passed = new Set(reportTests().filter((t) => t.status === 'passed').map((t) => t.title));
const files = specFiles('tests');

// Realistic stale ZincBank test IDs (none exist in .cydeo/contract.md).
const STALE_MAP = {
  'login-submit': 'login-signin-button',
  'login-email-input': 'login-email-field',
  'login-error': 'login-error-banner',
  'dashboard-total-deposit': 'dashboard-total-balance',
  'dashboard-quick-transfer': 'dashboard-transfer-btn',
  'transfer-submit': 'transfer-confirm-button',
  'transfer-amount': 'transfer-usd-input',
  'billpay-submit': 'billpay-send-button',
  'p2p-lookup': 'p2p-find-button',
  'nav-signout': 'header-logout-button',
};

const catalog = contractCatalog();
let pick = null;
for (const f of files) {
  const spec = parseSpec(f);
  if (!spec.tests.length) continue;
  if (passed.size && !spec.tests.some((t) => passed.has(t.title))) continue;
  const used = [...new Set(spec.testIds)];
  const from = used.find((id) => STALE_MAP[id]) ?? used[0];
  if (from) { pick = { file: f, from, to: STALE_MAP[from] ?? `${from}-legacy` }; break; }
}

if (!pick) {
  console.log('The drill needs at least one passing spec in tests/ (e.g. run `npm run spec -- login` first).');
  process.exit(1);
}
if (catalog.staticIds.has(pick.to)) {
  console.log(`Refusing: "${pick.to}" is a real test ID in .cydeo/contract.md.`);
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(basePath, JSON.stringify({ at: new Date().toISOString(), ...pick, tests: assertionMap(files) }, null, 2) + '\n');
const src = readFileSync(pick.file, 'utf8');
const quoted = new RegExp(`(getByTestId\\(\\s*)(['"\`])${pick.from.replace(/[-]/g, '\\-')}\\2`, 'g');
const next = src.replace(quoted, `$1$2${pick.to}$2`);
writeFileSync(pick.file, next);

console.log(`Drill planted: ${pick.file} now looks for "${pick.to}" instead of "${pick.from}" (${(src.match(quoted) ?? []).length} place(s)).`);
console.log(`Saved assertion baseline to ${basePath}.`);
console.log('\nNext: run `npm run spec` -> failure-investigator -> test-healer -> `npm run heal:check`.');
