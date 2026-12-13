// P0-5: spec.mjs promised failures are never overwritten, but every run rewrote artifacts/failures.md, so a green
// re-run erased the triage the failure-investigator (L06) reads. A green run now moves it to failures.prev.md.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { cleanEnv, fakeHomes, fakePlaywright, labCopy, pwReport, runNode } from './helpers/lab.mjs';

const TITLE = 'L02-01 Empty sign-in rejected with deterministic error (AUTH-1)';
const SPEC = `import { expect, open, test } from '../../../fixtures';

test('${TITLE}', async ({ page }) => {
  await open(page, '/login');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-error')).toHaveText('Enter your email and password.');
});
`;
const RED_ERROR = [
  'Error: expect(locator).toHaveText(expected) failed',
  '',
  'Locator: getByTestId(\'login-error\')',
  'Expected: "Enter your email and password."',
  'Received: "Something went wrong."',
].join('\n');

function specLab() {
  const lab = labCopy('spec-failures');
  mkdirSync(join(lab, 'tests', 'lab', 'L02'), { recursive: true });
  writeFileSync(join(lab, 'tests', 'lab', 'L02', 'login-gate.spec.ts'), SPEC);
  const { real } = fakeHomes();
  const bin = fakePlaywright(lab);
  const spec = (status) => {
    const report = join(lab, `report-${status}.json`);
    writeFileSync(report, JSON.stringify(pwReport([{ title: TITLE, file: 'lab/L02/login-gate.spec.ts', line: 3, status, error: status === 'passed' ? '' : RED_ERROR }])));
    return runNode('scripts/spec.mjs', ['L02'], { cwd: lab, env: cleanEnv({ HOME: real, PATH: `${bin}:${process.env.PATH}`, FAKE_PW_REPORT: report, FAKE_PW_EXIT: status === 'passed' ? '0' : '1' }) });
  };
  const read = (p) => (existsSync(join(lab, p)) ? readFileSync(join(lab, p), 'utf8') : null);
  return { lab, real, spec, read };
}

test('red then green: the triage survives in failures.prev.md and failures.md points to it', async () => {
  const s = specLab();
  await s.spec('failed');
  const red = s.read('artifacts/failures.md');
  assert.match(red, /- Kind: \*\*assertion\*\*/);
  await s.spec('passed');
  const green = s.read('artifacts/failures.md');
  assert.match(green, /Every test passed\./);
  assert.equal(s.read('artifacts/failures.prev.md'), red, 'the red triage must be kept byte for byte');
  assert.match(green, /artifacts\/failures\.prev\.md/, 'the green file must point to the kept triage');
  assert.doesNotMatch(green, /Kind:/, 'the pointer line must not look like a failure');
});

test('red then green twice: the kept triage is still the red run', async () => {
  const s = specLab();
  await s.spec('failed');
  const red = s.read('artifacts/failures.md');
  await s.spec('passed');
  await s.spec('passed');
  assert.equal(s.read('artifacts/failures.prev.md'), red);
  assert.match(s.read('artifacts/failures.md'), /artifacts\/failures\.prev\.md/);
});

test('red then green does not break the L06 --core bug check (runs.log keeps the assertion failure)', async () => {
  const s = specLab();
  await s.spec('failed');
  await s.spec('passed');
  const r = await runNode('scripts/check-lab.mjs', ['L06', '--core'], { cwd: s.lab, env: cleanEnv({ HOME: s.real }) });
  assert.match(r.stdout, /^PASS {2}at least 1 real ZincBank product bug caught \(Kind: assertion\)/m, r.stdout);
});

test('negative control: a green-only run still writes "Every test passed" and keeps nothing', async () => {
  const s = specLab();
  await s.spec('passed');
  assert.match(s.read('artifacts/failures.md'), /Every test passed\./);
  assert.doesNotMatch(s.read('artifacts/failures.md'), /failures\.prev\.md|Kind:/);
  assert.equal(s.read('artifacts/failures.prev.md'), null);
});
