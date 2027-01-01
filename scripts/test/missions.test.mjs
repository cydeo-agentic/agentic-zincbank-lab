// P1-1 (contract A1): labs/missions.json is the Koozy mission rail (M00-M08) of the live class. `npm run missions:check`
// guards it, and CI runs it through this file: schema, unique ids, the Terminal 1 allowlist, safe fileExists paths,
// receipt labs check-lab grades, npm scripts the texts name, and every command copied verbatim and in order from its lab sheet.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { REPO, cleanEnv, labCopy, runNode, tempDir, templateOnly } from './helpers/lab.mjs';

const CHECK = join(REPO, 'scripts', 'missions-check.mjs');
const FILE = join(REPO, 'labs', 'missions.json');
const real = () => JSON.parse(readFileSync(FILE, 'utf8'));
const check = (args = []) => runNode(CHECK, args, { cwd: REPO, env: cleanEnv() });

/** Run missions:check on a modified copy of the real file. */
async function checkCopy(mutate) {
  const data = real();
  mutate(data);
  const f = join(tempDir('missions'), 'missions.json');
  writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  return check([f]);
}
const steps = (m) => m.missions.flatMap((x) => x.steps.map((s) => ({ ...s, mission: x })));
const firstT1 = (m) => m.missions.flatMap((x) => x.steps).find((s) => s.terminal === 1 && s.command);

test('labs/missions.json passes npm run missions:check', templateOnly, async () => {
  assert.ok(existsSync(FILE), 'labs/missions.json is missing');
  const r = await check();
  assert.equal(r.code, 0, r.out);
  assert.match(r.stdout, /OK: 9 missions/);
});

test('M00-M08 map to L00-L08, every step has a done rule and a label, every mission has a defense', templateOnly, () => {
  const m = real();
  assert.equal(m.schema, 1);
  assert.equal(m.family, 'agentic');
  assert.match(m.contentVersion, /^\d{4}-\d{2}-\d{2}\.\d+$/);
  assert.deepEqual(m.missions.map((x) => `${x.id}:${x.lab}`), [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => `M0${n}:L0${n}`));
  for (const x of m.missions) {
    assert.ok(x.defense?.files?.length > 0 && x.defense?.mutationIdeas?.length > 0, `${x.id} defense`);
    const proofs = x.steps.filter((s) => s.kind === 'proof');
    assert.ok(proofs.length >= 1, `${x.id} has its check:lab proof step`);
    assert.deepEqual(proofs.at(-1).done, { receiptPassed: x.lab });
    for (const s of x.steps) assert.ok(s.done && s.doneLabel, `${s.id} done/doneLabel`);
  }
});

test('red: a Terminal 1 command off the allowlist fails and names the step', templateOnly, async () => {
  for (const bad of ['rm -rf artifacts', 'curl -s https://example.com', 'npm run nope-not-a-script', 'npm run doctor && printenv', 'cat .env', 'cat ~/.cydeo/config.json', 'cydeo -p "hi"']) {
    let id = '';
    const r = await checkCopy((m) => { const s = firstT1(m); id = s.id; s.command = bad; if (s.done.commandOk) s.done.commandOk = bad; });
    assert.equal(r.code, 1, `${bad}: ${r.out}`);
    assert.match(r.stdout, new RegExp(`${id.replace('.', '\\.')}.*(allowlist|not in package\\.json|shell operator|sensitive)`), `${bad}: ${r.stdout}`);
  }
});

test('red: a node command naming a script file that does not exist fails', templateOnly, async () => {
  const r = await checkCopy((m) => { const s = firstT1(m); s.command = 'node scripts/no-such-file.mjs'; if (s.done.commandOk) s.done.commandOk = s.command; });
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /scripts\/no-such-file\.mjs does not exist/);
});

test('red: a missing missions file fails with a clear line', templateOnly, async () => {
  const r = await check([join(tempDir('missions-missing'), 'missions.json')]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /not found/);
});

test('red: malformed JSON fails with a clear line', templateOnly, async () => {
  const f = join(tempDir('missions-bad'), 'missions.json');
  writeFileSync(f, '{ "schema": 1, ');
  const r = await check([f]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /not valid JSON/);
});

