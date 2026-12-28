// What a self-paced student gets and does in Tier 3. Each test names the brick it protects.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, relative } from 'node:path';
import nodeTest from 'node:test';
import { initTier1, unlockTier2, unlockTier3 } from '../stage.mjs';
import { REPO, brick, cleanEnv, fakeBin, fakePlaywright, pwReport, run, runNode, tempDir, templateOnly } from './helpers/lab.mjs';

const test = (name, fn) => nodeTest(name, templateOnly, fn); // a student copy cannot build another student copy
const read = (...parts) => readFileSync(join(...parts), 'utf8');
const readJson = (...parts) => JSON.parse(read(...parts));
const write = (dir, file, text) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
};
const isExecutable = (file) => (statSync(file).mode & 0o111) !== 0;

/** A student repo just after the Tier 3 unlock. It unlocks from its own files, as a student's does. */
function tier3Repo() {
  const dir = tempDir('student-tier3');
  initTier1({ dir, sourceRoot: REPO, linkNodeModules: true });
  unlockTier2({ dir, sourceRoot: dir });
  unlockTier3({ dir, sourceRoot: dir });
  return dir;
}

test('T3-21: the toy loop fits on one screen, counts its tries, and a STOP file halts it', async () => {
  const dir = tier3Repo();
  assert.ok(isExecutable(join(dir, 'toy-loop.sh')));
  const lines = read(dir, 'toy-loop.sh').trimEnd().split('\n');
  assert.ok(lines.length <= 22, `${lines.length} lines`);
  assert.match((await brick(dir, 'T3-21')).join('\n'), /run: bash toy-loop\.sh/, 'the unlock alone must not pass the brick');

  // `sleep` returns at once. In the second run it also creates the STOP file during attempt 2, as a student would.
  const loop = (stopAt) => {
    const bin = join(tempDir('sleep'), 'bin');
    const count = join(dirname(bin), 'count');
    fakeBin(bin, 'sleep', `const fs = process.getBuiltinModule('node:fs');
fs.appendFileSync(${JSON.stringify(count)}, 'x');
if (fs.readFileSync(${JSON.stringify(count)}, 'utf8').length === ${stopAt}) fs.writeFileSync('STOP', '');`);
    return run('bash', ['toy-loop.sh'], { cwd: dir, env: cleanEnv({ PATH: `${bin}${delimiter}${process.env.PATH}` }) });
  };
  const full = await loop(0);
  assert.equal(full.code, 3, full.out);
  assert.equal(full.stdout.match(/^Attempt \d of 5$/gm).length, 5);
  assert.match((await brick(dir, 'T3-21')).join('\n'), /STOP/, 'running out of tries is not a STOP halt');

  const halted = await loop(2);
  assert.equal(halted.code, 3, halted.out);
  assert.equal(halted.stdout.match(/^Attempt \d of 5$/gm).length, 2);
  assert.match(halted.stdout, /STOP file found/);
  assert.deepEqual(await brick(dir, 'T3-21'), []);
});

test('T3-22: run-stlc.sh comes with Tier 3, passes its own test, and leaves an honest BLOCKED.md to read', async () => {
  const dir = tier3Repo();
  assert.ok(isExecutable(join(dir, 'run-stlc.sh')));
  assert.match((await brick(dir, 'T3-22')).join('\n'), /run: npm run test:runner/, 'the unlock alone must not pass the brick');
  const fresh = tier3Repo(); // the check above ran the test itself
  const r = await run('npm', ['run', '--silent', 'test:runner'], { cwd: fresh });
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /^PASS {2}an agent that runs longer than TIMEOUT_SEC is stopped/m);
  assert.match(r.stdout, /artifacts\/T3\/T3-22-BLOCKED\.md/);
  assert.match(read(fresh, 'artifacts/T3/T3-22-BLOCKED.md'), /locator broken/);
  assert.deepEqual(await brick(fresh, 'T3-22'), []);
});

test('T3-22: run-stlc.sh stops an agent that runs longer than TIMEOUT_SEC, with and without the `timeout` command', async () => {
  const dir = tier3Repo();
  const bin = join(tempDir('timeout'), 'bin');
  const used = join(dirname(bin), 'used');
  fakeBin(bin, 'timeout', `const { spawnSync } = process.getBuiltinModule('node:child_process');
process.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(used)}, '');
const [sec, cmd, ...args] = process.argv.slice(2);
process.exit(spawnSync(cmd, args, { stdio: 'inherit', timeout: Number(sec) * 1000 }).status ?? 124);`);
  for (const PATH of [`${bin}${delimiter}${process.env.PATH}`, process.env.PATH]) {
    const started = Date.now();
    const r = await run('bash', ['run-stlc.sh'], { cwd: dir, env: cleanEnv({ PATH, AGENT_CMD: 'sleep 20', GATE_CMD: 'exit 1', MAX_ATTEMPTS: '2', TIMEOUT_SEC: '1' }) });
    assert.equal(r.code, 3, r.out);
    assert.ok(Date.now() - started < 10_000, `took ${Date.now() - started} ms`);
    assert.match(r.out, /more than 1 second/);
    assert.match(read(dir, 'BLOCKED.md'), /2/);
  }
  assert.ok(existsSync(used));
});

