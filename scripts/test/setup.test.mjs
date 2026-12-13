// P0-8 (contract A3): npm run setup reads the password with echo off (typed-ahead or pasted input included), checks the
// email format before any request, exits 2/3/4 by cause, refuses a non-terminal stdin, and offers --check.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { DEAD_URL, REPO, cleanEnv, mockServer, ptyRun, run, runNode, tempDir } from './helpers/lab.mjs';

const SETUP = join(REPO, 'scripts', 'setup.mjs');
const EMAIL = 'zinc.testname.4812@zinc.test';
const PASSWORD = 'Pw-Never-Echo-73!';
const PROMPT = 'login email';

async function zincbank({ login = 200, balanceCents = 50_000 } = {}) {
  return mockServer((r) => {
    if (r.method === 'POST' && r.url === '/api/auth/login') {
      return login === 200
        ? { status: 200, json: { ok: true }, headers: { 'set-cookie': 'zb_session=abc; Path=/; HttpOnly' } }
        : { status: login, json: { ok: false, error: { code: 'INVALID_CREDENTIALS' } } };
    }
    if (r.method === 'GET' && r.url === '/api/accounts') {
      return { status: 200, json: { ok: true, data: { accounts: [{ type: 'checking', balanceCents, balance: `$${(balanceCents / 100).toFixed(2)}` }] } } };
    }
    return { status: 404, json: {} };
  });
}

const interactive = (steps, cwd, baseUrl) => ptyRun(steps, process.execPath, [SETUP], { cwd, env: cleanEnv({ BASE_URL: baseUrl }), timeout: 15 });
const pasteBoth = [{ wait: PROMPT, timeout: 10 }, { send: `${EMAIL}\n${PASSWORD}\n` }];
const envFile = (dir) => (existsSync(join(dir, '.env')) ? readFileSync(join(dir, '.env'), 'utf8') : '');

test('email and password pasted in ONE chunk: the password never reaches the screen', async (t) => {
  const srv = await zincbank();
  t.after(() => srv.close());
  const dir = tempDir('setup-paste');
  const r = await interactive(pasteBoth, dir, srv.url);
  assert.equal(r.output.includes(PASSWORD), false, 'password was echoed to the terminal');
  assert.equal(r.exit, 0, r.output);
  assert.ok(envFile(dir).includes(`ZB_FUNDER_PASSWORD=${PASSWORD}`), '.env must hold the password');
});

test('a garbled email is re-asked before any request is made', async (t) => {
  const srv = await zincbank();
  t.after(() => srv.close());
  const dir = tempDir('setup-garbled');
  const r = await interactive([
    { wait: PROMPT, timeout: 10 }, { send: 'not-an-email\n' },
    { wait: PROMPT, timeout: 6 }, { send: `${EMAIL}\n` },
    { wait: 'password', timeout: 6 }, { send: `${PASSWORD}\n` },
  ], dir, srv.url);
  assert.equal(srv.requests.some((q) => q.body.includes('not-an-email')), false, 'the garbled email reached the network');
  assert.ok((r.output.match(new RegExp(PROMPT, 'g')) ?? []).length >= 2, 'expected the email prompt again');
  assert.equal(r.exit, 0, r.output);
});

test('exit codes: 401 -> 2, unfunded -> 3, ZincBank unreachable -> 4', async (t) => {
  for (const [opts, code] of [[{ login: 401 }, 2], [{ balanceCents: 5_000 }, 3], [null, 4]]) {
    const srv = opts ? await zincbank(opts) : null;
    if (srv) t.after(() => srv.close());
    const dir = tempDir('setup-exit');
    const r = await interactive(pasteBoth, dir, srv?.url ?? DEAD_URL);
    assert.equal(r.exit, code, `expected exit ${code}:\n${r.output}`);
    assert.equal(r.output.includes(PASSWORD), false);
    assert.equal(envFile(dir), '', 'nothing may be saved on failure');
  }
});

test('a non-terminal stdin is refused with exit 4 and no request', async (t) => {
  const srv = await zincbank();
  t.after(() => srv.close());
  const r = await runNode(SETUP, [], { cwd: tempDir('setup-pipe'), env: cleanEnv({ BASE_URL: srv.url }), input: `${EMAIL}\n${PASSWORD}\n`, timeout: 15_000 });
  assert.equal(r.code, 4, r.out);
  assert.equal(srv.requests.length, 0);
  assert.equal(r.out.includes(PASSWORD), false);
});

test('--check verifies the saved login, prints only a masked email, and uses the same exit codes', async (t) => {
  const cases = [[{}, 0], [{ login: 401 }, 2], [{ balanceCents: 5_000 }, 3], [null, 4]];
  for (const [opts, code] of cases) {
    const srv = opts ? await zincbank(opts) : null;
    if (srv) t.after(() => srv.close());
    const dir = tempDir('setup-check');
    writeFileSync(join(dir, '.env'), `ZB_FUNDER_EMAIL=${EMAIL}\nZB_FUNDER_PASSWORD=${PASSWORD}\n`);
    const r = await run(process.execPath, [SETUP, '--check'], { cwd: dir, env: cleanEnv({ BASE_URL: srv?.url ?? DEAD_URL }), timeout: 15_000 });
    assert.equal(r.code, code, `expected exit ${code}:\n${r.out}`);
    assert.ok(r.out.includes('z***.***.**12@zinc.test'), `masked email missing:\n${r.out}`);
    assert.equal(r.out.includes(PASSWORD), false, 'password printed');
    assert.equal(r.out.includes(EMAIL), false, 'full email printed');
  }
  const bad = tempDir('setup-check-bad');
  writeFileSync(join(bad, '.env'), `ZB_FUNDER_EMAIL=someone@gmail.com\nZB_FUNDER_PASSWORD=${PASSWORD}\n`);
  assert.equal((await run(process.execPath, [SETUP, '--check'], { cwd: bad, env: cleanEnv() })).code, 2, 'a non-lab email in .env is exit 2');
  assert.equal((await run(process.execPath, [SETUP, '--check'], { cwd: tempDir('setup-check-none'), env: cleanEnv() })).code, 4, 'no saved login is exit 4');
});

test('negative control: typing normally saves .env with mode 600', async (t) => {
  const srv = await zincbank();
  t.after(() => srv.close());
  const dir = tempDir('setup-typed');
  const typed = (text) => [...text].flatMap((ch) => [{ send: ch }, { sleep: 0.01 }]);
  const r = await interactive([
    { wait: PROMPT, timeout: 10 }, ...typed(EMAIL), { send: '\r' },
    { wait: 'password', timeout: 6 }, ...typed(PASSWORD), { send: '\r' },
  ], dir, srv.url);
  assert.equal(r.exit, 0, r.output);
  assert.equal(r.output.includes(PASSWORD), false);
  assert.equal(statSync(join(dir, '.env')).mode & 0o777, 0o600);
  const saved = envFile(dir);
  for (const line of [`BASE_URL=${srv.url}`, `ZB_FUNDER_EMAIL=${EMAIL}`, `ZB_FUNDER_PASSWORD=${PASSWORD}`]) assert.ok(saved.includes(line), `.env missing ${line.split('=')[0]}`);
});