test('red: a sensitive or non-workspace fileExists path fails', templateOnly, async () => {
  for (const p of ['.env', '.env.local', '~/.cydeo/config.json', '/home/codespace/.cydeo/config.json', '../outside.md', '.cydeo/qwen-home/x']) {
    const r = await checkCopy((m) => { steps(m).find((s) => s.done.fileExists).mission.steps.find((s) => s.done.fileExists).done.fileExists = p; });
    assert.equal(r.code, 1, `${p}: ${r.out}`);
    assert.match(r.stdout, /fileExists/, p);
  }
});

test('red: duplicate step ids, an ungraded receipt lab and a bad kind/terminal pair fail', templateOnly, async () => {
  let r = await checkCopy((m) => { m.missions[2].steps[1].id = m.missions[2].steps[0].id; });
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /duplicate id/);
  r = await checkCopy((m) => { m.missions[0].steps.at(-1).done = { receiptPassed: 'L77' }; });
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /L77.*check-lab/);
  r = await checkCopy((m) => { const s = m.missions[1].steps.find((x) => x.kind === 'agent_prompt'); s.terminal = 1; });
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /agent_prompt.*terminal 2/);
});

test('red: a command that is not copied from its lab sheet, or out of order, fails', templateOnly, async () => {
  let r = await checkCopy((m) => { const s = m.missions[1].steps.find((x) => x.kind === 'agent_prompt' && x.command); s.command += ' Also invent five more ideas.'; });
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /not found in labs\/L01/);
  r = await checkCopy((m) => { const st = m.missions[0].steps; const a = st.findIndex((s) => s.command === 'cydeo login'); const b = st.findIndex((s) => s.command === 'npm run doctor'); [st[a], st[b]] = [st[b], st[a]]; });
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /order/);
});

test('done rules that a failed or ungraded run cannot satisfy: M07 eval grade uses commandOk', templateOnly, () => {
  const step = (m, cmd) => real().missions[m].steps.find((s) => s.command === cmd);
  assert.deepEqual(step(7, 'npm run eval:grade').done, { commandOk: 'npm run eval:grade' }, 'eval:grade exits 0 only when calibrated; a Not graded report must not advance the rail');
});

test('M01: the blind run is typed by hand (a subshell line Koozy cannot run), then the prediction is read', templateOnly, () => {
  const [folder, blind, read] = real().missions[1].steps;
  assert.equal(folder.command, 'mkdir -p artifacts/L01 /tmp/blind');
  assert.equal(blind.command, undefined, 'the shell line has operators, so the card points to the lab sheet');
  assert.deepEqual(blind.done, { manual: true }, 'a failed blind run still leaves an empty prediction.md: only the student can tell');
  assert.equal(read.command, 'cat artifacts/L01/prediction.md');
});

test('red: a text that names an npm script the lab does not have fails', templateOnly, async () => {
  for (const field of ['body', 'say']) {
    const r = await checkCopy((m) => { m.missions[1].steps[0][field] = 'Fell behind? Run npm run no-such-script first.'; });
    assert.equal(r.code, 1, `${field}: ${r.out}`);
    assert.match(r.stdout, new RegExp(`M01\\.S1: ${field} names npm run no-such-script, which is not in package\\.json`));
  }
});

test('a student who wrote notes into an older sheet keeps it: the check reads the new sheet npm run update saved beside it', templateOnly, async () => {
  const dir = labCopy('missions-kept');
  const sheet = join(dir, 'labs', readdirSync(join(dir, 'labs')).find((f) => /^L02-.*\.md$/.test(f)));
  const newest = readFileSync(sheet, 'utf8');
  writeFileSync(sheet, `${newest.replaceAll('npm run gate:prove', 'npm run gate')}\nMy own note.\n`);
  const checkIn = () => runNode(join(dir, 'scripts', 'missions-check.mjs'), [], { cwd: dir, env: cleanEnv() });
  const alone = await checkIn();
  assert.match(alone.stdout, /M02\.S5: command not found in labs\/L02/, 'control: the old sheet alone does not have the command');
  writeFileSync(`${sheet}.update`, newest);
  const r = await checkIn();
  assert.equal(r.code, 0, r.out);
});

test('negative control: an unchanged copy passes', templateOnly, async () => {
  const r = await checkCopy(() => {});
  assert.equal(r.code, 0, r.out);
});

test('no agent prompt on the rail asks the agent to write under labs/ (students get labs/ from npm run update)', templateOnly, () => {
  const writes = steps(real()).filter((s) => s.terminal === 2 && s.command && /\b(write|edit|create|save|add|modify|update|append)\b[^.\n]{0,80}\blabs\//i.test(s.command));
  assert.deepEqual(writes.map((s) => s.id), []);
});
