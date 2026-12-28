// P0-9: what the README, the lab sheets, doctor and check:lab L01 tell students must be true.
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { prdRules } from '../lib/pipeline.mjs';
import { REPO, cleanEnv, fakeHomes, fakePlaywright, labCopy, mockServer, runNode, tempDir, templateOnly } from './helpers/lab.mjs';

function labDocs(dir = join(REPO, 'labs')) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return labDocs(full);
    return e.name.endsWith('.md') ? [full] : [];
  });
}

test('README and the sheets advertise exactly the catch-ups catchup.mjs has', templateOnly, async () => {
  const usage = (await runNode(join(REPO, 'scripts', 'catchup.mjs'), [], { cwd: tempDir('catchup'), env: cleanEnv() })).stdout;
  const supported = usage.match(/<([A-Z0-9|]+)>/)?.[1].split('|') ?? [];
  assert.ok(supported.length > 0, usage);
  const readme = readFileSync(join(REPO, 'README.md'), 'utf8').match(/npm run catchup -- <([^>]+)>/)?.[1].split('|') ?? [];
  assert.deepEqual(readme, supported, 'README.md catch-up list');
  for (const file of labDocs()) {
    for (const m of readFileSync(file, 'utf8').matchAll(/npm run catchup -- (L\d\d)/g)) {
      assert.ok(supported.includes(m[1]), `${relative(REPO, file)} advertises catchup ${m[1]}`);
    }
  }
});

