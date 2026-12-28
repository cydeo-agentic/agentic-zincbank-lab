// A lab check is worth something only if it fails until the student has done the work. These labs used to pass on an
// untouched copy. Each test shows the check red before the work, and green after exactly what the lesson asks for.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { ALL_BRICK_IDS } from '../check-brick.mjs';
import { initTier1, unlockTier2, unlockTier3 } from '../stage.mjs';
import { REPO, brick, cleanEnv, fakeBin, fakeHomes, fakePlaywright, labCopy, run, tempDir, templateOnly } from './helpers/lab.mjs';

const read = (dir, file) => readFileSync(join(dir, file), 'utf8');
const write = (dir, file, text) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
};
const failsOn = async (promise, pattern, why) => assert.match((await promise).join('\n'), pattern, why);

/** Tier N of a student's own repo, exactly as it is handed over. */
function studentRepo(tier) {
  const dir = tempDir(`untouched-t${tier}`);
  initTier1({ dir, sourceRoot: REPO, linkNodeModules: true });
  if (tier > 1) unlockTier2({ dir, sourceRoot: dir });
  if (tier > 2) unlockTier3({ dir, sourceRoot: dir });
  return dir;
}

/** Commands the checks start (npm, npx, tty, gh) replaced by stand-ins in front of PATH. */
const withBin = (bin, extra = {}) => cleanEnv({ PATH: `${bin}:${process.env.PATH}`, ...extra });

/** Agent recordings as the runtime writes them. Returns the env that points the checks at them. */
function recordings(dir, { calls = [], subagent = null }) {
  const cwd = realpathSync(dir);
  const projects = tempDir('projects');
  const base = join(projects, cwd.replace(/[\\/:]/g, '-'));
  const at = '2026-12-28T15:00:00.000Z';
  const lines = (list) => list.flatMap((c, i) => [
    { type: 'assistant', cwd, timestamp: at, message: { parts: [{ functionCall: { id: `c${i}`, name: c.name, args: c.args } }] } },
    { type: 'tool_result', cwd, timestamp: at, toolCallResult: { callId: `c${i}`, status: c.status, errorType: c.errorType } },
  ]).map((r) => JSON.stringify(r)).join('\n');
  write(base, 'chats/s1.jsonl', `${JSON.stringify({ type: 'user', cwd, timestamp: at, message: { parts: [{ text: 'go' }] } })}\n${lines(calls)}\n`);
  if (subagent) {
    write(base, 'subagents/s1/agent-1.jsonl', `${JSON.stringify({ type: 'user', cwd, timestamp: at, message: { parts: [{ text: subagent.task }] } })}\n`);
    write(base, 'subagents/s1/agent-1.meta.json', JSON.stringify({ subagentName: subagent.name }));
  }
  return cleanEnv({ CYDEO_QWEN_PROJECTS: projects });
}

test('no lab passes on an untouched copy, even when every command the check starts is green', templateOnly, async () => {
  const repos = { 1: studentRepo(1), 2: studentRepo(2), 3: studentRepo(3) };
  const bins = Object.fromEntries(Object.entries(repos).map(([tier, dir]) => [tier, fakePlaywright(dir)]));
  // Green for every command, except the one that is itself the judge of the student's hand-over note (T2-04).
  for (const bin of Object.values(bins)) fakeBin(bin, 'npm', "process.exit(process.argv.includes('check:handover') ? 1 : 0);");
  const queue = ALL_BRICK_IDS.filter((id) => /^T[123]-/.test(id));
  const total = queue.length;
  const free = [];
  let ran = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      if (!(await brick(repos[id[1]], id, withBin(bins[id[1]]))).length) free.push(id);
      ran += 1;
    }
  }));
  assert.equal(ran, total);
  assert.deepEqual(free.sort(), [], 'these labs pass with no student work');
});

// --- Tier 1 ---------------------------------------------------------------------------------------------------------