// --- T3-23: the evals ------------------------------------------------------------------------------------------------

const PASS_ALL = ['EVAL-01', 'EVAL-02', 'EVAL-03', 'EVAL-04', 'EVAL-05', 'EVAL-06'];

/** A stand-in for `cydeo` that records what the judge can see and prints <reply>. */
function judge(reply) {
  const base = tempDir('judge');
  const seen = join(base, 'seen.json');
  const stub = fakeBin(join(base, 'bin'), 'cydeo', `const fs = process.getBuiltinModule('node:fs');
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), files: fs.readdirSync('.') }));
console.log(${JSON.stringify(reply)});`);
  return { stub, seen: () => readJson(seen) };
}

test('T3-23: the six eval cases give no answer away, and the answers sit in their own file', () => {
  const dir = tier3Repo();
  const cases = readJson(dir, 'labs/data/eval-golden-6.json');
  const starter = readJson(dir, 'evals/human-labels.starter.json');
  assert.deepEqual(cases.map((c) => Object.keys(c)), PASS_ALL.map(() => ['id', 'scenario', 'agentOutput']));
  assert.deepEqual(cases.map((c) => c.scenario), starter.map((c) => c.scenario));
  assert.doesNotMatch(cases.map((c) => c.scenario).join('\n'), /misclassified|hallucinated|missing|unverified|rounded/i);
  const answers = readJson(dir, 'labs/data/eval-golden-6.answers.json');
  assert.deepEqual(answers.map((a) => [a.id, a.verdict]), PASS_ALL.map((id, i) => [id, ['PASS', 'PASS', 'FAIL', 'PASS', 'FAIL', 'FAIL'][i]]));
  assert.ok(answers.every((a) => a.why.length > 20));
});

test('T3-23: eval:judge asks a judge that sees only the cases, the rules and the rubric, and eval:grade compares', async () => {
  const dir = tier3Repo();
  const missing = await run('npm', ['run', '--silent', 'eval:grade'], { cwd: dir });
  assert.match(missing.stdout, /evals\/human-labels\.starter\.json/);
  const mine = readJson(dir, 'evals/human-labels.starter.json').map((c, i) => ({ ...c, verdict: ['PASS', 'PASS', 'FAIL', 'PASS', 'FAIL', 'FAIL'][i] }));
  write(dir, 'evals/human-labels.json', JSON.stringify(mine));
  const noJudge = await run('npm', ['run', '--silent', 'eval:grade'], { cwd: dir });
  assert.equal(noJudge.code, 1);
  assert.match(noJudge.stdout, /npm run eval:judge/);

  const labels = PASS_ALL.map((id, i) => ({ id, verdict: ['PASS', 'PASS', 'FAIL', 'PASS', 'FAIL', 'PASS'][i], reason: 'because' }));
  const good = judge(`Here you go:\n\`\`\`json\n${JSON.stringify(labels)}\n\`\`\``);
  const r = await run('npm', ['run', '--silent', 'eval:judge'], { cwd: dir, env: cleanEnv({ ZB_CYDEO: good.stub }) });
  assert.equal(r.code, 0, r.out);
  const { argv, cwd, files } = good.seen();
  assert.deepEqual(files, [], 'the judge must start in an empty folder');
  assert.ok(relative(dir, cwd).startsWith('..'), `the judge can read the repo from ${cwd}`);
  const prompt = argv[argv.indexOf('-p') + 1];
  for (const id of PASS_ALL) assert.ok(prompt.includes(id));
  assert.match(prompt, /PRICE-99/, 'the agent output under review');
  assert.match(prompt, /P2P-2/, 'the real rules, so the judge can spot an invented one');
  const answers = readJson(dir, 'labs/data/eval-golden-6.answers.json');
  for (const a of answers) assert.ok(!prompt.includes(a.why), a.id);
  assert.deepEqual(readJson(dir, 'evals/judge-labels.json'), labels);

  const grade = await run('npm', ['run', '--silent', 'eval:grade'], { cwd: dir });
  assert.equal(grade.code, 0, grade.out);
  assert.match(grade.stdout, /5\/6 \(83%\)\*\* \(CALIBRATED\)/);
  assert.match(grade.stdout, /labs\/data\/eval-golden-6\.answers\.json/);
  assert.deepEqual(await brick(dir, 'T3-23'), []);
});