test('Terminal 1 is `$ bash` and Terminal 2 is the agent in every sheet', () => {
  const bad = [];
  for (const file of labDocs()) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/Terminal ([12])\b/g)) {
      const block = src.slice(m.index).match(/```[a-z]*\n([^\n]*)/)?.[1]?.trim() ?? '';
      const where = `${relative(REPO, file)}:${src.slice(0, m.index).split('\n').length}`;
      if (m[1] === '1' && /^cydeo\b/.test(block)) bad.push(`${where}: Terminal 1 starts the agent (${block})`);
      if (m[1] === '2' && /^(npm|node|npx|git|mkdir|cat|ls)\b/.test(block)) bad.push(`${where}: Terminal 2 runs a shell command (${block})`);
    }
  }
  assert.deepEqual(bad, []);
});

test('doctor: a Chromium FAIL never says "ready", and Rebuild Container is a last resort that warns about ~/.cydeo', async (t) => {
  const srv = await mockServer((r) => (r.url === '/api/health' ? { status: 503, json: {} } : { status: 404, json: {} }));
  t.after(() => srv.close());
  const lab = labCopy('doctor-text');
  const { real } = fakeHomes();
  const r = await runNode('scripts/doctor.mjs', [], {
    cwd: lab,
    env: cleanEnv({ HOME: real, CYDEO_REAL_HOME: real, BASE_URL: srv.url, ZINCTM_URL: srv.url, CODESPACES: 'true', PLAYWRIGHT_BROWSERS_PATH: join(real, 'no-browsers-here') }),
  });
  const chromium = JSON.parse(readFileSync(join(lab, 'artifacts', 'doctor.json'), 'utf8')).results.find((x) => x.name === 'Chromium installed');
  assert.equal(chromium.status, 'FAIL');
  assert.notEqual(chromium.detail, 'ready');
  assert.match(chromium.detail, /not found/);
  const fix = r.stdout.split('\n').find((l, i, all) => /Agent's browser settings/.test(all[i - 1] ?? '') && l.includes('->')) ?? '';
  assert.match(fix, /last resort/i, fix);
  assert.match(fix, /~\/\.cydeo/, fix);
  assert.match(fix, /cydeo login/, fix);
});

function l01Lab(ideas) {
  const lab = labCopy('l01');
  mkdirSync(join(lab, 'artifacts', 'L01'), { recursive: true });
  writeFileSync(join(lab, 'artifacts', 'L01', 'prediction.md'), '- `login-email`\n');
  writeFileSync(join(lab, 'artifacts', 'L01', 'test-ideas.md'), ideas);
  const { real } = fakeHomes();
  return runNode('scripts/check-lab.mjs', ['L01'], { cwd: lab, env: cleanEnv({ HOME: real, PATH: `${fakePlaywright(lab)}:${process.env.PATH}` }) });
}
const line = (out, name) => out.split('\n').find((l) => l.includes(name)) ?? '(missing)';

test('check:lab L01: a case ID like ZB-XFER-01 is not a rule citation, and only "## Idea" headings count as ideas', async () => {
  const rules = prdRules(join(REPO, 'PRD.md'));
  for (const r of ['XFER-1', 'XFER-3', 'AUTH-1']) assert.ok(rules.has(r), `PRD.md should define ${r}`);
  const r = await l01Lab([
    '# Test ideas', '',
    '## Idea 1: Minimum transfer', 'Case ZB-XFER-01 checks XFER-1 with `login-submit` first.', '',
    '## Idea 2: Empty sign-in', 'AUTH-1: `login-error` shows the message.', '',
    '## Idea 3: Cents', 'XFER-3 parsing after `login-email-input`.', '',
    '## Summary', 'Three ideas above.', '',
  ].join('\n'));
  assert.match(line(r.stdout, 'at least 3 cited test ideas'), /^PASS .*\(3 found\)/);
  assert.match(line(r.stdout, 'idea 1 cites a real PRD.md rule'), /^PASS /);
  assert.doesNotMatch(r.stdout, /idea 4 /, 'the ## Summary heading must not count as an idea');
});

test('negative control: an idea with no real rule, or with an invented test ID, still fails', async () => {
  const r = await l01Lab([
    '## Idea 1: No rule', 'Uses `login-submit` but cites only ZB-XFER-01 and XFER-99.', '',
    '## Idea 2: Invented ID', 'AUTH-1 with `login-signin-button`.', '',
    '## Idea 3: Fine', 'XFER-1 with `login-error`.', '',
  ].join('\n'));
  assert.match(line(r.stdout, 'idea 1 cites a real PRD.md rule'), /^FAIL /);
  assert.match(line(r.stdout, 'idea 2 cites only real ZincBank contract test IDs'), /^FAIL /);
  assert.match(line(r.stdout, 'idea 3 cites a real PRD.md rule'), /^PASS /);
  assert.equal(r.code, 1);
});

// Review fix B: every cited rule must exist in PRD.md (the pre-P0 strictness); ZB-XFER-01 is still not read as a rule.
test('check:lab L01: an invented rule next to a real one fails and is named; a case ID next to a real rule passes', async () => {
  const r = await l01Lab([
    '## Idea 1: Real and invented', 'XFER-1 and XFER-99 with `login-submit`.', '',
    '## Idea 2: Case ID', 'Case ZB-XFER-01 checks XFER-1 with `login-error`.', '',
    '## Idea 3: Fine', 'AUTH-1 with `login-email-input`.', '',
  ].join('\n'));
  assert.match(line(r.stdout, 'idea 1 cites a real PRD.md rule'), /^FAIL .*XFER-99/);
  assert.match(line(r.stdout, 'idea 2 cites a real PRD.md rule'), /^PASS /);
  assert.match(line(r.stdout, 'idea 3 cites a real PRD.md rule'), /^PASS /);
});

// Review fix E: the agent may not write hooks/** (or .qwen/**), so a sheet that has students patch guard.sh must say "by hand".
test('a sheet that has students patch hooks/guard.sh says they do it by hand in the editor', () => {
  const bad = [];
  for (const file of labDocs()) {
    readFileSync(file, 'utf8').split('\n').forEach((l, i) => {
      if (/hooks\/guard\.sh/.test(l) && /\b(patch|edit|fix|change|modify|rewrite|update)\b/i.test(l) && !/by hand|in the editor/i.test(l)) {
        bad.push(`${relative(REPO, file)}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(bad, []);
});

// Review fix F2: idea headings that counted before P0 still count (## Idea1, ## **Idea 2**, ## Test idea 3); ## Notes does not.
test('check:lab L01 keeps counting idea headings that passed before, but not ## Notes', async () => {
  const r = await l01Lab([
    '## Idea1: one', 'XFER-1 with `login-submit`.', '',
    '## **Idea 2**: two', 'AUTH-1 with `login-error`.', '',
    '## Test idea 3', 'XFER-3 with `login-email-input`.', '',
    '## Notes', 'Nothing here.', '',
  ].join('\n'));
  assert.match(line(r.stdout, 'at least 3 cited test ideas'), /^PASS .*\(3 found\)/);
  assert.doesNotMatch(r.stdout, /idea 4 /);
});
