// P0-4 (contract A4): `npm run gate:prove` keeps the L02 proof that the gate blocked waitForTimeout.
// `npm run gate 2>&1 | tee artifacts/L02/gate-blocked.txt` rewrote the file on every run, so a clean re-run erased it.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { REPO, cleanEnv, runNode, tempDir, templateOnly } from './helpers/lab.mjs';

const SCRIPT = join(REPO, 'scripts', 'gate-prove.mjs');
const PROOF = join('artifacts', 'L02', 'gate-blocked.txt');

function sandbox() {
  const dir = tempDir('gate-prove');
  const gates = join(dir, 'gates');
  mkdirSync(gates);
  writeFileSync(join(gates, 'blocked.mjs'), "console.log('tests/lab/L02/login-gate.spec.ts\\n  6:3  error  Unexpected use of page.waitForTimeout()  playwright/no-wait-for-timeout\\n\\n1 problem');\nprocess.exit(1);\n");
  writeFileSync(join(gates, 'clean.mjs'), "console.log('gate: 0 problems');\n");
  writeFileSync(join(gates, 'other.mjs'), "console.error(\"tests/x.spec.ts\\n  2:7  error  'a' is assigned a value but never used  @typescript-eslint/no-unused-vars\");\nprocess.exit(1);\n");
  const prove = (gate) => runNode(SCRIPT, [], { cwd: dir, env: cleanEnv({ LAB_TEST_GATE_CMD: `"${process.execPath}" "${join(gates, `${gate}.mjs`)}"` }) });
  return { dir, prove, proof: join(dir, PROOF) };
}

test('package.json has gate:prove', () => {
  const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['gate:prove'], 'node scripts/gate-prove.mjs');
});

test('the L02 sheet uses gate:prove instead of tee', templateOnly, () => {
  const l02 = readFileSync(join(REPO, 'labs', 'L02-harness-and-gates.md'), 'utf8');
  assert.match(l02, /npm run gate:prove/);
  assert.doesNotMatch(l02, /\|\s*tee\s+artifacts\/L02\/gate-blocked\.txt/);
});

test('a blocked run writes the proof; a later clean run keeps it', async () => {
  const s = sandbox();
  const first = await s.prove('blocked');
  assert.equal(first.code, 0, first.out);
  const saved = readFileSync(s.proof, 'utf8');
  assert.match(saved, /no-wait-for-timeout/);
  const second = await s.prove('clean');
  assert.equal(second.code, 0, second.out);
  assert.equal(readFileSync(s.proof, 'utf8'), saved, 'a clean run must not replace the proof');
});

test('a first run that passes, or fails on another rule, writes nothing and exits 1 with one reason line', async () => {
  for (const gate of ['clean', 'other']) {
    const s = sandbox();
    const r = await s.prove(gate);
    assert.equal(r.code, 1, r.out);
    assert.equal(existsSync(s.proof), false, `${gate}: no proof may be written`);
    assert.match(r.stdout.trim().split('\n').at(-1), /^NO PROOF: /);
  }
});

test('an old file without the rule (a clean tee capture) is replaced by a real blocked run', async () => {
  const s = sandbox();
  mkdirSync(join(s.dir, 'artifacts', 'L02'), { recursive: true });
  writeFileSync(s.proof, 'gate: 0 problems\n');
  const r = await s.prove('blocked');
  assert.equal(r.code, 0, r.out);
  assert.match(readFileSync(s.proof, 'utf8'), /no-wait-for-timeout/);
});

test('negative control: an existing valid proof is never replaced', async () => {
  const s = sandbox();
  mkdirSync(join(s.dir, 'artifacts', 'L02'), { recursive: true });
  const mine = 'my original capture: playwright/no-wait-for-timeout\n';
  writeFileSync(s.proof, mine);
  for (const gate of ['clean', 'other', 'blocked']) {
    await s.prove(gate);
    assert.equal(readFileSync(s.proof, 'utf8'), mine, `${gate} run replaced the proof`);
  }
});

// Review fix F1: gate:prove accepts the same proof pattern check:lab L02 does (/no-wait-for-timeout|waitForTimeout/).
test('a capture that names waitForTimeout (which check:lab accepts) counts as a proof, kept or written', async () => {
  const kept = sandbox();
  mkdirSync(join(kept.dir, 'artifacts', 'L02'), { recursive: true });
  const mine = 'tests/x.spec.ts  6:3  error  Unexpected use of page.waitForTimeout()\n';
  writeFileSync(kept.proof, mine);
  const r1 = await kept.prove('clean');
  assert.equal(r1.code, 0, r1.out);
  assert.equal(readFileSync(kept.proof, 'utf8'), mine);
  const fresh = sandbox();
  writeFileSync(join(fresh.dir, 'gates', 'mentions.mjs'), "console.log('6:3  error  Unexpected use of page.waitForTimeout()');\nprocess.exit(1);\n");
  const r2 = await fresh.prove('mentions');
  assert.equal(r2.code, 0, r2.out);
  assert.match(readFileSync(fresh.proof, 'utf8'), /waitForTimeout/);
});
