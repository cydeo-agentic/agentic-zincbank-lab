// The test harness itself: isolation guarantees every other script test relies on.
import assert from 'node:assert/strict';
import { existsSync, lstatSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DEAD_URL, cleanEnv, labCopy, mockServer, ptyRun, run } from './helpers/lab.mjs';

test('child env never carries the real HOME and points every URL at 127.0.0.1', () => {
  const env = cleanEnv();
  for (const real of [homedir(), userInfo().homedir]) {
    assert.notEqual(env.HOME, real);
    assert.notEqual(env.CYDEO_REAL_HOME, real);
  }
  assert.equal(env.BASE_URL, DEAD_URL);
  assert.equal(env.ZINCTM_URL, DEAD_URL);
  assert.equal(cleanEnv({ BASE_URL: undefined }).BASE_URL, undefined);
});

test('labCopy makes an isolated lab with node_modules linked', () => {
  const dir = labCopy();
  assert.ok(existsSync(join(dir, 'scripts', 'spec.mjs')));
  assert.ok(existsSync(join(dir, 'cases')));
  assert.ok(lstatSync(join(dir, 'node_modules')).isSymbolicLink());
});

test('mock server answers locally and records requests', async (t) => {
  const srv = await mockServer((r) => ({ status: 200, json: { path: r.url } }));
  t.after(() => srv.close());
  const r = await run(process.execPath, ['-e', `fetch(${JSON.stringify(`${srv.url}/ping`)}).then((x) => x.json()).then((j) => console.log(j.path))`]);
  assert.equal(r.stdout.trim(), '/ping');
  assert.equal(srv.requests.length, 1);
});

test('pty helper drives a terminal program', async () => {
  const r = await ptyRun([{ wait: 'ready' }], process.execPath, ['-e', "console.log('ready', process.stdin.isTTY)"], { timeout: 15 });
  assert.equal(r.exit, 0, r.helperError);
  assert.match(r.output, /ready true/);
});