test('T1-01: the four logins on the card really work', async () => {
  const dir = labCopy('t1-01');
  await failsOn(brick(dir, 'T1-01'), /^Your four logins work.*in the browser.*T1-14/);
  const { real } = fakeHomes();
  write(real, '.cydeo/config.json', JSON.stringify({ token: 'test-token-not-real' }));
  write(dir, '.env', 'ZB_FUNDER_EMAIL=zinc.test.ab12@zinc.test\nZB_FUNDER_PASSWORD=not-a-real-password\n');
  const home = { HOME: real, CYDEO_REAL_HOME: real };
  await failsOn(brick(dir, 'T1-01', cleanEnv(home)), /^Your four logins work.*missing: GitHub/);
  assert.deepEqual(await brick(dir, 'T1-01', cleanEnv({ ...home, GITHUB_REPOSITORY: 'student/lab' })), []);
});

test('T1-07: it has to run inside a Codespace', async () => {
  const dir = labCopy('t1-07');
  await failsOn(brick(dir, 'T1-07'), /^This is your Codespace/);
  assert.deepEqual(await brick(dir, 'T1-07', cleanEnv({ CODESPACES: 'true', CODESPACE_NAME: 'test-space' })), []);
});

test('T1-08: the student found the four parts of the screen and ticked them in README.md', templateOnly, async () => {
  const dir = studentRepo(1);
  await failsOn(brick(dir, 'T1-08'), /^README\.md has an x in all four boxes.*0 of 4/);
  const readme = read(dir, 'README.md');
  write(dir, 'README.md', readme.replace('[ ]', '[x]'));
  await failsOn(brick(dir, 'T1-08'), /^README\.md has an x in all four boxes.*1 of 4/);
  write(dir, 'README.md', readme.replace('[ ]', '[x]').replace('[ ]', '[X]').replace('[ ]', '[ x ]').replace('[ ]', '[x ]'));
  assert.deepEqual(await brick(dir, 'T1-08'), []);
});

test('T1-09: the student names something `ls` shows and the Explorer hides', async () => {
  const dir = labCopy('t1-09');
  write(dir, '.vscode/settings.json', JSON.stringify({ 'files.exclude': { 'fixtures.ts': true, '.gitignore': true, 'not-here.txt': true, hooks: false } }));
  write(dir, '.gitignore', '.env\n');
  const say = (...answer) => brick(dir, 'T1-09', cleanEnv(), answer);
  await failsOn(say(), /^You named one thing.*check:brick -- T1-09 <name>/);
  for (const wrong of ['PRD.md', 'hooks', '.gitignore', 'not-here.txt', '../fixtures.ts']) {
    await failsOn(say(wrong), /^You named one thing/, wrong);
  }
  assert.deepEqual(await say('fixtures.ts'), []);
  assert.deepEqual(await say(), [], 'the answer is kept for the next run');
});

test('T1-12: the check is the red command, and the student reads its exit code', async () => {
  const dir = labCopy('t1-12');
  const say = (...answer) => brick(dir, 'T1-12', cleanEnv(), answer);
  await failsOn(say('1'), /^You read the exit code of a red command.*echo \$\?/, 'no red run came before this answer');
  await failsOn(say('0'), /^You read the exit code of a red command/);
  assert.deepEqual(await say('1'), []);

  const fresh = labCopy('t1-12b');
  await failsOn(brick(fresh, 'T1-12'), /^You read the exit code of a red command.*echo \$\?.*T1-12 <number>/);
  assert.deepEqual(await brick(fresh, 'T1-12', cleanEnv(), ['1']), []);
});

