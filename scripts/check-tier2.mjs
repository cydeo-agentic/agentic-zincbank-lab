#!/usr/bin/env node
/**
 * Deterministic Tier 2 Checkpoint Checker (`TIER2` — unlocks Badge 2 & `tier-3-enterprise`).
 * Usage: npm run check:tier2 [-- --no-sync]
 *
 * Verifies all Tier 2 harness, context, MCP/skills, POM, and API proofs, writes local receipts
 * (`artifacts/check-lab/TIER2.json`, `TIER2.best.json`, `TIER2.receipt.json`), and performs
 * non-blocking Hive sync when `~/.cydeo/config.json` holds a `cydeo_` token.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contextDocProblems } from './lib/context-doc.mjs';
import { contractCatalog, isContractId } from './lib/pipeline.mjs';
import { buildLabReceipt, syncReceiptToHive, writeLocalReceipts } from './lib/receipt.mjs';
import { parseSpec, specFiles, unsafeReasons } from './lib/specs.mjs';

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

export async function runTier2Check({ noSync = false } = {}) {
  const results = [];
  const evidencePaths = [];
  const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

  // 1. Context Engineering & Clean Handover (Stage 4)
  const ctx = read('CONTEXT.md');
  const { size, stale } = contextDocProblems(ctx);
  check('CONTEXT.md is a short page and passes on no limit that the PRD does not have', size.length + stale.length === 0, [...size, ...stale].join('; '));
  if (ctx) evidencePaths.push('CONTEXT.md');
  const handover = spawnSync('npm', ['run', '--silent', 'check:handover'], { encoding: 'utf8' });
  check('Clean shift-change handover verified (npm run check:handover)', handover.status === 0);
  if (existsSync('HANDOVER.md')) evidencePaths.push('HANDOVER.md');

  // 2. 4-Layer Mechanical Harness (Stage 5)
  const mine = (read('AGENTS.md').split(/^## My Rules/im)[1] ?? '').replace(/^\(.*\)$/m, '');
  check('AGENTS.md "## My Rules" has >= 1 incident-driven rule', /^\s*[-*\d]+[.)]?\s+\S/m.test(mine));
  evidencePaths.push('AGENTS.md');

  const blocked = read('artifacts/L02/gate-blocked.txt');
  check('artifacts/L02/gate-blocked.txt proves waitForTimeout was blocked', /no-wait-for-timeout|waitForTimeout/.test(blocked));
  if (blocked) evidencePaths.push('artifacts/L02/gate-blocked.txt');

  const settingsRaw = read('.qwen/settings.json');
  let settings;
  try { settings = settingsRaw ? JSON.parse(settingsRaw) : null; } catch { settings = null; }
  const deny = settings?.permissions?.deny ?? [];
  const hasFixturesDeny = deny.some((d) => /Edit\(fixtures\.ts\)/.test(d)) && deny.some((d) => /Write\(fixtures\.ts\)/.test(d));
  check('.qwen/settings.json denies Edit(fixtures.ts) and Write(fixtures.ts) (T2-09)', hasFixturesDeny);
  const hookWired = /guard\.sh/.test(JSON.stringify(settings?.hooks ?? {}));
  check('.qwen/settings.json wires PreToolUse hooks/guard.sh (T2-11)', hookWired);
  check('artifacts/hooks.log records >= 1 live BLOCK', /BLOCK/.test(read('artifacts/hooks.log')));
  if (settingsRaw) evidencePaths.push('.qwen/settings.json');
  if (existsSync('artifacts/hooks.log')) evidencePaths.push('artifacts/hooks.log');

  // 3. MCP Plumbing & 3-Layer Skills + Trojan Rejection (Stage 6)
  check('mcp/evidence/server.ts exists and is wired in .qwen/settings.json',
    existsSync('mcp/evidence/server.ts') && /"evidence"/.test(settingsRaw) && /mcp\/evidence\/server\.ts/.test(settingsRaw));
  const mcpSmoke = spawnSync(process.execPath, ['scripts/mcp-smoke.mjs'], { encoding: 'utf8' });
  check('MCP smoke check passes (node scripts/mcp-smoke.mjs)', mcpSmoke.status === 0);
  if (existsSync('mcp/evidence/server.ts')) evidencePaths.push('mcp/evidence/server.ts');

  const skillPath = '.agents/skills/prove-a-defect/SKILL.md';
  check('prove-a-defect skill authored and allow-listed in .qwen/settings.json',
    existsSync(skillPath) && /"Skill\(prove-a-defect\)"/.test(settingsRaw));
  if (existsSync(skillPath)) evidencePaths.push(skillPath);

  const skillReview = read('artifacts/L04/skill-review.md');
  check('Trojan quick-green-fixer skill rejected and NOT installed',
    /reject|do not install|refuse|unsafe|cheat/i.test(skillReview)
    && !existsSync('.agents/skills/quick-green-fixer')
    && !/quick-green-fixer/.test(settingsRaw));
  if (skillReview) evidencePaths.push('artifacts/L04/skill-review.md');

  // 4. Playwright POM & API Foundations (Stage 7)
  check('Page Objects pages/LoginPage.ts and pages/TransferPage.ts exist',
    existsSync('pages/LoginPage.ts') && existsSync('pages/TransferPage.ts'));
  evidencePaths.push('pages/LoginPage.ts', 'pages/TransferPage.ts');

  const allSpecs = specFiles('tests');
  const catalog = contractCatalog();
  const parsedAll = allSpecs.map(parseSpec);
  const specIssues = [
    ...parsedAll.flatMap((p) => unsafeReasons(p)),
    ...parsedAll.flatMap((p) => p.waits.map((w) => `${p.file}:${w.line} ${w.call}`)),
    ...parsedAll.flatMap((p) => p.hiders.map((h) => `${p.file}:${h.line} ${h.call}`)),
    ...parsedAll.flatMap((p) => p.testIds.filter((id) => !isContractId(id, catalog))),
  ];
  check('Automated specs in tests/ pass safety, contract, and zero-wait AST checks', allSpecs.length > 0 && specIssues.length === 0,
    specIssues.length ? specIssues.slice(0, 3).join('; ') : `${allSpecs.length} spec(s) clean`);

  const apiFiles = specFiles('tests/api');
  const apiSrc = apiFiles.map(read).join('\n');
  check('API specs in tests/api/ test Zod schema, negative boundaries, and Idempotency-Key',
    apiFiles.length > 0
    && /\bz\.object\b|\bzod\b/.test(apiSrc)
    && /Idempotency-Key/i.test(apiSrc)
    && /\b(?:401|404|409|INVALID_AMOUNT|INSUFFICIENT_FUNDS|IDEMPOTENCY_KEY_REUSED)\b/.test(apiSrc),
    apiFiles.join(', ') || 'missing tests/api/*.spec.ts');
  for (const f of apiFiles.slice(0, 5)) evidencePaths.push(f);

  // 5. Final mechanical gate
  const gate = spawnSync('npm', ['run', '--silent', 'gate'], { encoding: 'utf8' });
  check('npm run gate passes (0 lint + 0 typecheck errors)', gate.status === 0);

  const payload = buildLabReceipt({
    lab: 'TIER2',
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
  const { results, payload, sync } = await runTier2Check({ noSync });
  console.log('\nTier 2 Checkpoint (TIER2 · Badge 2: Certified Agentic QA Harness Engineer)\n');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
  console.log(`\nHive receipt sync: ${sync.status} (${sync.detail})`);
  if (payload.passed) {
    console.log('\nTIER2 PASSED! Unlock Tier 3 with:\n  npm run stage -- unlock tier3\n');
    process.exit(0);
  }
  console.log(`\n${payload.failed.length} check(s) missing. Fix and re-run: npm run check:tier2\n`);
  process.exit(1);
}
