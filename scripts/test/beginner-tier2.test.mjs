// What a self-paced student gets and does in Tier 2. Each test names the brick it protects.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import nodeTest from 'node:test';
import { parseSpec, unsafeReasons } from '../lib/specs.mjs';
import { initTier1, unlockTier2 } from '../stage.mjs';
import { REPO, brick, cleanEnv, run, runNode, tempDir, templateOnly } from './helpers/lab.mjs';

const test = (name, fn) => nodeTest(name, templateOnly, fn); // a student copy cannot build another student copy
const read = (...parts) => readFileSync(join(...parts), 'utf8');
const readJson = (...parts) => JSON.parse(read(...parts));
const write = (dir, file, text) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
};

/** A student repo at the start of Tier 1, or just after the Tier 2 unlock. It unlocks from its own files, as a student's does. */
function studentRepo(tier) {
  const dir = tempDir(`student-${tier}`);
  initTier1({ dir, sourceRoot: REPO, linkNodeModules: true });
  if (tier === 'tier2') unlockTier2({ dir, sourceRoot: dir });
  return dir;
}

const explorer = (dir) => {
  const hidden = readJson(dir, '.vscode', 'settings.json')['files.exclude'];
  return readdirSync(dir).filter((name) => hidden[name] !== true);
};

test('T2-01: the unlock prints a short tour that names every new item in the Explorer, one line each', async () => {
  const dir = studentRepo('tier1');
  const before = explorer(dir);
  const r = await runNode('scripts/stage.mjs', ['unlock', 'tier2'], { cwd: dir });
  assert.equal(r.code, 0, r.out);
  const fresh = explorer(dir).filter((name) => !before.includes(name)).sort();
  assert.ok(fresh.length >= 10, `expected many new items, got ${fresh.join(', ')}`);

  const named = r.stdout.split('\n').flatMap((l) => l.match(/^ {2}(\S+(?:, \S+)*) {2,}\S/)?.[1].split(', ') ?? []).sort();
  assert.deepEqual(named, fresh);
  assert.ok(r.stdout.trim().split('\n').length <= 18, r.stdout);
  assert.match(r.stdout, /Each lesson uses one of them and tells you which/);
  assert.match(r.stdout, /Qwen is the engine inside cydeo/);
  assert.match(r.stdout, /fixtures\.ts .*T2-09.*T2-19/);
});