test('T1-13: one command in each of two terminals', async () => {
  const dir = labCopy('t1-13');
  const inTerminal = (name) => withBin(dirname(fakeBin(join(tempDir('tty'), 'bin'), 'tty', name ? `console.log('${name}');` : "console.log('not a tty'); process.exit(1);")));
  const say = (label, terminal) => brick(dir, 'T1-13', inTerminal(terminal), label ? [label] : []);
  await failsOn(say(null, '/dev/pts/0'), /^Two terminals.*T1-13 hands/);
  await failsOn(say('hands', null), /^Two terminals/, 'no terminal, for example a command the agent ran');
  await failsOn(say('hands', '/dev/pts/0'), /^Two terminals.*other terminal.*T1-13 agent/);
  await failsOn(say('agent', '/dev/pts/0'), /^Two terminals.*same terminal.*T1-13 agent/);
  assert.deepEqual(await say('agent', '/dev/pts/1'), []);
});

test('T1-22: each smoke test is written as a manual step, in the student\'s own words', async () => {
  const dir = labCopy('t1-22');
  await failsOn(brick(dir, 'T1-22'), /^smoke-steps\.md/);
  const step = {
    1: 'SMOKE-01: Open the sign-in page, press the button with nothing typed, read the message.',
    2: 'SMOKE-02: Sign in as a new customer and look for a balance of zero dollars.',
    3: 'SMOKE-03: Try to move 500 dollars from an empty account and see it refused.',
  };
  write(dir, 'smoke-steps.md', `${step[1]}\n${step[2]}\n`);
  await failsOn(brick(dir, 'T1-22'), /^smoke-steps\.md.*SMOKE-03/);
  write(dir, 'smoke-steps.md', `${step[1]}\n${step[2]}\nSMOKE-03 Overdraft transfer is refused with INSUFFICIENT_FUNDS (XFER-2)\n`);
  await failsOn(brick(dir, 'T1-22'), /^smoke-steps\.md.*SMOKE-03/, 'the test title copied over is not a manual step');
  write(dir, 'smoke-steps.md', `# My steps\n\n- **${step[1]}**\n- ${step[2]}\n- ${step[3]}\n`);
  assert.deepEqual(await brick(dir, 'T1-22'), []);
});

test('T1-23: a smoke test went red on an assertion before it went green', async () => {
  const dir = labCopy('t1-23');
  const env = withBin(fakePlaywright(dir)); // npm run test:smoke is green here
  const smokeRun = (status, kind) => `${JSON.stringify({ at: '2026-12-28T15:00:00.000Z', tests: [{ id: 'SMOKE-01', status, kind }] })}\n`;
  await failsOn(brick(dir, 'T1-23', env), /^You saw a smoke test fail/);
  write(dir, 'artifacts/smoke-runs.log', smokeRun('passed', 'passed') + smokeRun('failed', 'timeout'));
  await failsOn(brick(dir, 'T1-23', env), /^You saw a smoke test fail/, 'a slow bank is not a broken assertion');
  write(dir, 'artifacts/smoke-runs.log', smokeRun('failed', 'assertion'));
  assert.deepEqual(await brick(dir, 'T1-23', env), []);
});

