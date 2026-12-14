// P0-6 (contract A2): check:lab also writes artifacts/check-lab/<LAB>[-core].best.json, which a later failing run
// (expired login, network down, a re-run of the live smoke) never downgrades once the lab has passed.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { REPO, cleanEnv, runNode, tempDir } from './helpers/lab.mjs';

const CHECK = join(REPO, 'scripts', 'check-lab.mjs');

function l00Sandbox() {
  const dir = tempDir('receipts');
  mkdirSync(join(dir, 'artifacts'), { recursive: true });
  const doctor = (verdict) => writeFileSync(join(dir, 'artifacts', 'doctor.json'), JSON.stringify({ verdict, fails: verdict === 'PASS' ? 0 : 2, warns: 0, target: 'x' }));
  const check = (...args) => runNode(CHECK, ['L00', ...args], { cwd: dir, env: cleanEnv() });
  const receipt = (name) => { const p = join(dir, 'artifacts', 'check-lab', name); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; };
  return { dir, doctor, check, receipt };
}
const BEST_KEYS = ['lab', 'core', 'passed', 'total', 'failed', 'at', 'firstPassAt', 'lastRunAt', 'lastRunPassed'];

test('first run writes the receipt and a consistent best file', async () => {
  const s = l00Sandbox();
  s.doctor('PASS');
  assert.equal((await s.check()).code, 0);
  const last = s.receipt('L00.json');
  const best = s.receipt('L00.best.json');
  assert.ok(best, 'L00.best.json not written');
  assert.deepEqual(Object.keys(best), BEST_KEYS);
  for (const k of ['lab', 'core', 'passed', 'total', 'failed', 'at']) assert.deepEqual(best[k], last[k], k);
  assert.equal(best.firstPassAt, last.at);
  assert.equal(best.lastRunAt, last.at);
  assert.equal(best.lastRunPassed, true);
});

test('pass then fail: best stays passed; only lastRunAt and lastRunPassed move', async () => {
  const s = l00Sandbox();
  s.doctor('PASS');
  await s.check();
  const passedBest = s.receipt('L00.best.json');
  s.doctor('FAIL');
  assert.equal((await s.check()).code, 1);
  const last = s.receipt('L00.json');
  const best = s.receipt('L00.best.json');
  assert.equal(last.passed, false);
  assert.equal(best.passed, true);
  assert.deepEqual(best.failed, []);
  for (const k of ['total', 'at', 'firstPassAt']) assert.deepEqual(best[k], passedBest[k], k);
  assert.equal(best.lastRunAt, last.at);
  assert.equal(best.lastRunPassed, false);
});

test('fail first, then pass: firstPassAt is the passing run; --core has its own best file', async () => {
  const s = l00Sandbox();
  s.doctor('FAIL');
  await s.check();
  assert.equal(s.receipt('L00.best.json').passed, false);
  assert.equal(s.receipt('L00.best.json').firstPassAt, null);
  s.doctor('PASS');
  await s.check();
  const best = s.receipt('L00.best.json');
  assert.equal(best.passed, true);
  assert.equal(best.firstPassAt, s.receipt('L00.json').at);
  await s.check('--core');
  assert.equal(s.receipt('L00-core.best.json')?.core, true);
});

test('an unreadable best file is rebuilt from the current run', async () => {
  const s = l00Sandbox();
  mkdirSync(join(s.dir, 'artifacts', 'check-lab'), { recursive: true });
  writeFileSync(join(s.dir, 'artifacts', 'check-lab', 'L00.best.json'), '{ not json');
  s.doctor('FAIL');
  await s.check();
  assert.equal(s.receipt('L00.best.json').passed, false);
});

test('negative control: <LAB>.json keeps its shape and always reflects the latest run', async () => {
  const s = l00Sandbox();
  s.doctor('PASS');
  await s.check();
  s.doctor('FAIL');
  await s.check();
  const last = s.receipt('L00.json');
  assert.deepEqual(Object.keys(last), ['lab', 'core', 'passed', 'total', 'failed', 'at']);
  assert.equal(last.passed, false);
  assert.ok(last.failed.length > 0);
});

// Review fix A: students who passed before best.json existed have only <LAB>.json. A failing re-run must not lose that pass.
test('a pass from before the update (old <LAB>.json, no best file) survives a failing re-run', async () => {
  const s = l00Sandbox();
  mkdirSync(join(s.dir, 'artifacts', 'check-lab'), { recursive: true });
  const old = { lab: 'L00', core: false, passed: true, total: 2, failed: [], at: '2026-12-10T15:00:00.000Z' };
  writeFileSync(join(s.dir, 'artifacts', 'check-lab', 'L00.json'), JSON.stringify(old));
  s.doctor('FAIL');
  assert.equal((await s.check()).code, 1);
  const best = s.receipt('L00.best.json');
  assert.equal(best.passed, true, 'the earlier pass was lost');
  assert.equal(best.firstPassAt, old.at);
  assert.equal(best.at, old.at);
  assert.equal(best.total, old.total);
  assert.equal(best.lastRunPassed, false);
  assert.equal(s.receipt('L00.json').passed, false, '<LAB>.json still shows the latest run');
});

test('control: no old receipt (or an old failing one) and a failing run -> best.passed false', async () => {
  const s = l00Sandbox();
  s.doctor('FAIL');
  await s.check();
  assert.equal(s.receipt('L00.best.json').passed, false);
  const t = l00Sandbox();
  mkdirSync(join(t.dir, 'artifacts', 'check-lab'), { recursive: true });
  writeFileSync(join(t.dir, 'artifacts', 'check-lab', 'L00.json'), JSON.stringify({ lab: 'L00', core: false, passed: false, total: 2, failed: ['x'], at: '2026-12-10T15:00:00.000Z' }));
  t.doctor('FAIL');
  await t.check();
  assert.equal(t.receipt('L00.best.json').passed, false);
  assert.equal(t.receipt('L00.best.json').firstPassAt, null);
});
