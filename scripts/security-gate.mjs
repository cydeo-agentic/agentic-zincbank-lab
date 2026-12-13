#!/usr/bin/env node
/**
 * Session 8 Core Lab 2: App-Side Exploit-Driven Security Gate. Run: npm run security:gate
 * Executes Playwright PoC specs in security/ against BASE_URL (default https://zincbank.cydeo.io).
 * Exits RED when ZincBank is vulnerable (proving live P11 IDOR / P28 CSV injection / headers),
 * and exits GREEN on SEC-01 when pointed at the patched public build (BASE_URL=https://zincbank-lab.vercel.app).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { withBrowsersPath } from './lib/env.mjs';

const specs = existsSync('security') ? readdirSync('security').filter((f) => /\.spec\.ts$/.test(f)).map((f) => join('security', f)) : [];
if (!specs.length) {
  console.log('No security PoC specs found in security/. Run the exploit-writer agent first (labs/L08-security-and-defense.md).');
  process.exit(1);
}

const target = process.env.BASE_URL ?? 'https://zincbank.cydeo.io';
console.log(`\nRunning exploit-driven security gate against ${target} (${specs.join(', ')})...\n`);
const r = spawnSync('npx', ['playwright', 'test', '--project=security', '--reporter=list'], {
  stdio: 'inherit',
  env: withBrowsersPath({ ...process.env, BASE_URL: target, PLAYWRIGHT_HTML_OPEN: 'never' }),
});
console.log(r.status === 0
  ? `\nSECURITY GATE GREEN on ${target}: all exploit PoCs blocked.\n`
  : `\nSECURITY GATE RED on ${target}: live exploitable vulnerability proven! File in ZincTM or re-run against the fixed build.\n`);
process.exit(r.status ?? 1);
