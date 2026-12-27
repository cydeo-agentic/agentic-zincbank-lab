#!/usr/bin/env node
/**
 * Deterministic Tier 1 Checkpoint Checker (`TIER1` — unlocks Badge 1 & `tier-2-harness`).
 * Usage: npm run check:tier1 [-- --no-sync]
 *
 * Verifies all Tier 1 readiness proofs (Node 24+, .env gitignore safety, doctor PASS,
 * lint + typecheck clean, smoke spec AST hygiene, transactions CSV integrity, and live test:smoke),
 * writes local receipts (`artifacts/check-lab/TIER1.json`, `TIER1.best.json`, `TIER1.receipt.json`),
 * and performs non-blocking Hive sync when `~/.cydeo/config.json` holds a `cydeo_` token.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { withBrowsersPath } from './lib/env.mjs';
import { contractCatalog, isContractId } from './lib/pipeline.mjs';
import { buildLabReceipt, syncReceiptToHive, writeLocalReceipts } from './lib/receipt.mjs';
import { parseSpec, unsafeReasons } from './lib/specs.mjs';

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

export async function runTier1Check({ noSync = false } = {}) {
  const results = [];
  const evidencePaths = [];
  const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

  // 1. Node.js 24+ and core dependencies
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  check('Node.js 24+ runtime', nodeMajor >= 24, `v${process.versions.node}`);
  check(
    'Playwright, ESLint, and TypeScript installed',
    existsSync('node_modules/@playwright/test') && existsSync('node_modules/eslint') && existsSync('node_modules/typescript'),
  );

  // 2. Secret vault safety (.gitignore ignores .env, and .env is not tracked by Git)
  const gitignore = read('.gitignore');
  const envTracked = spawnSync('git', ['ls-files', '--error-unmatch', '.env'], { encoding: 'utf8' }).status === 0;
  check('.env is protected in .gitignore and untracked by Git', /^\.env\s*$/m.test(gitignore) && !envTracked);
  evidencePaths.push('.gitignore');

  // 3. Doctor readiness receipt
  const docRaw = read('artifacts/doctor.json');
  let doc;
  try { doc = docRaw ? JSON.parse(docRaw) : null; } catch { doc = null; }
  check('artifacts/doctor.json exists with verdict PASS', doc?.verdict === 'PASS', doc ? `${doc.verdict} (${doc.fails} fail, ${doc.warns} warn)` : 'run: npm run doctor');
  if (docRaw) evidencePaths.push('artifacts/doctor.json');

  // 4. Ground truth files & deterministic transactions CSV (61 lines = 1 header + 60 rows)
  check('PRD.md and .cydeo/contract.md present', existsSync('PRD.md') && existsSync('.cydeo/contract.md'));
  const csv = read('labs/data/zincbank-transactions.csv');
  const csvLines = csv ? csv.trimEnd().split('\n').length : 0;
  check('labs/data/zincbank-transactions.csv intact (61 lines / 60 rows)', csvLines === 61, `${csvLines} lines`);
  evidencePaths.push('PRD.md', '.cydeo/contract.md', 'labs/data/zincbank-transactions.csv');

  // 5. Smoke spec AST hygiene (safe imports, zero waits/hiders, contract testIds)
  const smokeFile = 'tests/smoke/smoke.spec.ts';
  if (existsSync(smokeFile)) {
    const parsed = parseSpec(smokeFile);
    const catalog = contractCatalog();
    const badIds = parsed.testIds.filter((id) => !isContractId(id, catalog));
    const unsafe = unsafeReasons(parsed);
    const ok = parsed.tests.length >= 3 && !parsed.waits.length && !parsed.hiders.length && !badIds.length && !unsafe.length;
    check(
      'tests/smoke/smoke.spec.ts passes safety, contract, and zero-wait AST checks',
      ok,
      ok ? `${parsed.tests.length} smoke tests verified` : [...unsafe, ...badIds].join('; ') || 'waits/hiders found',
    );
    evidencePaths.push(smokeFile);
  } else {
    check('tests/smoke/smoke.spec.ts exists', false, 'missing');
  }

  // 6. Deterministic lint + typecheck
  const lint = spawnSync('npm', ['run', '--silent', 'lint'], { encoding: 'utf8' });
  check('npm run lint passes (0 errors, 0 warnings)', lint.status === 0);
  const tc = spawnSync('npm', ['run', '--silent', 'typecheck'], { encoding: 'utf8' });
  check('npm run typecheck passes (tsc --noEmit)', tc.status === 0);

  // 7. Live smoke spec run
  const smoke = spawnSync('npm', ['run', 'test:smoke'], { encoding: 'utf8', env: withBrowsersPath(process.env) });
  const smokeTail = (smoke.stdout ?? '').trim().split('\n').slice(-1)[0] ?? '';
  check('npm run test:smoke passes against ZincBank', smoke.status === 0, smokeTail);

  const payload = buildLabReceipt({
    lab: 'TIER1',
    results,
    checkerPath: import.meta.filename,
    evidencePaths,
  });
  writeLocalReceipts(payload);
  const sync = await syncReceiptToHive(payload, { noSync });
  return { results, payload, sync };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const noSync = process.argv.includes('--no-sync');
  const { results, payload, sync } = await runTier1Check({ noSync });
  console.log('\nTier 1 Checkpoint (TIER1 · Badge 1: Modern QA & Cloud Lab Ready)\n');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
  console.log(`\nHive receipt sync: ${sync.status} (${sync.detail})`);
  if (payload.passed) {
    console.log('\nTIER1 PASSED! Unlock Tier 2 with:\n  npm run stage -- unlock tier2\n');
    process.exit(0);
  }
  console.log(`\n${payload.failed.length} check(s) missing. Fix and re-run: npm run check:tier1\n`);
  process.exit(1);
}
