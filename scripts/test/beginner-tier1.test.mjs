// What a complete beginner sees and does in the self-paced repo. Each test names the brick it protects.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { initTier1 } from '../stage.mjs';
import { REPO, cleanEnv, fakeBin, labCopy, mockServer, run, runNode, tempDir, templateOnly } from './helpers/lab.mjs';

const ticks = (s) => [...s.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
const readJson = (...parts) => JSON.parse(readFileSync(join(...parts), 'utf8'));
const lineCount = (s) => s.trimEnd().split('\n').length;

function tier1Repo() {
  const dir = tempDir('tier1');
  initTier1({ dir, sourceRoot: REPO });
  return dir;
}

// --- Tier 1: what is on the screen -------------------------------------------------------------------------------

test('T1-08: the Explorer shows exactly six items, and the manifest lists the same six', () => {
  const dir = tier1Repo();
  const hidden = readJson(dir, '.vscode', 'settings.json')['files.exclude'];
  const shown = readdirSync(dir).filter((name) => hidden[name] !== true).sort();
  assert.deepEqual(shown, ['CONTRACT-ONE-PAGE.md', 'PRD.md', 'README.md', 'labs', 'package.json', 'tests']);
  const listed = readJson(REPO, '.cydeo', 'stages', 'manifest.json').stages['tier-1-starter'].visibleExplorerItems;
  assert.deepEqual(listed.map((p) => p.split('/')[0]).sort(), shown);
});

test('T1-08/T1-09: the README a beginner opens is short and names only things they can see and run', templateOnly, () => {
  const dir = tier1Repo();
  const readme = readFileSync(join(dir, 'README.md'), 'utf8');
  assert.ok(lineCount(readme) <= 20, `README has ${lineCount(readme)} lines`);

  const hidden = readJson(dir, '.vscode', 'settings.json')['files.exclude'];
  const files = ticks(readme).filter((t) => /\.\w+$/.test(t));
  assert.ok(files.length >= 5, `expected the README to explain the files, found ${files.join(', ') || 'none'}`);
  for (const f of files) {
    assert.doesNotThrow(() => readFileSync(join(dir, f)), `README names ${f}, which is not in the Tier 1 repo`);
    assert.notEqual(hidden[f.split('/')[0]], true, `README names ${f}, which the Explorer hides`);
  }
  const { scripts } = readJson(dir, 'package.json');
  for (const [, name] of readme.matchAll(/npm run ([\w:-]+)/g)) assert.ok(scripts[name], `README names npm run ${name}, which Tier 1 does not have`);

  const tooEarly = readme.match(/\b(?:IDOR|BOLA|STLC|MCP|RTM|headless|harness|red-team\w*|traceability|agents?|session \d)\b/i);
  assert.equal(tooEarly?.[0], undefined, 'README uses a word the student has not met yet');
});

test('T1-06: the one-page contract fits one page and lists only names from the full contract', templateOnly, () => {
  const page = readFileSync(join(tier1Repo(), 'CONTRACT-ONE-PAGE.md'), 'utf8');
  const full = new Set(ticks(readFileSync(join(REPO, '.cydeo', 'contract.md'), 'utf8')));
  const ids = ticks(page).filter((t) => /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(t) && t !== 'data-testid');
  assert.deepEqual(ids.filter((id) => !full.has(id)), [], 'names that the full contract does not have');
  assert.equal(new Set(ids).size, ids.length, 'a name is listed twice');
  for (const id of ['login-email-input', 'login-submit', 'login-error', 'transfer-amount', 'transfer-result']) assert.ok(ids.includes(id), `missing ${id}`);
  assert.ok(lineCount(page) <= 60, `the page has ${lineCount(page)} lines`);
  assert.doesNotMatch(page, /admin|seed|hazard|reset|supabase/i, 'the student page must not carry the admin part of the full contract');
});

test('T1-04 to T1-06: the checker points a self-paced student to the lab card in Hive, and only for these three', templateOnly, async () => {
  const say = async (dir, id) => {
    const r = await runNode('scripts/check-brick.mjs', [id, '--no-sync'], { cwd: dir, env: cleanEnv() });
    assert.match(r.stdout, /^FAIL {2}/m, `${id} did not run: ${r.out}`);
    return r.stdout;
  };
  const own = tempDir('card');
  initTier1({ dir: own, sourceRoot: REPO, linkNodeModules: true });
  const card = /Answer this lesson on the lab card in Hive\. It needs no file here\./;
  for (const id of ['T1-04', 'T1-05', 'T1-06']) assert.match(await say(own, id), card, id);
  assert.doesNotMatch(await say(own, 'T1-10'), card);
  assert.match(await say(own, 'T1-10'), /1 check\(s\) missing\. Fix and re-run\./);
  assert.doesNotMatch(await say(labCopy(), 'T1-05'), card, 'the live class has no such card');
});

// --- Tier 1: what the terminal says before the student has signed in ------------------------------------------------

/** A folder where the doctor finds everything except a sign-in. Playwright, npm and the bank are stand-ins. */
function doctorFolder({ selfPaced }) {
  const dir = tempDir('doctor');
  cpSync(join(REPO, 'scripts'), join(dir, 'scripts'), { recursive: true });
  cpSync(join(REPO, '.devcontainer'), join(dir, '.devcontainer'), { recursive: true });
  const pw = join(dir, 'node_modules', '@playwright', 'test');
  mkdirSync(pw, { recursive: true });
  writeFileSync(join(pw, 'package.json'), JSON.stringify({ name: '@playwright/test', type: 'module', exports: './index.js' }));
  writeFileSync(join(pw, 'index.js'), `const page = { goto: async () => {}, getByTestId: () => ({ waitFor: async () => {} }) };
export const chromium = { executablePath: () => ${JSON.stringify(process.execPath)}, launch: async () => ({ newPage: async () => page, close: async () => {} }) };\n`);
  mkdirSync(join(dir, 'node_modules', '@modelcontextprotocol', 'sdk'), { recursive: true });
  if (selfPaced) {
    mkdirSync(join(dir, '.cydeo'));
    writeFileSync(join(dir, '.cydeo', 'stage.json'), JSON.stringify({ stage: 'tier-1-starter' }));
  }
  const bin = join(dir, 'fake-bin');
  fakeBin(bin, 'npm', "console.log(JSON.stringify({ dependencies: { '@cydeo/cli': { version: '0.1.6' } } }));");
  fakeBin(bin, 'npx', '');
  fakeBin(bin, 'sudo', '');
  return { dir, PATH: `${bin}:${process.env.PATH}` };
}

async function runDoctor(t, { selfPaced, health = 200, args = ['--brief'] }) {
  const bank = await mockServer((r) => (r.url === '/api/health' ? { status: health, json: { data: { supabase: 'ok' } } } : { status: 401, json: {} }));
  t.after(() => bank.close());
  const { dir, PATH } = doctorFolder({ selfPaced });
  const r = await runNode('scripts/doctor.mjs', args, { cwd: dir, env: cleanEnv({ PATH, BASE_URL: bank.url, ZINCTM_URL: bank.url }) });
  return { r, report: readJson(dir, 'artifacts', args.includes('--brief') ? 'doctor-attach.json' : 'doctor.json') };
}

const failsOf = (report) => report.results.filter((x) => x.status === 'FAIL').map((x) => x.name);

test('T1-07: before the first sign-in the lab says "that is normal", and its saved result still says FAIL', async (t) => {
  const { r, report } = await runDoctor(t, { selfPaced: true });
  assert.deepEqual(failsOf(report), ['AI Lab login'], r.out);
  assert.equal(report.verdict, 'FAIL');
  assert.equal(r.code, 1);
  assert.match(r.stdout, /not signed in yet\. That's normal until lesson T1-14\./i);
  assert.doesNotMatch(r.stdout, /FAIL|Run:/);
});

test('negative control: a real problem still says FAIL, and the live class keeps its own line', async (t) => {
  const down = await runDoctor(t, { selfPaced: true, health: 503 });
  assert.deepEqual(failsOf(down.report), ['AI Lab login', 'ZincBank live']);
  assert.match(down.r.stdout, /ZincBank doctor: FAIL: .* Run: npm run doctor/);
  const live = await runDoctor(t, { selfPaced: false });
  assert.deepEqual(failsOf(live.report), ['AI Lab login']);
  assert.match(live.r.stdout, /ZincBank doctor: FAIL: .* Run: npm run doctor/);
});

test('T1-15: the full doctor report never sends a self-paced student to a live-class session', async (t) => {
  const own = await runDoctor(t, { selfPaced: true, health: 503, args: [] });
  assert.match(own.r.stdout, /ZincBank funder login\s+not set yet \(lesson T1-14 sets it up\)/);
  assert.doesNotMatch(own.r.stdout, /\bS[0-9]\b|session \d|L00/i);
  const live = await runDoctor(t, { selfPaced: false, health: 503, args: [] });
  assert.match(live.r.stdout, /needed in S6 for transfers\/billpay\/p2p/);
});

test('T1-07: after setup a self-paced student is sent back to the lesson, not to live-class steps', async () => {
  const setup = async (selfPaced) => {
    const { dir, PATH } = doctorFolder({ selfPaced });
    return run('bash', ['.devcontainer/post-create.sh'], { cwd: dir, env: cleanEnv({ PATH }) });
  };
  const own = await setup(true);
  assert.equal(own.code, 0, own.out);
  const last = own.stdout.slice(own.stdout.indexOf('Setup finished'));
  assert.match(last, /^Setup finished/);
  assert.match(last, /Go back to your lesson/);
  assert.doesNotMatch(last, /session \d|cydeo login|npm run/i);
  const live = await setup(false);
  assert.equal(live.code, 0, live.out);
  assert.match(live.stdout, /funder WARN is normal until Session 6/);
});
