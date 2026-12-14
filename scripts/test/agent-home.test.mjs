// P0-3: inside the agent, @cydeo/cli 0.1.6 sets HOME=~/.cydeo/qwen-home. Scripts must still find the real
// ~/.cydeo/config.json, the real Playwright browsers and the real agent traces, and doctor must never
// overwrite the doctor.json that check:lab L00 reads from Terminal 1.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { REPO, cleanEnv, fakeHomes, fakePlaywright, labCopy, mockServer, pwReport, run, runNode } from './helpers/lab.mjs';

const envLib = () => import(join(REPO, 'scripts', 'lib', 'env.mjs'));
const expectedBrowsers = (home) => (process.platform === 'darwin' ? join(home, 'Library', 'Caches', 'ms-playwright') : join(home, '.cache', 'ms-playwright'));
const L02_SPEC = `import { expect, open, test } from '../../../fixtures';

test('L02-01 Empty sign-in rejected with deterministic error (AUTH-1)', async ({ page }) => {
  await open(page, '/login');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-error')).toHaveText('Enter your email and password.');
});
`;

async function aiLabMock() {
  return mockServer((r) => {
    if (r.method === 'GET' && r.url === '/api/v1/models') return { status: 200, json: { data: [{ id: 'm1' }, { id: 'm2' }] } };
    if (r.url === '/api/v1/zinctm-token') return { status: 401, json: { error: 'no' } };
    if (r.url === '/api/health') return { status: 503, json: { ok: false } }; // keeps doctor from launching a browser
    return { status: 404, json: {} };
  });
}

function loggedIn(home, mockUrl) {
  mkdirSync(join(home, '.cydeo'), { recursive: true });
  writeFileSync(join(home, '.cydeo', 'config.json'), JSON.stringify({ token: 'test-token-not-real', proxyBaseUrl: `${mockUrl}/api/v1` }));
}

/** Put an executable where Playwright looks for Chromium under the given browsers path. */
async function fakeChromium(lab, browsersPath) {
  const r = await run(process.execPath, ['-e', "import('@playwright/test').then((m) => console.log(m.chromium.executablePath()))"],
    { cwd: lab, env: cleanEnv({ PLAYWRIGHT_BROWSERS_PATH: browsersPath }) });
  const exe = r.stdout.trim();
  assert.ok(exe.startsWith(browsersPath), `unexpected chromium path ${exe}`);
  mkdirSync(dirname(exe), { recursive: true });
  writeFileSync(exe, '#!/bin/sh\nexit 0\n');
  chmodSync(exe, 0o755);
}

const resultOf = (report, name) => report.results.find((x) => x.name === name);

test('doctor inside the agent: reads the real login, finds the real browsers, never touches doctor.json', async (t) => {
  const srv = await aiLabMock();
  t.after(() => srv.close());
  const lab = labCopy('doctor-agent');
  const { real, agent } = fakeHomes();
  loggedIn(real, srv.url);
  await fakeChromium(lab, expectedBrowsers(real));
  const golden = `${JSON.stringify({ verdict: 'PASS', fails: 0, warns: 0, results: [] }, null, 2)}\n`;
  writeFileSync(join(lab, 'artifacts', 'doctor.json'), golden);

  const r = await runNode('scripts/doctor.mjs', [], { cwd: lab, env: cleanEnv({ HOME: agent, CYDEO_REAL_HOME: real, BASE_URL: srv.url, ZINCTM_URL: srv.url }) });
  assert.equal(readFileSync(join(lab, 'artifacts', 'doctor.json'), 'utf8'), golden, 'doctor.json must stay byte-identical');
  const agentFile = join(lab, 'artifacts', 'doctor-agent.json');
  assert.ok(existsSync(agentFile), `doctor-agent.json not written:\n${r.out}`);
  const report = JSON.parse(readFileSync(agentFile, 'utf8'));
  assert.equal(resultOf(report, 'AI Lab login')?.status, 'PASS', 'config.json must come from the real home');
  assert.equal(resultOf(report, 'Chromium installed')?.status, 'PASS', 'Chromium must resolve under <real home> browsers path');
  assert.match(r.stdout, /doctor-agent\.json/);
});

test('negative control: doctor in a normal terminal writes doctor.json as today', async (t) => {
  const srv = await aiLabMock();
  t.after(() => srv.close());
  const lab = labCopy('doctor-normal');
  const { real } = fakeHomes();
  loggedIn(real, srv.url);
  await runNode('scripts/doctor.mjs', [], { cwd: lab, env: cleanEnv({ HOME: real, CYDEO_REAL_HOME: real, BASE_URL: srv.url, ZINCTM_URL: srv.url }) });
  const report = JSON.parse(readFileSync(join(lab, 'artifacts', 'doctor.json'), 'utf8'));
  assert.deepEqual(Object.keys(report), ['verdict', 'fails', 'warns', 'target', 'checkedAt', 'where', 'githubUser', 'results']);
  assert.equal(resultOf(report, 'AI Lab login')?.status, 'PASS');
  assert.equal(existsSync(join(lab, 'artifacts', 'doctor-agent.json')), false);
});

