#!/usr/bin/env node
/**
 * Session 7 deterministic 3-second mock-agent test harness for run-stlc.sh.
 * Run: npm run test:runner
 * Proves your outer-loop script enforces max_attempts, writes BLOCKED.md on persistent failure,
 * honors the STOP kill-switch file, and returns exit code 3 (never fake exit 0) without burning LLM tokens.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const runner = resolve('run-stlc.sh');
const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

check('run-stlc.sh exists at repo root', existsSync(runner), runner);
if (!existsSync(runner)) {
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), 'stlc-runner-test-'));
const mockBin = join(work, 'mock-agent.sh');
writeFileSync(mockBin, '#!/usr/bin/env bash\necho "mock agent ran: $*"\nexit 0\n');
chmodSync(mockBin, 0o755);

const passGate = join(work, 'gate-pass.sh');
writeFileSync(passGate, '#!/usr/bin/env bash\necho "GATE PASS"\nexit 0\n');
chmodSync(passGate, 0o755);

const failGate = join(work, 'gate-fail.sh');
writeFileSync(failGate, '#!/usr/bin/env bash\necho "GATE FAIL: locator broken" >&2\nexit 1\n');
chmodSync(failGate, 0o755);

// Test 1: passing gate exits 0
const r1 = spawnSync('bash', [runner], {
  cwd: work,
  encoding: 'utf8',
  env: { ...process.env, AGENT_CMD: mockBin, GATE_CMD: passGate, MAX_ATTEMPTS: '2', TIMEOUT_SEC: '15' },
  timeout: 15_000,
});
check('passing gate exits 0', r1.status === 0, `exit ${r1.status}`);

// Test 2: persistent gate failure stops after MAX_ATTEMPTS, writes BLOCKED.md, exits 3
const workFail = join(work, 'fail-case');
mkdirSync(workFail, { recursive: true });
const r2 = spawnSync('bash', [runner], {
  cwd: workFail,
  encoding: 'utf8',
  env: { ...process.env, AGENT_CMD: mockBin, GATE_CMD: failGate, MAX_ATTEMPTS: '2', TIMEOUT_SEC: '15' },
  timeout: 15_000,
});
const blockedFile = join(workFail, 'BLOCKED.md');
check('persistent failure exits 3 (never fake exit 0)', r2.status === 3, `exit ${r2.status}`);
check('persistent failure writes BLOCKED.md with stderr diagnostic', existsSync(blockedFile) && /locator broken|FAIL/i.test(readFileSync(blockedFile, 'utf8')),
  existsSync(blockedFile) ? 'BLOCKED.md present' : 'missing BLOCKED.md');

// Test 3: STOP kill-switch file halts immediately
const workStop = join(work, 'stop-case');
mkdirSync(workStop, { recursive: true });
writeFileSync(join(workStop, 'STOP'), 'manual halt\n');
const r3 = spawnSync('bash', [runner], {
  cwd: workStop,
  encoding: 'utf8',
  env: { ...process.env, AGENT_CMD: mockBin, GATE_CMD: passGate, MAX_ATTEMPTS: '2', TIMEOUT_SEC: '15' },
  timeout: 15_000,
});
check('STOP kill-switch halts run with non-zero exit', r3.status !== 0, `exit ${r3.status}`);

console.log('\nSession 7 · Outer-Loop Runner Mock Verification\n');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
const fails = results.filter((r) => !r.ok).length;
console.log(`\n${fails ? `${fails} failed.` : 'Runner verified.'}\n`);
process.exit(fails ? 1 : 0);
