#!/usr/bin/env node
/**
 * App-side, exploit-driven security gate (live class: Session 8, Core Lab 2).
 *   npm run security:gate      runs every PoC spec in security/ against BASE_URL (default https://zincbank.cydeo.io)
 *   npm run security:patched   runs SEC-01 alone against the public build where that hole is fixed
 * Exits RED when ZincBank is vulnerable (proving live P11 IDOR / P28 CSV injection / headers), GREEN when every PoC is blocked.
 * Each run is added to artifacts/security-gate.json, so the record shows red first and green after the fix.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withBrowsersPath } from './lib/env.mjs';
import { readAgentJson } from './lib/pipeline.mjs';
import { SELF_PACED } from './lib/self-paced.mjs';
import { failureKind, reportTests } from './lib/specs.mjs';

const RECORD = 'artifacts/security-gate.json';
const patched = process.argv.includes('--patched');

const specs = existsSync('security') ? readdirSync('security').filter((f) => /\.spec\.ts$/.test(f)).map((f) => join('security', f)) : [];
if (!specs.length) {
  console.log(`No security PoC specs found in security/. Run the exploit-writer agent first (${SELF_PACED ? 'lesson T3-24' : 'labs/L08-security-and-defense.md'}).`);
  process.exit(1);
}

const target = patched ? 'https://zincbank-lab.vercel.app' : process.env.BASE_URL ?? 'https://zincbank.cydeo.io';
console.log(`\nRunning exploit-driven security gate against ${target} (${patched ? 'SEC-01 only' : specs.join(', ')})...\n`);
const report = join(mkdtempSync(join(tmpdir(), 'security-gate-')), 'report.json');
const r = spawnSync('npx', ['playwright', 'test', '--project=security', '--reporter=list,json', ...(patched ? ['-g', 'SEC-01'] : [])], {
  stdio: 'inherit',
  env: withBrowsersPath({ ...process.env, BASE_URL: target, PLAYWRIGHT_HTML_OPEN: 'never', PLAYWRIGHT_JSON_OUTPUT_NAME: report }),
});

const earlier = readAgentJson(RECORD).data?.runs ?? [];
const tests = reportTests(report).map((t) => {
  const { expected, received } = failureKind(t.error);
  return { id: t.title.match(/\bSEC-\d+\b/)?.[0] ?? t.title, status: t.status, ...(t.status === 'passed' ? {} : { expected, received }) };
});
mkdirSync('artifacts', { recursive: true });
writeFileSync(RECORD, `${JSON.stringify({ runs: [...earlier, { at: new Date().toISOString(), target, tests }] }, null, 2)}\n`);

if (r.status !== 0) {
  console.log(`\nSECURITY GATE RED on ${target}: ${patched
    ? 'SEC-01 is not fixed there, or the bank did not answer. Read the error above.'
    : 'live exploitable vulnerability proven! File in ZincTM or re-run against the fixed build.'}\n`);
} else if (patched) {
  console.log(`\nSEC-01 IS GREEN on ${target}: the same test, unchanged, and the hole is closed.`);
  const stillRed = earlier.findLast((run) => run.tests.some((t) => t.id === 'SEC-02' && t.status !== 'passed'));
  if (stillRed) console.log(`SEC-02 was not in this run. It is still red on ${stillRed.target}: leave it red and file it. An open finding is an honest result.`);
  console.log();
} else {
  console.log(`\nSECURITY GATE GREEN on ${target}: all exploit PoCs blocked.\n`);
}
process.exit(r.status ?? 1);
