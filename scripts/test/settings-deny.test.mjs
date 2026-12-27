// P0-13: deny the agent edits to hooks/, the check:lab receipts and hooks.log. `npm run update` (lab-update.mjs) merges
// these into every student's .qwen/settings.json. No fixtures.ts rule: L02 teaches students to add that one themselves.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { REPO, cleanEnv, fakeHomes, runNode, tempDir } from './helpers/lab.mjs';

const NEW_DENY = ['Edit(hooks/**)', 'Write(hooks/**)', 'Edit(artifacts/check-lab/**)', 'Write(artifacts/check-lab/**)', 'Edit(artifacts/hooks.log)', 'Write(artifacts/hooks.log)'];
const GIT_ENV = { GIT_AUTHOR_NAME: 'Lab Test', GIT_AUTHOR_EMAIL: 'lab-test@example.invalid', GIT_COMMITTER_NAME: 'Lab Test', GIT_COMMITTER_EMAIL: 'lab-test@example.invalid', GIT_CONFIG_NOSYSTEM: '1' };

function gitRepo(dir, env) {
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  git('init', '-q', '-b', 'main');
  return git;
}

test('the lab settings deny the new paths (and carry no fixtures.ts rule in upstream TEMPLATE_CI)', () => {
  const settings = JSON.parse(readFileSync(join(REPO, '.qwen', 'settings.json'), 'utf8'));
  for (const rule of NEW_DENY) assert.ok(settings.permissions.deny.includes(rule), `missing deny ${rule}`);
  if (process.env.TEMPLATE_CI === '1') {
    assert.doesNotMatch(JSON.stringify(settings), /fixtures\.ts/);
  }
});

/** A student repo with its own settings, updated by the real lab-update.mjs from a local upstream (no network). */
async function updatedStudent() {
  const { real } = fakeHomes();
  const env = cleanEnv({ HOME: real, ...GIT_ENV });
  const upstream = tempDir('upstream');
  const up = gitRepo(upstream, env);
  mkdirSync(join(upstream, '.qwen'), { recursive: true });
  copyFileSync(join(REPO, '.qwen', 'settings.json'), join(upstream, '.qwen', 'settings.json'));
  copyFileSync(join(REPO, 'package.json'), join(upstream, 'package.json'));
  up('add', '-A');
  up('commit', '-q', '-m', 'lab');

  const student = tempDir('student');
  const st = gitRepo(student, env);
  mkdirSync(join(student, '.qwen'), { recursive: true });
  const mine = {
    permissions: { allow: ['Bash(npm run trace)', 'Skill(prove-a-defect)'], deny: ['Edit(.qwen/**)', 'Bash(curl *)'] },
    mcpServers: { evidence: { command: 'npx', args: ['tsx', 'mcp/evidence/server.ts'] } },
    hooks: { PreToolUse: [{ matcher: '.*', hooks: [{ type: 'command', command: 'bash hooks/guard.sh' }] }] },
    $version: 4,
  };
  writeFileSync(join(student, '.qwen', 'settings.json'), `${JSON.stringify(mine, null, 2)}\n`);
  writeFileSync(join(student, 'package.json'), `${JSON.stringify({ name: 'student-lab', private: true, scripts: { mine: 'echo mine' } }, null, 2)}\n`);
  st('add', '-A');
  st('commit', '-q', '-m', 'template');

  const r = await runNode(join(REPO, 'scripts', 'lab-update.mjs'), [], { cwd: student, env: { ...env, LAB_REPO: upstream, LAB_REF: 'main' } });
  assert.equal(r.code, 0, r.out);
  return { real, student, mine, merged: JSON.parse(readFileSync(join(student, '.qwen', 'settings.json'), 'utf8')) };
}

test('npm run update merges the new denies into a student settings file and keeps the student\'s own entries', async () => {
  const { mine, merged } = await updatedStudent();
  for (const rule of NEW_DENY) assert.ok(merged.permissions.deny.includes(rule), `update did not add deny ${rule}`);
  for (const rule of ['Bash(curl *)', 'Edit(.qwen/**)']) assert.ok(merged.permissions.deny.includes(rule), `student deny ${rule} lost`);
  assert.ok(merged.permissions.allow.includes('Skill(prove-a-defect)'), 'student allow entry lost');
  assert.deepEqual(merged.mcpServers, mine.mcpServers, 'student MCP servers lost');
  assert.deepEqual(merged.hooks, mine.hooks, 'student hooks lost');
  assert.equal(merged.permissions.deny.filter((x) => x === 'Edit(.qwen/**)').length, 1, 'no duplicate rules');
});

test('negative control: after the update, L02\'s fixtures.ts check still fails without the student\'s own rule (TEMPLATE_CI only)', async (t) => {
  if (process.env.TEMPLATE_CI !== '1') {
    t.skip('upstream template invariant only (student repos add fixtures.ts deny in T2-09)');
    return;
  }
  const { real, student } = await updatedStudent();
  const l02 = await runNode(join(REPO, 'scripts', 'check-lab.mjs'), ['L02'], { cwd: student, env: cleanEnv({ HOME: real }) });
  assert.match(l02.stdout, /^FAIL {2}\.qwen\/settings\.json hardened with fixtures\.ts deny rule/m, l02.stdout);
});
