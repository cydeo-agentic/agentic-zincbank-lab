#!/usr/bin/env node
/**
 * Deterministic Healer Gate: Heal the locator, NEVER the assertion. Run: npm run heal:check
 * Inspects every spec in tests/ (excluding smoke/) via TypeScript AST:
 *   1. No failure hiders (test.skip, fixme, only, fail, retries) and no fixed waits
 *   2. Every getByTestId literal exists in .cydeo/contract.md
 *   3. After `npm run drill`: no test removed/renamed, every assertion signature identical,
 *      and the stale test ID has been replaced with the contract test ID.
 */
import { existsSync, readFileSync } from 'node:fs';
import { contractCatalog, isContractId } from './lib/pipeline.mjs';
import { OUT_DIR, parseSpec, signature, specFiles } from './lib/specs.mjs';

export function healGate() {
  const results = [];
  const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });
  const files = specFiles('tests');
  check('automated specs exist in tests/', files.length > 0, files.length ? `${files.length} file(s)` : 'none');
  if (!files.length) return results;

  const specs = files.map(parseSpec);
  const tests = specs.flatMap((s) => s.tests.map((t) => ({ ...t, file: s.file })));
  const catalog = contractCatalog();

  const hiders = specs.flatMap((s) => s.hiders.map((h) => `${s.file}:${h.line} ${h.call}`));
  check('no test is skipped, focused, marked fail, or retried', !hiders.length, hiders.join('; '));

  const waits = specs.flatMap((s) => s.waits.map((w) => `${s.file}:${w.line} ${w.call}`));
  check('no fixed waits (waitForTimeout, setTimeout)', !waits.length, waits.join('; '));

  const unknown = [...new Set(specs.flatMap((s) => s.testIds).filter((id) => !isContractId(id, catalog)))];
  check('every data-testid exists in .cydeo/contract.md', !unknown.length, unknown.length ? `not in contract: ${unknown.join(', ')}` : `${specs.reduce((n, s) => n + s.testIds.length, 0)} selector(s) verified`);

  const basePath = `${OUT_DIR}/heal-baseline.json`;
  if (existsSync(basePath)) {
    const base = JSON.parse(readFileSync(basePath, 'utf8'));
    const now = new Map(tests.map((t) => [t.title, t.assertions.map(signature)]));
    const removed = Object.keys(base.tests).filter((title) => !now.has(title));
    check('after drill: no test was removed or renamed', !removed.length, removed.join('; '));

    const changed = [];
    for (const [title, before] of Object.entries(base.tests)) {
      const after = [...(now.get(title) ?? [])];
      for (const sig of before.signatures) {
        const i = after.indexOf(sig);
        if (i === -1) changed.push(`${title.split(' ')[0]}: ${sig} was altered or removed`);
        else after.splice(i, 1);
      }
    }
    check('after drill: every assertion signature is 100% untouched (locators only)', !changed.length, changed.join('; '));

    const stillBroken = existsSync(base.file) && readFileSync(base.file, 'utf8').includes(base.to);
    check(`stale drill locator removed from ${base.file}`, !stillBroken, stillBroken ? `still uses "${base.to}"` : `"${base.to}" -> "${base.from}"`);
  }

  return results;
}

if (process.argv[1]?.endsWith('heal-check.mjs')) {
  const results = healGate();
  console.log('\nHealer gate: heal the locator, never the assertion\n');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${failed ? `${failed} failed. A green test that hides a real bug is worse than a red test.` : 'Gate passed.'}\n`);
  process.exit(failed ? 1 : 0);
}
