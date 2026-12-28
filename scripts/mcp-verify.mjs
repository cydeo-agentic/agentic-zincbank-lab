#!/usr/bin/env node
/**
 * End-to-end deterministic proof check for the "Build Playwright MCP + ZincTM MCP From Scratch" lab.
 * Run: npm run mcp:verify
 * Verifies:
 *   1. Both custom MCP servers exist (`mcp/my-playwright/server.ts`, `mcp/my-zinctm/server.ts`)
 *   2. Both pass their live stdio smoke tests (`mcp-smoke-playwright.mjs`, `mcp-smoke-zinctm.mjs`)
 *   3. Both are registered in workspace `.qwen/settings.json` (`mcpServers.my-playwright` & `mcpServers.my-zinctm`)
 *   4. Both left real execution evidence in `artifacts/mcp-playwright/calls.log` and `artifacts/mcp-zinctm/calls.log`
 *   5. Session trace confirms the agent invoked at least one custom MCP tool (optional with `--smoke-only`)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { agentSessions, mcpCalls } from './lib/agent-trace.mjs';

const smokeOnly = process.argv.includes('--smoke-only');
const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

check('mcp/my-playwright/server.ts exists', existsSync('mcp/my-playwright/server.ts'));
check('mcp/my-zinctm/server.ts exists', existsSync('mcp/my-zinctm/server.ts'));

const pw = spawnSync(process.execPath, ['scripts/mcp-smoke-playwright.mjs'], { encoding: 'utf8' });
check(
  'Playwright MCP live smoke test passes',
  pw.status === 0,
  pw.status === 0 ? 'all live ZincBank + SSRF checks green' : (pw.stdout ?? '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | '),
);

const ztm = spawnSync(process.execPath, ['scripts/mcp-smoke-zinctm.mjs'], { encoding: 'utf8' });
check(
  'ZincTM MCP live smoke test passes',
  ztm.status === 0,
  ztm.status === 0 ? 'live ZincTM auth + read + least-privilege green' : (ztm.stdout ?? '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | '),
);

let settings = {};
try {
  settings = JSON.parse(readFileSync('.qwen/settings.json', 'utf8'));
} catch {
  // missing or unreadable settings.json — fall back to empty object
}
const servers = settings.mcpServers ?? {};
check('.qwen/settings.json registers my-playwright MCP', Boolean(servers['my-playwright']), servers['my-playwright'] ? 'registered' : 'run: cydeo mcp add -s project my-playwright npx tsx mcp/my-playwright/server.ts');
check('.qwen/settings.json registers my-zinctm MCP', Boolean(servers['my-zinctm']), servers['my-zinctm'] ? 'registered' : 'run: cydeo mcp add -s project my-zinctm npx tsx mcp/my-zinctm/server.ts');

check('artifacts/mcp-playwright/calls.log has live entries', existsSync('artifacts/mcp-playwright/calls.log') && readFileSync('artifacts/mcp-playwright/calls.log', 'utf8').trim().length > 0);
check('artifacts/mcp-zinctm/calls.log has live entries', existsSync('artifacts/mcp-zinctm/calls.log') && readFileSync('artifacts/mcp-zinctm/calls.log', 'utf8').trim().length > 0);

if (!smokeOnly) {
  const calls = agentSessions().flatMap((s) => mcpCalls(s));
  const usedPw = calls.some((c) => c.server === 'my-playwright' || /pw_inspect_page|pw_check_text|pw_screenshot/.test(c.name ?? ''));
  const usedZtm = calls.some((c) => c.server === 'my-zinctm' || /my_tm_whoami|my_tm_list_requirements|my_tm_list_test_cases|my_tm_file_defect/.test(c.name ?? ''));
  check('agent session trace proves my-playwright was called live', usedPw, usedPw ? 'verified in trace' : 'restart `cydeo` after approve and call pw_inspect_page');
  check('agent session trace proves my-zinctm was called live', usedZtm, usedZtm ? 'verified in trace' : 'restart `cydeo` after approve and call my_tm_whoami');
}

console.log(`\nProof check: Build Playwright MCP + ZincTM MCP From Scratch${smokeOnly ? ' (--smoke-only)' : ''}\n`);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
const missing = results.filter((r) => !r.ok).length;
console.log(`\n${missing ? `${missing} missing. Fix and re-run.` : 'ALL PROOF PRESENT — BOTH CUSTOM MCP SERVERS VERIFIED LIVE.'}\n`);
process.exit(missing ? 1 : 0);
