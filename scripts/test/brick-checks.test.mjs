// `npm run check:brick -- <ID>` must agree with the lesson: a student who did what the lesson says passes, and a student
// who did nothing fails. Each test has at least one case that must fail, and names the line it must fail on.
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { ALL_BRICK_IDS } from '../check-brick.mjs';
import { brick, cleanEnv, fakeBin, fakeHomes, labCopy, run, runNode, tempDir } from './helpers/lab.mjs';

const write = (dir, file, text) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
};

async function git(dir, ...args) {
  const identity = ['-c', 'user.name=Student', '-c', 'user.email=student@example.invalid', '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false'];
  const r = await run('git', [...identity, ...args], { cwd: dir, env: cleanEnv() });
  assert.equal(r.code, 0, `git ${args.join(' ')}: ${r.out}`);
  return r.stdout.trim();
}

test('there is one checker for each of the 90 bricks', () => {
  const count = (tier) => ALL_BRICK_IDS.filter((id) => id.startsWith(tier)).length;
  assert.deepEqual({ T1: count('T1-'), T2: count('T2-'), T3: count('T3-'), OPT: count('OPT-') }, { T1: 26, T2: 25, T3: 31, OPT: 8 });
  assert.equal(ALL_BRICK_IDS.length, 90);
});

// --- Tier 1 ---------------------------------------------------------------------------------------------------------

test('T1-10 is about Markdown only: a heading and a list in notes.md', async () => {
  const dir = labCopy('t1-10');
  assert.match((await brick(dir, 'T1-10')).join('\n'), /^notes\.md/);
  write(dir, 'notes.md', '# My notes\n\nNo list yet.\n');
  assert.match((await brick(dir, 'T1-10')).join('\n'), /^notes\.md/);
  write(dir, 'notes.md', '# My notes\n\n- ZincBank is a practice bank.\n');
  assert.deepEqual(await brick(dir, 'T1-10'), []);
});

test('T1-11 is about JSON only: practice.json, broken by a trailing comma and fixed again', async () => {
  const dir = labCopy('t1-11');
  assert.match((await brick(dir, 'T1-11')).join('\n'), /^practice\.json/);
  write(dir, 'practice.json', '{\n  "bank": "ZincBank",\n  "pretend": true,\n}\n');
  assert.match((await brick(dir, 'T1-11')).join('\n'), /^practice\.json/);
  write(dir, 'practice.json', '{\n  "bank": "ZincBank",\n  "pretend": true\n}\n');
  assert.deepEqual(await brick(dir, 'T1-11'), []);
});

test('T1-14 checks the .env file it creates: ignored by Git, not tracked, readable only by its owner', async () => {
  const dir = labCopy('t1-14');
  const { real } = fakeHomes();
  write(real, '.cydeo/config.json', JSON.stringify({ token: 'test-token-not-real' }));
  const env = () => cleanEnv({ HOME: real, CYDEO_REAL_HOME: real });
  await git(dir, 'init', '-q');
  write(dir, '.gitignore', 'node_modules\n.env\n');
  write(dir, '.env', 'ZB_FUNDER_EMAIL=zinc.test.ab12@zinc.test\nZB_FUNDER_PASSWORD=not-a-real-password\n');
  chmodSync(join(dir, '.env'), 0o600);
  assert.deepEqual(await brick(dir, 'T1-14', env()), []);

  chmodSync(join(dir, '.env'), 0o644);
  assert.match((await brick(dir, 'T1-14', env())).join('\n'), /^\.env permissions locked to 0600/);
  chmodSync(join(dir, '.env'), 0o600);

  write(dir, '.gitignore', 'node_modules\n');
  assert.match((await brick(dir, 'T1-14', env())).join('\n'), /^\.gitignore excludes \.env/);
  await git(dir, 'add', '-f', '.env');
  assert.match((await brick(dir, 'T1-14', env())).join('\n'), /\.env is NOT tracked in Git/);
});

