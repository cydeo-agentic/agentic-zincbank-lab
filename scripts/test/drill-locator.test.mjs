// P0-7 (L07, S7): after `npm run drill` the spec gate stops the run on the stale test ID before Playwright starts.
// failures.md used to keep saying "Every test passed", and test-healer heals only `Kind: locator` failures.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { contractCatalog } from '../lib/pipeline.mjs';
import { cleanEnv, fakeHomes, fakePlaywright, labCopy, pwReport, runNode } from './helpers/lab.mjs';

const TITLE = 'L02-01 Empty sign-in rejected with deterministic error (AUTH-1)';
const SPEC_PATH = join('tests', 'lab', 'L02', 'login-gate.spec.ts');
const SPEC = `import { expect, open, test } from '../../../fixtures';

test('${TITLE}', async ({ page }) => {
  await open(page, '/login');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-error')).toHaveText('Enter your email and password.');
});
`;
const plain = (md) => md.replace(/\*\*/g, '');

function drillLab(spec = SPEC) {
  const lab = labCopy('drill');
  mkdirSync(join(lab, 'tests', 'lab', 'L02'), { recursive: true });
  writeFileSync(join(lab, SPEC_PATH), spec);
  const { real } = fakeHomes();
  const bin = fakePlaywright(lab);
  const report = join(lab, 'report.json');
  writeFileSync(report, JSON.stringify(pwReport([{ title: TITLE, file: 'lab/L02/login-gate.spec.ts', line: 3, status: 'passed' }])));
  const env = cleanEnv({ HOME: real, PATH: `${bin}:${process.env.PATH}`, FAKE_PW_REPORT: report });
  const node = (script, args = []) => runNode(join('scripts', script), args, { cwd: lab, env });
  const read = (p) => (existsSync(join(lab, p)) ? readFileSync(join(lab, p), 'utf8') : null);
  return { lab, node, read };
}

test('drill -> spec: the gate stop is written to failures.md as Kind: locator, then a healed spec passes heal:check', async () => {
  const s = drillLab();
  assert.equal((await s.node('spec.mjs', ['L02'])).code, 0, 'the clean spec must pass first');
  const drill = await s.node('drill.mjs');
  assert.match(drill.stdout, /now looks for "login-signin-button" instead of "login-submit"/, drill.out);

  const stopped = await s.node('spec.mjs', ['L02']);
  assert.equal(stopped.code, 1, 'the gate must still stop the run');
  const md = s.read('artifacts/failures.md');
  assert.match(plain(md), /^- Kind: locator\b/m, `failures.md:\n${md}`);
  assert.doesNotMatch(md, /Every test passed/);
  assert.match(md, new RegExp(`^## ${TITLE.replace(/[()]/g, '\\$&')}$`, 'm'), 'names the test');
  assert.match(md, /^- File: tests\/lab\/L02\/login-gate\.spec\.ts:5$/m, 'names file:line of the stale ID');
  assert.match(md, /`login-signin-button`/, 'names the stale ID');
  const closest = md.match(/^- Closest contract IDs: (.+)$/m)?.[1] ?? '';
  const ids = [...closest.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const catalog = contractCatalog(join(s.lab, '.cydeo', 'contract.md'));
  assert.ok(ids.length > 0 && ids.every((id) => catalog.staticIds.has(id)), `closest IDs must be real contract IDs: ${closest}`);
  assert.ok(ids.some((id) => id.startsWith('login-')), `closest IDs should come from the login area: ${closest}`);

  // test-healer's repair: swap the stale ID back to the contract ID and change nothing else.
  writeFileSync(join(s.lab, SPEC_PATH), s.read(SPEC_PATH).replaceAll('login-signin-button', 'login-submit'));
  const heal = await s.node('heal-check.mjs');
  assert.equal(heal.code, 0, heal.out);
  assert.match(heal.stdout, /Gate passed\./);
});

test('a gate stop for other reasons is not labelled a locator failure', async () => {
  const s = drillLab(SPEC.replace("await open(page, '/login');", "await open(page, '/login');\n  await page.waitForTimeout(500);"));
  const r = await s.node('spec.mjs', ['L02']);
  assert.equal(r.code, 1);
  assert.equal(s.read('artifacts/failures.md'), null, 'no locator triage for a fixed-wait gate stop');
});

test('negative control: a clean spec run has no Kind: line', async () => {
  const s = drillLab();
  assert.equal((await s.node('spec.mjs', ['L02'])).code, 0);
  const md = s.read('artifacts/failures.md');
  assert.match(md, /Every test passed\./);
  assert.doesNotMatch(md, /Kind:/);
});

// Review fix F3: the stale ID belongs to the test(...) block that contains it; outside any test it is "near <file:line>".
const HELPER_SPEC = `import { expect, open, test } from '../../../fixtures';

test('L02-01 first', async ({ page }) => {
  await open(page, '/login');
  await expect(page.getByTestId('login-error')).toHaveCount(0);
});

async function submit(page) {
  await page.getByTestId('login-signin-button').click();
}

test('L02-02 second', async ({ page }) => {
  await open(page, '/login');
  await submit(page);
  await expect(page.getByTestId('login-signin-button')).toBeVisible();
});
`;

test('a stale ID in a helper between two tests is reported near its line, not under the test above it', async () => {
  const s = drillLab(HELPER_SPEC);
  assert.equal((await s.node('spec.mjs', ['L02'])).code, 1);
  const md = s.read('artifacts/failures.md');
  assert.match(md, /^## .*near tests\/lab\/L02\/login-gate\.spec\.ts:9\b/m, md);
  assert.doesNotMatch(md, /^## L02-01 first$/m, 'the helper line was blamed on the test above it');
  assert.match(md, /^## L02-02 second$/m, 'the use inside the second test is attributed to it');
  assert.match(md, /^- File: tests\/lab\/L02\/login-gate\.spec\.ts:15$/m);
});