test('spec.mjs hands Playwright the real browsers path inside the agent', async () => {
  const lab = labCopy('spec-browsers');
  const { real, agent } = fakeHomes();
  mkdirSync(join(lab, 'tests', 'lab', 'L02'), { recursive: true });
  writeFileSync(join(lab, 'tests', 'lab', 'L02', 'login-gate.spec.ts'), L02_SPEC);
  const report = join(lab, 'report.json');
  writeFileSync(report, JSON.stringify(pwReport([{ title: 'L02-01 Empty sign-in rejected with deterministic error (AUTH-1)', file: 'lab/L02/login-gate.spec.ts', status: 'passed' }])));
  const log = join(lab, 'fake.log');
  const env = cleanEnv({ HOME: agent, CYDEO_REAL_HOME: real, PATH: `${fakePlaywright(lab)}:${process.env.PATH}`, FAKE_PW_REPORT: report, FAKE_LOG: log });
  const r = await runNode('scripts/spec.mjs', ['L02'], { cwd: lab, env });
  assert.ok(existsSync(log), `Playwright was never started:\n${r.out}`);
  const call = JSON.parse(readFileSync(log, 'utf8').trim().split('\n')[0]);
  assert.equal(call.PLAYWRIGHT_BROWSERS_PATH, expectedBrowsers(real));
});

test('check:lab L01 smoke run gets the real browsers path inside the agent', async () => {
  const lab = labCopy('checklab-browsers');
  const { real, agent } = fakeHomes();
  mkdirSync(join(lab, 'artifacts', 'L01'), { recursive: true });
  writeFileSync(join(lab, 'artifacts', 'L01', 'prediction.md'), '- `login-email`\n');
  writeFileSync(join(lab, 'artifacts', 'L01', 'test-ideas.md'), '## Idea 1: x\n`login-submit` AUTH-1\n');
  const log = join(lab, 'fake.log');
  await runNode('scripts/check-lab.mjs', ['L01'], { cwd: lab, env: cleanEnv({ HOME: agent, CYDEO_REAL_HOME: real, PATH: `${fakePlaywright(lab)}:${process.env.PATH}`, FAKE_LOG: log }) });
  const smoke = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((c) => c.argv.join(' ') === 'run test:smoke');
  assert.ok(smoke, 'check:lab L01 did not run npm run test:smoke');
  assert.equal(smoke.PLAYWRIGHT_BROWSERS_PATH, expectedBrowsers(real));
});

test('agent traces and the ZincTM login resolve under the real home inside the agent', async (t) => {
  const srv = await aiLabMock();
  t.after(() => srv.close());
  const { real, agent } = fakeHomes();
  loggedIn(real, srv.url);
  const env = cleanEnv({ HOME: agent, CYDEO_REAL_HOME: real });
  const code = `const t = await import(${JSON.stringify(join(REPO, 'scripts/lib/agent-trace.mjs'))});
const z = await import(${JSON.stringify(join(REPO, 'scripts/lib/zinctm.mjs'))});
console.log(JSON.stringify({ qwenDir: t.qwenDir(), loggedIn: Boolean(z.cydeoConfig().token) }));`;
  const r = await run(process.execPath, ['--input-type=module', '-e', code], { env });
  const got = JSON.parse(r.stdout.trim());
  assert.equal(got.qwenDir, join(real, '.cydeo', 'qwen-home', '.qwen'));
  assert.equal(got.loggedIn, true);
});

test('env helpers: realHome, isAgentShell, withBrowsersPath', async () => {
  const lib = await envLib();
  for (const name of ['realHome', 'isAgentShell', 'withBrowsersPath', 'browsersPathFor']) assert.equal(typeof lib[name], 'function', `${name} missing`);
  assert.equal(lib.realHome({ CYDEO_REAL_HOME: '/r', HOME: '/r/.cydeo/qwen-home' }), '/r');
  assert.equal(lib.realHome({ HOME: '/elsewhere' }), userInfo().homedir);
  assert.equal(lib.isAgentShell({ HOME: '/home/codespace/.cydeo/qwen-home' }), true);
  assert.equal(lib.isAgentShell({ HOME: '/x', CYDEO_REAL_HOME: '/home/codespace' }), true);
  assert.equal(lib.isAgentShell({ HOME: '/home/codespace', CYDEO_REAL_HOME: '/home/codespace/' }), false);
  assert.equal(lib.isAgentShell({ HOME: '/home/codespace' }), false);
  const input = { HOME: '/x', CYDEO_REAL_HOME: '/home/codespace' };
  assert.equal(lib.withBrowsersPath(input, { platform: 'linux' }).PLAYWRIGHT_BROWSERS_PATH, '/home/codespace/.cache/ms-playwright');
  assert.equal(lib.withBrowsersPath(input, { platform: 'darwin' }).PLAYWRIGHT_BROWSERS_PATH, '/home/codespace/Library/Caches/ms-playwright');
  assert.equal(input.PLAYWRIGHT_BROWSERS_PATH, undefined, 'must not mutate its input');
  assert.equal(lib.withBrowsersPath({ ...input, PLAYWRIGHT_BROWSERS_PATH: '/ms-playwright' }).PLAYWRIGHT_BROWSERS_PATH, '/ms-playwright');
});

