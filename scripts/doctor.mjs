#!/usr/bin/env node
/**
 * Lab readiness check. Run: npm run doctor   (or: npm run doctor -- --brief)
 * Verifies Node 24+, Playwright Chromium, @cydeo/cli, AI Lab login, live ZincBank,
 * student funder credentials, Playwright MCP browser probe, ZincTM login, and Git identity.
 * Never prints secrets. Writes artifacts/doctor.json; with --brief it writes artifacts/doctor-attach.json instead.
 * (--brief runs on every Codespace attach, before the student has logged in. Its result never touches doctor.json,
 * so a stale "AI Lab login: FAIL" from attach time cannot sit there for check:lab L00 and Koozy to read.)
 * Inside the agent (HOME=~/.cydeo/qwen-home, or CYDEO_REAL_HOME differs from HOME) it writes artifacts/doctor-agent.json
 * and never doctor.json, and it reads the login and the Playwright browsers from the real home.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isAgentShell, readEnv, realHome, withBrowsersPath } from './lib/env.mjs';
import { SELF_PACED } from './lib/self-paced.mjs';
import { zinctmSession } from './lib/zinctm.mjs';

const BRIEF = process.argv.includes('--brief');
const env = { ...readEnv(), ...process.env };
const BASE = env.BASE_URL ?? 'https://zincbank.cydeo.io';
const IN_CODESPACE = process.env.CODESPACES === 'true';
const IN_AGENT = isAgentShell();
// Before Playwright loads: it reads PLAYWRIGHT_BROWSERS_PATH once, and the MCP probe below inherits it. Set only inside the
// agent (withBrowsersPath leaves it unset outside); never assign undefined, which process.env would store as "undefined".
const agentBrowsers = withBrowsersPath(process.env).PLAYWRIGHT_BROWSERS_PATH;
if (agentBrowsers) process.env.PLAYWRIGHT_BROWSERS_PATH = agentBrowsers;
const results = [];
const record = (name, status, detail, fix) => results.push({ name, status, detail, fix: status === 'PASS' ? undefined : fix });

function run(cmd, args) {
  try {
    return { ok: true, out: execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 }) };
  } catch (err) {
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}`.trim() || err.message };
  }
}

async function http(url, opts = {}) {
  try {
    const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(15_000) });
    return { status: res.status, body: await res.text(), headers: res.headers };
  } catch (err) {
    return { status: 0, body: err.message, headers: new Headers() };
  }
}

// 1. Node 24+
const nodeMajor = Number(process.versions.node.split('.')[0]);
record('Node.js 24+', nodeMajor >= 24 ? 'PASS' : 'FAIL', `v${process.versions.node}`, 'Open the lab in its Codespace (Node 24 is preinstalled).');

// 2. Dependencies
record('Project dependencies', existsSync('node_modules/@playwright/test') && existsSync('node_modules/@modelcontextprotocol/sdk') ? 'PASS' : 'FAIL',
  existsSync('node_modules') ? 'installed' : 'missing', 'Run: npm install');

// 3. Chromium + headless MCP flag
let chromiumPath = '';
try {
  chromiumPath = (await import('@playwright/test')).chromium.executablePath();
} catch { /* reported below */ }
const chromiumReady = Boolean(chromiumPath) && existsSync(chromiumPath);
record('Chromium installed', chromiumReady ? 'PASS' : 'FAIL', chromiumReady ? 'ready' : chromiumPath ? `not found at ${chromiumPath}` : 'not found',
  'Run: npx playwright install --with-deps chromium');
const headless = process.env.PLAYWRIGHT_MCP_HEADLESS === 'true';
record("Agent's browser settings", headless || !IN_CODESPACE ? 'PASS' : 'FAIL',
  headless ? 'headless Chromium' : 'local machine (headed browser)',
  'Ask in #setup-help first. Last resort: Command Palette -> Rebuild Container. A rebuild erases everything outside /workspaces, including ~/.cydeo (your AI Lab login and agent traces), so run cydeo login again afterwards.');

// 4. CYDEO CLI + AI Lab login
const globals = run('npm', ['ls', '-g', '--depth=0', '--json']);
let deps = {};
try { deps = JSON.parse(globals.out).dependencies ?? {}; } catch { /* reported below */ }
record('CYDEO CLI (@cydeo/cli)', deps['@cydeo/cli'] ? 'PASS' : 'FAIL', deps['@cydeo/cli']?.version ?? 'not installed', 'Run: npm install -g @cydeo/cli');
let cfg = {};
try { cfg = JSON.parse(readFileSync(join(realHome(), '.cydeo', 'config.json'), 'utf8')); } catch { /* not logged in */ }
if (!cfg.token) {
  record('AI Lab login', 'FAIL', 'not logged in', 'Run: cydeo login   (approve in browser, wait for "Logged in.")');
} else {
  const models = await http(`${cfg.proxyBaseUrl ?? 'https://ai.cydeo.com/api/v1'}/models`, { headers: { Authorization: `Bearer ${cfg.token}` } });
  let count = 0;
  try { count = JSON.parse(models.body).data?.length ?? 0; } catch { /* non-JSON */ }
  record('AI Lab login', models.status === 200 ? 'PASS' : 'FAIL', models.status === 200 ? `token valid, ${count} models` : `HTTP ${models.status}`,
    models.status === 401 || models.status === 403 ? 'Run: cydeo login' : 'AI Lab unreachable; post in #setup-help.');
}