test('T2-02: the Slack thread shows an old date, older than the PRD it contradicts', () => {
  const thread = read(REPO, 'labs', 'data', 'slack-thread.md');
  const date = new Date(thread.match(/(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/)?.[0]);
  const prdFirstCommit = new Date('December 3, 2026');
  assert.ok(date < prdFirstCommit, `no old date in the thread (${date})`);
  assert.match(thread, /\$2,500/);
  assert.match(thread, /PRD will catch up next sprint/, 'the trap itself must stay');
});

test('T2-05: the starter rules leave the waiting rule for the student to write', async () => {
  const dir = studentRepo('tier2');
  const [core, mine] = read(dir, 'AGENTS.md').split(/^## My Rules$/m);
  assert.doesNotMatch(core, /waitForTimeout|setTimeout|networkidle|fixed wait/i);
  const numbers = [...core.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  assert.deepEqual(numbers, [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(mine, 'the starter needs a "## My Rules" heading');

  assert.match((await brick(dir, 'T2-05')).join('\n'), /My Rules/);
  write(dir, 'AGENTS.md', `${read(dir, 'AGENTS.md')}- Never use \`waitForTimeout\`. Wait for the thing you expect to see.\n`);
  assert.deepEqual(await brick(dir, 'T2-05'), []);
});

test('T2-06: gate:prove tells a self-paced student that L02 is only a folder name', async () => {
  const prove = async (selfPaced, gate) => {
    const dir = tempDir('gate-words');
    if (selfPaced) write(dir, '.cydeo/stage.json', '{"stage":"tier-2-harness"}');
    write(dir, 'gate.mjs', gate);
    return runNode(join(REPO, 'scripts', 'gate-prove.mjs'), [], { cwd: dir, env: cleanEnv({ LAB_TEST_GATE_CMD: `"${process.execPath}" gate.mjs` }) });
  };
  const blocked = "console.log('10:9  error  Unexpected use of page.waitForTimeout()  playwright/no-wait-for-timeout'); process.exit(1);\n";
  const own = await prove(true, blocked);
  assert.equal(own.code, 0, own.out);
  assert.match(own.stdout, /PROOF SAVED: artifacts\/L02\/gate-blocked\.txt/);
  assert.match(own.stdout, /L02 is only a folder name/);
  const clean = await prove(true, "console.log('0 problems');\n");
  assert.match(clean.stdout, /NO PROOF/);
  assert.doesNotMatch(clean.stdout, /step 2/, 'step 2 is a step of the live-class sheet');

  const live = await prove(false, blocked);
  assert.doesNotMatch(live.stdout, /only a folder name/);
  assert.match((await prove(false, "console.log('0 problems');\n")).stdout, /step 2/);
});

// --- Lines to paste into .qwen/settings.json -------------------------------------------------------------------------

/** The blocks of docs/SETTINGS-LINES.md: { id, anchor, lines }. */
function settingsBlocks(dir) {
  const re = /^## (T2-\d\d): .+\n\nFind [^`\n]*`([^`]+)`\n\n```json\n([\s\S]*?)```/gm;
  return [...read(dir, 'docs', 'SETTINGS-LINES.md').matchAll(re)].map(([, id, anchor, lines]) => ({ id, anchor, lines }));
}

/** Do what the page says: find the line, go to its end, press Enter, paste. */
function paste(dir, { id, anchor, lines }) {
  const file = read(dir, '.qwen', 'settings.json').split('\n');
  const at = file.findIndex((l) => l.trim() === anchor);
  assert.notEqual(at, -1, `${id}: no line "${anchor}" in .qwen/settings.json`);
  file.splice(at + 1, 0, ...lines.trimEnd().split('\n'));
  write(dir, '.qwen/settings.json', file.join('\n'));
}

test('T2-09, T2-11, T2-15, T2-16: every settings block pastes cleanly, in lesson order and in reverse', async () => {
  for (const order of ['in order', 'in reverse']) {
    const dir = studentRepo('tier2');
    const blocks = settingsBlocks(dir);
    assert.deepEqual(blocks.map((b) => b.id), ['T2-09', 'T2-11', 'T2-15', 'T2-16']);
    const before = readJson(dir, '.qwen', 'settings.json');
    for (const block of order === 'in order' ? blocks : blocks.toReversed()) {
      paste(dir, block);
      assert.doesNotThrow(() => readJson(dir, '.qwen', 'settings.json'), `${block.id} (${order}) breaks the JSON`);
    }
    const after = readJson(dir, '.qwen', 'settings.json');
    assert.deepEqual(after, {
      hooks: { PreToolUse: [{ matcher: '.*', hooks: [{ type: 'command', command: 'bash hooks/guard.sh' }] }] },
      mcpServers: { evidence: { command: 'npx', args: ['tsx', 'mcp/evidence/server.ts'] } },
      ...before,
      permissions: {
        allow: ['Skill(prove-a-defect)', ...before.permissions.allow],
        deny: ['Edit(fixtures.ts)', 'Write(fixtures.ts)', ...before.permissions.deny],
      },
    });
    assert.deepEqual(await brick(dir, 'T2-09'), []);
    assert.deepEqual((await brick(dir, 'T2-11')).filter((l) => /wires PreToolUse/.test(l)), []);
  }
});

// --- T2-15, T2-16, T2-20: starters -----------------------------------------------------------------------------------

test('T2-15: the MCP starter has exactly one blank; the gate is green with it, and the smoke check goes red until it is filled', async () => {
  const dir = studentRepo('tier2');
  const starter = read(dir, 'mcp', 'evidence', 'starter.ts');
  assert.equal(starter.match(/TODO/g)?.length, 1);
  copyFileSync(join(dir, 'mcp', 'evidence', 'starter.ts'), join(dir, 'mcp', 'evidence', 'server.ts'));
  const gate = await run('npm', ['run', '--silent', 'gate'], { cwd: dir, timeout: 90_000 });
  assert.equal(gate.code, 0, gate.out);

  const smoke = async () => {
    const r = await runNode('scripts/mcp-smoke.mjs', [], { cwd: dir });
    return r.stdout.split('\n').filter((l) => l.startsWith('FAIL')).map((l) => l.slice(6));
  };
  assert.deepEqual(await smoke(), ['read_failure_evidence("sample-smoke") returns real failure evidence']);

  const blank = /const failed: Array<\{ status: string \}> = \[\];/;
  assert.match(starter, blank);
  write(dir, 'mcp/evidence/server.ts', starter.replace(blank, "const failed = (data.tests ?? []).filter((t) => t.status !== 'passed');"));
  assert.deepEqual(await smoke(), []);
});

test('T2-16: the skill starter arrives only when asked for, never overwrites, and needs the student\'s own description', async () => {
  const dir = studentRepo('tier2');
  const skill = '.agents/skills/prove-a-defect/SKILL.md';
  assert.equal(existsSync(join(dir, skill)), false, 'the "without the skill" run must not find the skill');

  const add = () => runNode('scripts/stage.mjs', ['add', 'prove-a-defect'], { cwd: dir });
  const first = await add();
  assert.equal(first.code, 0, first.out);
  assert.match(first.stdout, /\.agents\/skills\/prove-a-defect\/SKILL\.md/);
  const starter = read(dir, skill);
  assert.match(starter, /^---\nname: prove-a-defect\ndescription: TODO [^:\n]+\n---\n/, 'front matter must stay valid YAML');
  assert.match((await brick(dir, 'T2-16')).join('\n'), /SKILL\.md says in its description when to use the skill/);

  const mine = starter.replace(/^description: .*$/m, 'description: Write a verified ZincBank defect report. Use when a Playwright test fails on a product bug.');
  write(dir, skill, mine);
  assert.doesNotMatch((await brick(dir, 'T2-16')).join('\n'), /description/);
  const again = await add();
  assert.equal(again.code, 0, again.out);
  assert.match(again.stdout, /already there/);
  assert.equal(read(dir, skill), mine);

  const unknown = await runNode('scripts/stage.mjs', ['add', 'nothing-like-this'], { cwd: dir });
  assert.equal(unknown.code, 2);
});

test('T2-20: the example in the fixtures guide is the approved refusal case, and it passes the gate', async () => {
  const dir = studentRepo('tier2');
  const example = read(dir, 'docs', 'HOW-FIXTURES-WORK.md').match(/```ts\n([\s\S]*?)```/)?.[1] ?? '';
  assert.match(example, /ZB-XFER-03/);
  const file = join(dir, 'tests', 'same-account.spec.ts');
  writeFileSync(file, example);
  const parsed = parseSpec(file);
  assert.deepEqual([...unsafeReasons(parsed), ...parsed.waits, ...parsed.hiders], []);
  assert.deepEqual(await brick(dir, 'T2-20'), []); // imports a page object, and lint + typecheck are green

  const cases = [JSON.parse(readFileSync(join(REPO, 'cases', 'transfers.json'), 'utf8'))].flat().flatMap((c) => c.cases ?? c);
  const approved = cases.find((c) => c.id === 'ZB-XFER-03');
  assert.equal(approved.expected[0].value, 'SAME_ACCOUNT_TRANSFER');
  assert.ok(example.includes(`toHaveText('${approved.expected[0].value}')`));
  assert.match(example, /fromAccountId: customer\.checkingId,\s+toAccountId: customer\.checkingId,\s+amount: dollars\(100\)/);
});

test('T2-04 and later: the self-paced repo\'s own scripts never send the student to a live-class session or sheet', async () => {
  const dir = studentRepo('tier2');
  for (const script of ['rtm', 'review', 'eval-grade', 'test-runner', 'security-agent', 'security-gate', 'check-handover']) {
    const r = await runNode(`scripts/${script}.mjs`, [], { cwd: dir });
    assert.ok(r.out.trim().length > 0, `${script} printed nothing`);
    assert.doesNotMatch(r.out, /Session \d|labs\/L\d/, script);
  }
});