// Review fix C: outside the agent the env is left alone, so Playwright's own rules (XDG_CACHE_HOME, LOCALAPPDATA) apply.
async function spawnedBrowsersPath(script, args, homeEnv, prepare) {
  const lab = labCopy('browsers-normal');
  prepare(lab);
  const log = join(lab, 'fake.log');
  const report = join(lab, 'report.json');
  writeFileSync(report, JSON.stringify(pwReport([{ title: 'L02-01 Empty sign-in rejected with deterministic error (AUTH-1)', file: 'lab/L02/login-gate.spec.ts', status: 'passed' }])));
  await runNode(script, args, { cwd: lab, env: cleanEnv({ ...homeEnv, PATH: `${fakePlaywright(lab)}:${process.env.PATH}`, FAKE_PW_REPORT: report, FAKE_LOG: log }) });
  return readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

test('outside the agent no browsers path is forced (unit)', async () => {
  const lib = await envLib();
  assert.equal(lib.withBrowsersPath({ HOME: '/home/codespace' }).PLAYWRIGHT_BROWSERS_PATH, undefined);
  assert.equal(lib.withBrowsersPath({ HOME: '/home/codespace', CYDEO_REAL_HOME: '/home/codespace', XDG_CACHE_HOME: '/xdg' }).PLAYWRIGHT_BROWSERS_PATH, undefined);
  assert.equal(lib.withBrowsersPath({ HOME: '/r/.cydeo/qwen-home', CYDEO_REAL_HOME: '/r' }, { platform: 'linux' }).PLAYWRIGHT_BROWSERS_PATH, '/r/.cache/ms-playwright');
});

test('outside the agent spec.mjs and the check:lab L01 smoke run leave PLAYWRIGHT_BROWSERS_PATH unset', async () => {
  const { real } = fakeHomes();
  const home = { HOME: real, CYDEO_REAL_HOME: real };
  const spec = await spawnedBrowsersPath('scripts/spec.mjs', ['L02'], home, (lab) => {
    mkdirSync(join(lab, 'tests', 'lab', 'L02'), { recursive: true });
    writeFileSync(join(lab, 'tests', 'lab', 'L02', 'login-gate.spec.ts'), L02_SPEC);
  });
  assert.equal(spec[0].PLAYWRIGHT_BROWSERS_PATH, null);
  const lab01 = await spawnedBrowsersPath('scripts/check-lab.mjs', ['L01'], home, (lab) => {
    mkdirSync(join(lab, 'artifacts', 'L01'), { recursive: true });
    writeFileSync(join(lab, 'artifacts', 'L01', 'prediction.md'), '- `login-email`\n');
    writeFileSync(join(lab, 'artifacts', 'L01', 'test-ideas.md'), '## Idea 1: x\n`login-submit` AUTH-1\n');
  });
  assert.equal(lab01.find((c) => c.argv.join(' ') === 'run test:smoke').PLAYWRIGHT_BROWSERS_PATH, null);
});

test('outside the agent doctor resolves Chromium exactly as Playwright does on its own', async (t) => {
  const srv = await aiLabMock();
  t.after(() => srv.close());
  const lab = labCopy('doctor-own-rules');
  const { real } = fakeHomes();
  const env = cleanEnv({ HOME: real, CYDEO_REAL_HOME: real, XDG_CACHE_HOME: join(real, 'xdg-cache'), BASE_URL: srv.url, ZINCTM_URL: srv.url });
  const own = (await run(process.execPath, ['-e', "import('@playwright/test').then((m) => console.log(m.chromium.executablePath()))"], { cwd: lab, env })).stdout.trim();
  await runNode('scripts/doctor.mjs', [], { cwd: lab, env });
  const chromium = JSON.parse(readFileSync(join(lab, 'artifacts', 'doctor.json'), 'utf8')).results.find((x) => x.name === 'Chromium installed');
  assert.equal(chromium.detail, `not found at ${own}`);
  assert.doesNotMatch(chromium.detail, /undefined/);
});