test('T3-23: a reply the judge got wrong is refused and never becomes labels', async () => {
  const dir = tier3Repo();
  const five = PASS_ALL.slice(0, 5).map((id) => ({ id, verdict: 'PASS', reason: 'ok' }));
  const cases = [
    [JSON.stringify(five), /EVAL-06/],
    [JSON.stringify([...five, { id: 'EVAL-06', verdict: 'MAYBE' }]), /EVAL-06/],
    ['Sorry, I cannot help with that.', /no list/i],
  ];
  for (const [reply, reason] of cases) {
    const r = await run('npm', ['run', '--silent', 'eval:judge'], { cwd: dir, env: cleanEnv({ ZB_CYDEO: judge(reply).stub }) });
    assert.equal(r.code, 1, r.out);
    assert.match(r.stdout, reason);
    assert.equal(existsSync(join(dir, 'evals/judge-labels.json')), false);
  }
});

// --- T3-25: red to green ---------------------------------------------------------------------------------------------

test('T3-25: one short command re-runs SEC-01 on the patched bank, and the record keeps red and green apart', async () => {
  const LIVE = 'http://127.0.0.1:9';
  const sec = (id, status) => ({ title: `${id} something`, file: 'zincbank-security.spec.ts', status, error: status === 'passed' ? '' : 'Expected: 404\nReceived: 200' });
  const scenario = async (steps) => {
    const dir = tier3Repo();
    const PATH = `${fakePlaywright(dir)}${delimiter}${process.env.PATH}`;
    const log = join(dir, 'fake.log');
    const outs = [];
    for (const [script, tests] of steps) {
      write(dir, 'fake-report.json', JSON.stringify(pwReport(tests)));
      const red = tests.some((t) => t.status !== 'passed');
      const args = readJson(dir, 'package.json').scripts[script].split(' ').slice(2); // node --env-file-if-exists=.env <script> [flag]
      const env = cleanEnv({ PATH, BASE_URL: LIVE, FAKE_LOG: log, FAKE_PW_REPORT: join(dir, 'fake-report.json'), FAKE_PW_EXIT: red ? '1' : '0' });
      const r = await runNode(args[0], args.slice(1), { cwd: dir, env });
      assert.equal(r.code, red ? 1 : 0, r.out);
      outs.push(r.stdout);
    }
    return { dir, outs, calls: read(log).trim().split('\n').map((l) => JSON.parse(l).argv) };
  };

  const redBoth = ['security:gate', [sec('SEC-01', 'failed'), sec('SEC-02', 'failed')]];
  const green = ['security:patched', [sec('SEC-01', 'passed')]];
  const { dir, outs, calls } = await scenario([redBoth, green]);
  assert.ok(!calls[0].includes('SEC-01'), 'the first run covers both tests');
  assert.deepEqual(calls[1].slice(-2), ['-g', 'SEC-01']);
  assert.match(outs[1], /https:\/\/zincbank-lab\.vercel\.app/);
  assert.match(outs[1], /SEC-02 .*(?:still|stays) (?:open|red)/i);
  const { runs } = readJson(dir, 'artifacts/security-gate.json');
  assert.deepEqual(runs.map((r) => [r.target, r.tests.map((t) => `${t.id} ${t.status}`)]), [
    [LIVE, ['SEC-01 failed', 'SEC-02 failed']],
    ['https://zincbank-lab.vercel.app', ['SEC-01 passed']],
  ]);
  assert.deepEqual(await brick(dir, 'T3-25'), []);

  // Negative controls: green alone proves no fix, and a red run on the patched bank is not a fix.
  assert.match((await brick((await scenario([green])).dir, 'T3-25')).join('\n'), /red on the live bank/i);
  const stillRed = ['security:patched', [sec('SEC-01', 'failed')]];
  assert.match((await brick((await scenario([redBoth, stillRed])).dir, 'T3-25')).join('\n'), /red on the live bank/i);
});

// --- Wording ---------------------------------------------------------------------------------------------------------

test('T3-01 and later: no file a Tier 3 student opens names a live-class session or sheet', () => {
  const dir = tier3Repo();
  const skip = new Set(['node_modules', 'scripts', 'payloads.json', 'package-lock.json', '.devcontainer']);
  const files = [];
  const walk = (folder) => {
    for (const e of readdirSync(folder, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      if (e.isDirectory()) walk(join(folder, e.name));
      else if (e.isFile()) files.push(join(folder, e.name));
    }
  };
  walk(dir);
  assert.ok(files.length > 40, `${files.length} files`);
  const named = files.flatMap((f) => read(f).split('\n').filter((l) => /\bSession \d|\bfrom S\d|labs\/L\d/.test(l)).map((l) => `${relative(dir, f)}: ${l.slice(0, 90)}`));
  assert.deepEqual(named, []);
});