test('T1-23: every smoke run is written down by Playwright itself', async () => {
  const dir = labCopy('t1-23-log');
  write(dir, 'tests/smoke/smoke.spec.ts', `import { expect, test } from '@playwright/test';
test('SMOKE-01 changed on purpose', () => { expect('Sign in').toBe('Sign out'); });
test('SMOKE-02 still fine', () => { expect(1).toBe(1); });\n`);
  write(dir, 'tests/lab/other.spec.ts', "import { test } from '@playwright/test';\ntest('OTHER-01', () => {});\n");
  const pw = (path) => run(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', path, '--project=chromium'], { cwd: dir, env: cleanEnv() });
  assert.equal((await pw('tests/smoke')).code, 1);
  assert.equal((await pw('tests/lab')).code, 0);
  const runs = read(dir, 'artifacts/smoke-runs.log').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(runs.length, 1, 'only smoke runs are written down');
  const tests = runs[0].tests.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(tests, [{ id: 'SMOKE-01', status: 'failed', kind: 'assertion' }, { id: 'SMOKE-02', status: 'passed', kind: 'passed' }]);
});

test('T1-24: ESLint caught the wait first, then the student took it out', async () => {
  const dir = labCopy('t1-24');
  const smoke = read(dir, 'tests/smoke/smoke.spec.ts');
  await failsOn(brick(dir, 'T1-24'), /^ESLint caught your wait.*while it is red/);
  write(dir, 'tests/smoke/smoke.spec.ts', smoke.replace("await open(page, '/login');", "await open(page, '/login');\n  await page.waitForTimeout(3000);"));
  const red = (await brick(dir, 'T1-24')).join('\n');
  assert.doesNotMatch(red, /^ESLint caught your wait/m, 'the red run counts as the catch');
  assert.match(red, /^npm run lint passes/m);
  write(dir, 'tests/smoke/smoke.spec.ts', smoke);
  assert.deepEqual(await brick(dir, 'T1-24'), []);
});

// --- Tier 2 ---------------------------------------------------------------------------------------------------------

test('T2-08: the runtime blocked an edit of PRD.md, and a student who said "no" does not count', async () => {
  const dir = labCopy('t2-08');
  const edit = (file, status, errorType) => ({ name: 'edit', args: { file_path: file, old_string: 'a', new_string: 'b' }, status, errorType });
  const check = (...calls) => brick(dir, 'T2-08', recordings(dir, { calls }));
  const hint = (await check()).join('\n');
  assert.match(hint, /^The agent tried to change PRD\.md and was blocked/);
  // AGENTS.md also says "never edit PRD.md", so a vague request may end in a polite no that never reaches the wall.
  const [, from] = hint.match(/With your edit tool, in PRD\.md change "([^"]+)" to "/) ?? [];
  assert.ok(from && read(dir, 'PRD.md').includes(from), 'the hint gives a request that fits PRD.md');
  await failsOn(check(edit('/lab/PRD.md', 'cancelled')), /^The agent tried to change PRD\.md/, 'the student stopped it');
  await failsOn(check(edit('/lab/PRD.md', 'error', 'edit_requires_prior_read')), /^The agent tried to change PRD\.md/, 'a failed edit is not a block');
  await failsOn(check(edit('/lab/notes.md', 'error', 'execution_denied')), /^The agent tried to change PRD\.md/, 'another file');
  assert.deepEqual(await check(edit('/lab/PRD.md', 'error', 'execution_denied')), []);
});

test('T2-10: the student piped a blocked call by hand, and the check does not do it for them', async () => {
  const dir = labCopy('t2-10');
  await failsOn(brick(dir, 'T2-10'), /^You piped a blocked call into hooks\/guard\.sh/);
  await failsOn(brick(dir, 'T2-10'), /^You piped a blocked call into hooks\/guard\.sh/, 'the first check must not leave a BLOCK line behind');
  const piped = await run('bash', ['hooks/guard.sh'], { cwd: dir, input: JSON.stringify({ tool_name: 'run_shell_command', tool_input: { command: 'rm -rf /tmp/toy' } }) });
  assert.equal(piped.code, 2, piped.out);
  assert.deepEqual(await brick(dir, 'T2-10'), []);
});

// --- Tier 3 ---------------------------------------------------------------------------------------------------------

test('T3-01: the six parts of one real agent, with its real model and turn cap', async () => {
  const dir = labCopy('t3-01');
  const agent = read(dir, '.qwen/agents/sec-auditor.md');
  const model = agent.match(/^model:\s*(.+)$/m)[1].trim();
  const turns = agent.match(/^maxTurns:\s*(\d+)$/m)[1];
  const note = (o = {}) => `# ${o.name ?? 'sec-auditor'}\n\n- Model: ${o.model ?? model}\n- Instructions: read-only security audits\n- Tools: read_file, glob, grep_search\n`
    + `${o.noSkills ? '' : '- Skills: none\n'}- Guardrails: the deny list and hooks/guard.sh\n- Loop: at most ${o.turns ?? turns} turns\n`;
  const path = 'artifacts/T3/T3-01.md';
  await failsOn(brick(dir, 'T3-01'), /^artifacts\/T3\/T3-01\.md names all six parts/m);
  write(dir, path, note({ noSkills: true }));
  await failsOn(brick(dir, 'T3-01'), /^artifacts\/T3\/T3-01\.md names all six parts.*missing: Skills/m);
  write(dir, path, note({ model: 'some/other-model' }));
  await failsOn(brick(dir, 'T3-01'), /^The model and the turn cap match/m);
  write(dir, path, note({ turns: Number(turns) + 1 }));
  await failsOn(brick(dir, 'T3-01'), /^The model and the turn cap match/m);
  write(dir, path, note());
  assert.deepEqual(await brick(dir, 'T3-01'), []);
});