test('T1-16, T1-17 and T1-26: one file goes from a save point, to a branch on GitHub, to a merged pull request', async () => {
  const dir = labCopy('t1-git');
  const origin = join(tempDir('origin'), 'student-lab.git');
  await git(dir, 'init', '-q');
  await git(dir, 'init', '-q', '--bare', origin);
  await git(dir, 'config', 'user.name', 'Student');
  await git(dir, 'config', 'user.email', 'student@example.invalid');
  await git(dir, 'add', 'package.json', 'PRD.md');
  await git(dir, 'commit', '-qm', 'Initial commit');
  await git(dir, 'remote', 'add', 'origin', origin);
  await git(dir, 'push', '-q', '-u', 'origin', 'main');

  // The first commit and the remote come with the repo, so on their own they prove nothing about the student.
  assert.match((await brick(dir, 'T1-16')).join('\n'), /^notes\.md is saved in a commit/);
  write(dir, 'notes.md', '# My notes\n\n- First note.\n');
  assert.match((await brick(dir, 'T1-16')).join('\n'), /^notes\.md is saved in a commit .*git add notes\.md/);
  await git(dir, 'add', 'notes.md');
  await git(dir, 'commit', '-qm', 'Add my notes');
  assert.deepEqual(await brick(dir, 'T1-16'), []);
  write(dir, 'notes.md', 'oops\n');
  assert.match((await brick(dir, 'T1-16')).join('\n'), /^notes\.md matches its last save point .*git restore notes\.md/);
  await git(dir, 'restore', 'notes.md');
  assert.deepEqual(await brick(dir, 'T1-16'), []);

  assert.match((await brick(dir, 'T1-17')).join('\n'), /^A branch other than main is on GitHub/);
  await git(dir, 'checkout', '-q', '-b', 'more-notes');
  write(dir, 'notes.md', '# My notes\n\n- First note.\n- Second note.\n');
  await git(dir, 'commit', '-qam', 'Add a second note');
  assert.match((await brick(dir, 'T1-17')).join('\n'), /^A branch other than main is on GitHub/);
  await git(dir, 'push', '-q', '-u', 'origin', 'more-notes');
  assert.deepEqual(await brick(dir, 'T1-17'), []);

  assert.match((await brick(dir, 'T1-26')).join('\n'), /^A merged pull request is in main .*git pull/);
  await git(dir, 'checkout', '-q', 'main');
  await git(dir, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #1 from student/more-notes', 'more-notes');
  assert.deepEqual(await brick(dir, 'T1-26'), []);
});

test('T1-26: a squash merge counts, and a plain commit on main does not', async () => {
  const repo = async (subject) => {
    const dir = labCopy('t1-26');
    await git(dir, 'init', '-q');
    write(dir, 'notes.md', '# My notes\n\n- First note.\n');
    await git(dir, 'add', 'notes.md');
    await git(dir, 'commit', '-qm', subject);
    return dir;
  };
  assert.deepEqual(await brick(await repo('Add a second note (#1)'), 'T1-26'), []);
  assert.match((await brick(await repo('Add a second note'), 'T1-26')).join('\n'), /^A merged pull request is in main/);
});

test('T1-21 takes the two lists the lesson asks for, and names an invented ID', async () => {
  const dir = labCopy('t1-21');
  assert.match((await brick(dir, 'T1-21')).join('\n'), /^blind\.md/);
  write(dir, 'blind.md', '# Blind guess\n\n- `email-input`\n- `password-input`\n- `submit-button`\n- `error-text`\n- `apply-link`\n');
  write(dir, 'grounded.md', '# From the contract\n\n- login-email-input\n- login-password-input\n- login-submit\n- login-error\n- login-apply-link\n');
  assert.deepEqual(await brick(dir, 'T1-21'), []);
  write(dir, 'grounded.md', '- `login-email-input`\n- `login-password-input`\n- `login-submit`\n- `login-button`\n');
  assert.match((await brick(dir, 'T1-21')).join('\n'), /^grounded\.md .*invented: login-button/);
});

test('T1-21 still takes the live-class files (a blind run and three grounded ideas)', async () => {
  const dir = labCopy('t1-21-live');
  write(dir, 'artifacts/L01/prediction.md', '- `email-input`\n- `password-input`\n- `submit-button`\n');
  const idea = (n) => `## Idea ${n}\nRule AUTH-1, \`login-submit\` then \`login-error\`.\n\n`;
  write(dir, 'artifacts/L01/test-ideas.md', idea(1) + idea(2) + idea(3));
  assert.deepEqual(await brick(dir, 'T1-21'), []);
  write(dir, 'artifacts/L01/test-ideas.md', idea(1) + idea(2));
  assert.notDeepEqual(await brick(dir, 'T1-21'), []);
});

// --- Tier 2 ---------------------------------------------------------------------------------------------------------

const CLEAN_CONTEXT = `# ZincBank team context

- System under test: https://zincbank.cydeo.io, a retail bank. Money is integer cents.
- Requirements live in PRD.md. Cite the rule ID, for example P2P-4 or XFER-1.
- Test IDs live in .cydeo/contract.md. Never guess one.
- The P2P daily send limit is $5,000.00 per customer (P2P-4).
`;

test('T2-03 and the Tier 2 checkpoint: a clean CONTEXT.md passes without the word Slack, and the stale limit fails', async () => {
  const dir = labCopy('t2-03');
  const bin = join(dir, 'fake-bin');
  fakeBin(bin, 'npm', ''); // the checkpoint's own npm runs are not under test here
  const tier2 = async () => {
    const r = await runNode('scripts/check-tier2.mjs', ['--no-sync'], { cwd: dir, env: cleanEnv({ PATH: `${bin}:${process.env.PATH}` }) });
    return r.stdout.split('\n').find((l) => /CONTEXT\.md/.test(l)) ?? r.out;
  };
  const stale = /states the stale \$2,500 limit/;

  write(dir, 'CONTEXT.md', CLEAN_CONTEXT);
  assert.deepEqual(await brick(dir, 'T2-03'), []);
  assert.match(await tier2(), /^PASS {2}/);

  write(dir, 'CONTEXT.md', `${CLEAN_CONTEXT}- A Slack message said $2,500. It is not in the PRD, so it is not a requirement.\n`);
  assert.deepEqual(await brick(dir, 'T2-03'), []);
  assert.match(await tier2(), /^PASS {2}/);

  for (const line of ['- The P2P daily limit is $2,500.\n', '- P2P daily limit: $2,500.00 (per Slack)\n', '- Daily send limit = 2500 dollars\n']) {
    write(dir, 'CONTEXT.md', CLEAN_CONTEXT + line);
    assert.match((await brick(dir, 'T2-03')).join('\n'), stale, line);
    assert.match(await tier2(), /^FAIL {2}.*states the stale \$2,500 limit/, line);
  }

  write(dir, 'CONTEXT.md', '# Too short\n');
  assert.match((await brick(dir, 'T2-03')).join('\n'), /^CONTEXT\.md is a short page/);
});

test('T2-22 is the Zod schema and T2-25 is the refusals: each passes on its own work only', async () => {
  const dir = labCopy('t2-22');
  const zod = "import { z } from 'zod';\nconst Reply = z.object({ ok: z.literal(true) });\n";
  write(dir, 'tests/api/transfers.spec.ts', zod);
  assert.deepEqual(await brick(dir, 'T2-22'), []);
  assert.match((await brick(dir, 'T2-25')).join('\n'), /^API specs assert at least 3 different refusal codes/);

  const refusals = (...codes) => codes.map((c) => `expect(body.error.code).toBe('${c}');\n`).join('');
  write(dir, 'tests/api/transfers.spec.ts', refusals('INVALID_AMOUNT', 'INSUFFICIENT_FUNDS', 'SAME_ACCOUNT_TRANSFER'));
  assert.deepEqual(await brick(dir, 'T2-25'), []);
  assert.match((await brick(dir, 'T2-22')).join('\n'), /Zod/);

  write(dir, 'tests/api/transfers.spec.ts', refusals('INVALID_AMOUNT', 'INSUFFICIENT_FUNDS', 'MADE_UP_CODE'));
  assert.match((await brick(dir, 'T2-25')).join('\n'), /^API specs assert at least 3 different refusal codes .*2 found/);
});

test('T2-23 wants the three idempotency tests on P2P send, where the live bank honours the key', async () => {
  const dir = labCopy('t2-23');
  const spec = (address) => `await page.request.post('${address}', { headers: { 'Idempotency-Key': key }, data });\nexpect(reused.status()).toBe(409);\n`;
  write(dir, 'tests/api/idempotency.spec.ts', spec('/api/transfers'));
  assert.match((await brick(dir, 'T2-23')).join('\n'), /\/api\/p2p\/transfers/);
  write(dir, 'tests/api/idempotency.spec.ts', spec('/api/p2p/transfers'));
  assert.deepEqual(await brick(dir, 'T2-23'), []);
});

// --- Tier 3 ---------------------------------------------------------------------------------------------------------

test('T3-14 is an honest red, and T3-31 is a planted bug that one test catches and then passes again', async () => {
  const dir = labCopy('t3-31');
  const runLine = (id, status, kind) => `${JSON.stringify({ at: '2026-12-01T10:00:00.000Z', tests: [{ id, title: `${id} title`, status, kind }] })}\n`;
  const green = (id) => runLine(id, 'passed', 'passed');
  const red = (id) => runLine(id, 'failed', 'assertion');

  write(dir, 'artifacts/runs.log', red('ZB-XFER-01'));
  assert.deepEqual(await brick(dir, 'T3-14'), []);
  assert.match((await brick(dir, 'T3-31')).join('\n'), /^One test went green, red, green/);

  write(dir, 'artifacts/runs.log', green('ZB-XFER-03') + red('ZB-XFER-01') + green('ZB-XFER-02'));
  assert.match((await brick(dir, 'T3-31')).join('\n'), /^One test went green, red, green/, 'three different tests are not one caught bug');

  write(dir, 'artifacts/runs.log', green('ZB-XFER-03') + runLine('ZB-XFER-03', 'failed', 'locator') + green('ZB-XFER-03'));
  assert.match((await brick(dir, 'T3-31')).join('\n'), /^One test went green, red, green/, 'a broken locator is not a caught bug');

  write(dir, 'artifacts/runs.log', green('ZB-XFER-03') + red('ZB-XFER-03') + green('ZB-XFER-03'));
  assert.deepEqual(await brick(dir, 'T3-31'), []);
});

test('the usage line names the real range of brick IDs', async () => {
  const r = await runNode('scripts/check-brick.mjs', ['T9-99'], { cwd: labCopy('usage') });
  assert.equal(r.code, 2);
  assert.match(r.stdout, /<T1-01\.\.T1-26\|T2-01\.\.T2-25\|T3-01\.\.T3-31\|OPT-01\.\.OPT-08>/);
  const labels = Object.values(JSON.parse(readFileSync(join(labCopy('labels'), '.cydeo', 'stages', 'manifest.json'), 'utf8')).stages).map((s) => s.label);
  assert.deepEqual(labels.map((l) => l.match(/T\d-\d\d\.\.T\d-\d\d/)?.[0]), ['T1-06..T1-26', 'T2-01..T2-25', 'T3-01..T3-31']);
});
