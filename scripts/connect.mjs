#!/usr/bin/env node
/**
 * Pre-class connection check for pipeline labs (S5-S8). Run: npm run connect
 * Checks Node 24+, pipeline agents, @cydeo/cli, AI Lab, live ZincBank, and live ZincTM.
 * Never prints secrets. Writes artifacts/connect.json.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { agentDefinitions } from './lib/agent-trace.mjs';
import { readEnv } from './lib/env.mjs';
import { cydeoConfig, zinctmSession } from './lib/zinctm.mjs';

const env = { ...readEnv(), ...process.env };
const BASE = env.BASE_URL ?? 'https://zincbank.cydeo.io';
const results = [];
const record = (name, status, detail, fix) => results.push({ name, status, detail, fix: status === 'PASS' ? undefined : fix });
const run = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }); } catch { return ''; } };

const currentStage = (() => {
  try {
    if (existsSync('.cydeo/stage.json')) {
      return JSON.parse(readFileSync('.cydeo/stage.json', 'utf8')).stage ?? 'tier-3-enterprise';
    }
  } catch { /* fall through to default */ }
  return 'tier-3-enterprise';
})();

const nodeMajor = Number(process.versions.node.split('.')[0]);
record('Node.js 24+', nodeMajor >= 24 ? 'PASS' : 'FAIL', `v${process.versions.node}`, 'Open the lab in its Codespace.');

const agents = agentDefinitions();
if (currentStage === 'tier-1-starter' || currentStage === 'tier-2-harness') {
  record(
    'STLC agents (.qwen/agents)',
    'PASS',
    `${agents.length} agent(s) (${currentStage}; multi-agent STLC unlocks in tier-3-enterprise)`,
  );
} else {
  record(
    'STLC agents (.qwen/agents)',
    agents.length >= 9 ? 'PASS' : 'FAIL',
    `${agents.length} agents: ${agents.map((a) => a.name).join(', ')}`,
    'Run: npm run stage -- unlock tier3 (or npm run update)',
  );
}

const cliVersion = (run('npm', ['ls', '-g', '--depth=0', '--json']).match(/"version":\s*"([^"]+)"/) ?? [])[1];
record('CYDEO CLI (@cydeo/cli)', cliVersion ? 'PASS' : 'FAIL', cliVersion ?? 'not installed', 'Run: npm install -g @cydeo/cli');

const cfg = cydeoConfig();
if (!cfg.token) {
  record('AI Lab login', 'FAIL', 'not logged in', 'Run: cydeo login');
} else {
  try {
    const res = await fetch(`${cfg.proxyBaseUrl ?? 'https://ai.cydeo.com/api/v1'}/models`, { headers: { Authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(15_000) });
    const count = res.ok ? ((await res.json()).data?.length ?? 0) : 0;
    record('AI Lab login', res.ok ? 'PASS' : 'FAIL', res.ok ? `token valid, ${count} models` : `HTTP ${res.status}`, 'Run: cydeo login');
  } catch (err) {
    record('AI Lab login', 'FAIL', err.message, 'Check network and run: cydeo login');
  }
}

try {
  const res = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(15_000) });
  record('ZincBank live', res.ok ? 'PASS' : 'FAIL', res.ok ? BASE : `HTTP ${res.status}`, `Check ${BASE}`);
} catch (err) {
  record('ZincBank live', 'FAIL', err.message, `Check ${BASE}`);
}

const z = await zinctmSession();
record('ZincTM sign-in', z.ok ? 'PASS' : 'FAIL', z.ok ? `${z.url} (authenticated)` : `${z.step}: ${z.why}`,
  'Run: cydeo login, then verify ZincTM access.');

const fails = results.filter((r) => r.status === 'FAIL').length;
const warns = results.filter((r) => r.status === 'WARN').length;
const verdict = fails ? 'FAIL' : 'PASS';
mkdirSync('artifacts', { recursive: true });
writeFileSync('artifacts/connect.json', JSON.stringify({ verdict, fails, warns, checkedAt: new Date().toISOString(), results }, null, 2) + '\n');

console.log('\nCYDEO Agentic QA · ZincBank + ZincTM · connect\n');
for (const r of results) {
  console.log(`${r.status.padEnd(4)}  ${r.name.padEnd(28)} ${r.detail}`);
  if (r.fix) console.log(`      -> ${r.fix}`);
}
console.log(`\nVerdict: ${verdict} (${fails} fail, ${warns} warn). Saved artifacts/connect.json\n`);
process.exit(fails ? 1 : 0);
