// T3-27: a self-paced student's GitHub Actions run `npm run test:scripts` in the student's own repo. That repo is made
// by `npm run stage` (init tier1 -> unlock tier2 -> unlock tier3), so it has no live-class lab sheets and its own README.
// This test builds such a repo, adds the edits the bricks ask for, and runs the repo's own script tests in it.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { syncAgents } from '../agents-sync.mjs';
import { initTier1, unlockTier2, unlockTier3 } from '../stage.mjs';
import { REPO, cleanEnv, run, tempDir, templateOnly } from './helpers/lab.mjs';

const SELF = 'student-copy.test.mjs';

/** The files a student changes on the way to T3-27. Each line names the brick that asks for it. */
async function addStudentWork(dir) {
  const edit = (file, change) => writeFileSync(join(dir, file), change(readFileSync(join(dir, file), 'utf8')));
  edit('AGENTS.md', (s) => `${s}\n- 2026-12-27 Never add waitForTimeout.\n`); // T2-05
  edit('.qwen/settings.json', (s) => {
    const cfg = JSON.parse(s);
    cfg.permissions.deny.push('Edit(fixtures.ts)', 'Write(fixtures.ts)'); // T2-09
    cfg.hooks = { PreToolUse: [{ matcher: '.*', hooks: [{ type: 'command', command: 'bash hooks/guard.sh' }] }] }; // T2-11
    cfg.mcpServers = { evidence: { command: 'npx', args: ['tsx', 'mcp/evidence/server.ts'] } }; // T2-15
    cfg.permissions.allow.push('Skill(prove-a-defect)', 'Agent(tx-data-checker)'); // T2-16, T3-03
    return `${JSON.stringify(cfg, null, 2)}\n`;
  });
  copyFileSync(join(dir, 'mcp', 'evidence', 'starter.ts'), join(dir, 'mcp', 'evidence', 'server.ts')); // T2-15
  mkdirSync(join(dir, '.agents', 'skills', 'prove-a-defect'), { recursive: true });
  writeFileSync(join(dir, '.agents', 'skills', 'prove-a-defect', 'SKILL.md'), '---\nname: prove-a-defect\ndescription: Write a defect report.\n---\n# Prove a defect\n'); // T2-16
  edit('agents.config.ts', (s) => s.replace('maxTurns: 12', 'maxTurns: 10')); // T3-02
  assert.equal((await syncAgents({ rootDir: dir })).ok, true);
  writeFileSync(join(dir, '.qwen', 'agents', 'tx-data-checker.md'), '---\nname: tx-data-checker\ndescription: Checks seeded transactions.\nmodel: google/gemini-3.1-flash-lite\ntools:\n  - read_file\nmaxTurns: 6\n---\nCheck the transactions.\n'); // T3-03
}

test('T3-27: a student repo with the student\'s own edits passes its own script tests', templateOnly, async () => {
  const dir = tempDir('student-copy');
  initTier1({ dir, sourceRoot: REPO, linkNodeModules: true });
  unlockTier2({ dir, sourceRoot: dir });
  unlockTier3({ dir, sourceRoot: dir });
  await addStudentWork(dir);

  const files = readdirSync(join(dir, 'scripts', 'test')).filter((f) => f.endsWith('.test.mjs') && f !== SELF).map((f) => join('scripts', 'test', f));
  assert.ok(files.length >= 10, `expected the student repo to carry the script tests, found ${files.length}`);
  const r = await run(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd: dir, env: cleanEnv(), timeout: 120_000 });
  const failed = r.stdout.split('\n').filter((l) => /^not ok /.test(l));
  assert.deepEqual(failed, [], `script tests that fail in a student repo (${dir})`);
  assert.equal(r.code, 0, r.out.slice(-2000));
});