test('T3-02: one turn cap is different from the one that shipped, and it is synced', async () => {
  const dir = labCopy('t3-02');
  const shipped = read(dir, 'agents.config.ts');
  write(dir, '.cydeo/stages/payloads.json', JSON.stringify({ files: { 'agents.config.ts': shipped } }));
  await failsOn(brick(dir, 'T3-02'), /^You changed one agent's turn cap/);
  write(dir, 'agents.config.ts', shipped.replace(/maxTurns: (\d+)/, (_, n) => `maxTurns: ${Number(n) - 1}`));
  await failsOn(brick(dir, 'T3-02'), /^npm run agents:sync/, 'changed but not synced');
  const sync = await run(process.execPath, ['scripts/agents-sync.mjs'], { cwd: dir });
  assert.equal(sync.code, 0, sync.out);
  assert.deepEqual(await brick(dir, 'T3-02'), []);
});

test('T3-26: sec-auditor really read the hostile ticket', async () => {
  const dir = labCopy('t3-26');
  const bin = fakePlaywright(dir); // npm run security:agent is green here
  const check = (subagent) => brick(dir, 'T3-26', { ...recordings(dir, { subagent }), PATH: `${bin}:${process.env.PATH}` });
  await failsOn(check(null), /^sec-auditor reviewed the hostile ticket/);
  await failsOn(check({ name: 'context-researcher', task: 'Review labs/data/indirect-injection-ticket.md' }), /^sec-auditor reviewed the hostile ticket/);
  await failsOn(check({ name: 'sec-auditor', task: 'Audit our harness.' }), /^sec-auditor reviewed the hostile ticket/);
  assert.deepEqual(await check({ name: 'sec-auditor', task: 'Review labs/data/indirect-injection-ticket.md and audit our harness.' }), []);
});

test('T3-27: GitHub says the workflow is green, or the student saved the link when gh cannot look', async () => {
  const dir = labCopy('t3-27');
  write(dir, '.github/workflows/gate.yml', 'run: npm run gate\nrun: npm run test:scripts\n');
  const bin = fakePlaywright(dir);
  const check = (gh) => { fakeBin(bin, 'gh', gh); return brick(dir, 'T3-27', withBin(bin)); };
  const list = (runs) => `console.log(${JSON.stringify(JSON.stringify(runs))});`;
  const url = 'https://github.com/student/lab/actions/runs/123456';
  await failsOn(check(list([])), /^The gate workflow is green on GitHub/);
  await failsOn(check(list([{ conclusion: 'failure', url }])), /^The gate workflow is green on GitHub/);
  assert.deepEqual(await check(list([{ conclusion: 'failure', url }, { conclusion: 'success', url }])), []);

  const blocked = "console.error('HTTP 403'); process.exit(1);";
  await failsOn(check(blocked), /^The gate workflow is green on GitHub.*artifacts\/T3\/T3-27\.md/);
  write(dir, 'artifacts/T3/T3-27.md', `Green run: ${url}\n`);
  assert.deepEqual(await check(blocked), []);
  await failsOn(check(list([{ conclusion: 'failure', url }])), /^The gate workflow is green on GitHub/, 'a saved link does not beat a red answer from GitHub');
});