// 5. Live ZincBank health
const health = await http(`${BASE}/api/health`);
let dbState = '';
try { dbState = JSON.parse(health.body).data?.supabase ?? ''; } catch { /* parse error */ }
record('ZincBank live', health.status === 200 ? 'PASS' : 'FAIL',
  health.status === 200 ? `${BASE} (${dbState || 'ok'})` : `HTTP ${health.status || 'unreachable'}`,
  `Check network access to ${BASE}.`);

// 6. Optional ZincBank funder login in .env (only needed in S6 for funded money-moving specs; WARN so S2-S5 never block)
const hasFunder = Boolean((env.ZB_FUNDER_EMAIL && env.ZB_FUNDER_PASSWORD) || env.ZB_FUNDERS);
if (!hasFunder && SELF_PACED) {
  record('ZincBank funder login', 'WARN', 'not set yet (lesson T1-14 sets it up)', 'Run: npm run setup -- --auto');
} else if (!hasFunder) {
  record('ZincBank funder login', 'WARN', 'not set yet (needed in S6 for transfers/billpay/p2p)', 'Before S6, run: npm run setup');
} else if (env.ZB_FUNDER_EMAIL && env.ZB_FUNDER_PASSWORD) {
  const login = await http(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: env.ZB_FUNDER_EMAIL, password: env.ZB_FUNDER_PASSWORD }),
  });
  record('ZincBank funder login', login.status === 200 ? 'PASS' : 'FAIL',
    login.status === 200 ? `${env.ZB_FUNDER_EMAIL} signed in` : `HTTP ${login.status}`,
    'Run: npm run setup');
} else {
  record('ZincBank funder login', 'PASS', 'ZB_FUNDERS pool configured');
}

// 7. Real browser reaches ZincBank /login
if (health.status === 200 && chromiumPath) {
  try {
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`${BASE}/login`, { timeout: 30_000 });
    await page.getByTestId('login-email-input').waitFor({ timeout: 15_000 });
    await browser.close();
    record('Browser can open ZincBank', 'PASS', 'Chromium found login-email-input');
  } catch (err) {
    record('Browser can open ZincBank', 'FAIL', String(err.message).split('\n')[0], 'Run: npx playwright install --with-deps chromium');
  }
}

// 8. Agent's Playwright MCP browser probe (skip in --brief for fast container attach)
if (!BRIEF && health.status === 200) {
  const probe = run(process.execPath, ['scripts/agent-browser-probe.mjs']);
  record("Agent's browser (MCP)", /^PASS/m.test(probe.out) ? 'PASS' : 'FAIL',
    probe.out.trim().split('\n').pop().replace(/^(PASS|FAIL) /, ''),
    'Check Chromium & @playwright/mcp, then re-run npm run doctor.');
}

// 9. ZincTM session
const z = await zinctmSession();
record('ZincTM connection', z.ok ? 'PASS' : 'WARN', z.ok ? `signed in (${z.url})` : `${z.step}: ${z.why}`,
  'Sign in via `cydeo login` (uses your CYDEO account for ZincTM).');

// 10. Git identity
const gitRun = run('git', ['config', 'user.name']);
const gitName = gitRun.ok ? gitRun.out.trim() : '';
record('Git identity', gitName ? 'PASS' : 'WARN', gitName || 'not set',
  'Run: git config --global user.name "Your Name" && git config --global user.email "you@example.com"');

const fails = results.filter((r) => r.status === 'FAIL').length;
const warns = results.filter((r) => r.status === 'WARN').length;
const verdict = fails ? 'FAIL' : 'PASS';
const OUT = BRIEF ? 'artifacts/doctor-attach.json' : IN_AGENT ? 'artifacts/doctor-agent.json' : 'artifacts/doctor.json';
mkdirSync('artifacts', { recursive: true });
writeFileSync(OUT, JSON.stringify({
  verdict, fails, warns, target: BASE, checkedAt: new Date().toISOString(),
  where: IN_CODESPACE ? `codespace ${process.env.CODESPACE_NAME ?? ''}`.trim() : 'local machine',
  githubUser: process.env.GITHUB_USER ?? null,
  results: results.map(({ name, status, detail }) => ({ name, status, detail })),
}, null, 2) + '\n');

const onlySignInMissing = fails === 1 && results.some((r) => r.name === 'AI Lab login' && r.detail === 'not logged in');
if (BRIEF && SELF_PACED && onlySignInMissing) {
  // The first line a beginner sees in the terminal, several lessons before the sign-in lesson.
  console.log("\nYour lab is ready. You are not signed in yet. That's normal until lesson T1-14.\n");
} else if (BRIEF) {
  console.log(`\nZincBank doctor: ${verdict}: ${results.length - fails - warns} pass, ${warns} warn, ${fails} fail. ${fails ? 'Run: npm run doctor' : 'Ready.'}\n`);
} else {
  console.log(`\nCYDEO Agentic QA · ZincBank + ZincTM Lab · doctor (${BASE})\n`);
  for (const r of results) {
    console.log(`${r.status.padEnd(4)}  ${r.name.padEnd(28)} ${r.detail}`);
    if (r.fix) console.log(`      -> ${r.fix}`);
  }
  console.log(`\nVerdict: ${verdict} (${fails} fail, ${warns} warn). Saved ${OUT}\n`);
  if (IN_AGENT) console.log(`This ran inside the agent, so artifacts/doctor.json was left alone. ${SELF_PACED ? 'For your own result' : 'For check:lab L00'}, run npm run doctor in Terminal 1.\n`);
}
process.exit(fails ? 1 : 0);
