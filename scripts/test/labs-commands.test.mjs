// P0-2: every command a lab sheet tells students to run must work at that point in the course.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import test from 'node:test';
import { REPO, templateOnly } from './helpers/lab.mjs';

function labDocs(dir = join(REPO, 'labs')) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return labDocs(full);
    return e.name.endsWith('.md') ? [full] : [];
  });
}

const scripts = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).scripts;
/** Course position of a sheet: L04-... -> 4, S2-... -> 2, anything else -> null. */
const stageOf = (file) => { const m = basename(file).match(/^[LS](\d{1,2})[-.]/); return m ? Number(m[1]) : null; };
const numbered = labDocs().filter((f) => stageOf(f) !== null);

function occurrences(re) {
  return labDocs().flatMap((file) => {
    const src = readFileSync(file, 'utf8');
    return [...src.matchAll(re)].map((m) => ({ file, m, where: `${relative(REPO, file)}:${src.slice(0, m.index).split('\n').length}` }));
  });
}

/** The spec file `npm run spec -- <target>` needs (scripts/spec.mjs resolution), or null when it is a free-text filter. */
function specNeeds(target) {
  if (existsSync(join(REPO, 'cases', `${target}.json`))) return `tests/${target}.spec.ts`;
  if (/^L\d\d$/i.test(target)) return `tests/lab/${target.toUpperCase()}/`;
  return null;
}
/** Paths a sheet has students (or their agent) create: "Write tests/...", "... into tests/...". A mere mention does not count. */
const createdBy = (file) => [...readFileSync(file, 'utf8').matchAll(/\b(?:write|create|into)\s+`?(tests\/[\w./-]+)/gi)].map((m) => m[1]);
/** A path exists at stage n if it ships with the lab or a sheet at or before n creates it (a folder counts when a file in it is created). */
const existsAtStage = (path, n) => existsSync(join(REPO, path))
  || numbered.some((f) => stageOf(f) <= n && createdBy(f).some((c) => c === path || (path.endsWith('/') && c.startsWith(path))));

test('every `npm run <script>` in labs/ is a script in package.json', templateOnly, () => {
  const found = occurrences(/\bnpm run (?:--silent\s+)?([a-z][\w.-]*(?::[\w.-]+)*)/g); // `npm run spec:*` (a permission pattern) -> spec
  assert.ok(found.length > 20, 'expected the lab sheets to mention many npm scripts');
  assert.deepEqual(found.filter(({ m }) => !scripts[m[1]]).map(({ m, where }) => `${where}: npm run ${m[1]}`), []);
});

test('every `node scripts/<file>.mjs` in labs/ exists', () => {
  const found = occurrences(/\bnode (scripts\/[\w./-]+\.mjs)/g);
  assert.deepEqual(found.filter(({ m }) => !existsSync(join(REPO, m[1]))).map(({ m, where }) => `${where}: ${m[1]}`), []);
});

test('every `npm run spec -- <target>` names a spec that exists at that lab\'s stage', () => {
  const bad = [];
  for (const { file, m, where } of occurrences(/\bnpm run spec -- ([\w.-]+)/g)) {
    const n = stageOf(file);
    const need = specNeeds(m[1]);
    if (n === null || !need) continue;
    if (!existsAtStage(need, n)) bad.push(`${where}: npm run spec -- ${m[1]} needs ${need}, which no sheet up to stage ${n} creates`);
  }
  assert.deepEqual(bad, []);
});

test('negative control: L02\'s `npm run spec -- L02` resolves at stage 2', templateOnly, () => {
  const l02 = occurrences(/\bnpm run spec -- (L02)\b/g).filter(({ file }) => stageOf(file) === 2);
  assert.ok(l02.length > 0, 'L02 sheet should run npm run spec -- L02');
  assert.equal(specNeeds('L02'), 'tests/lab/L02/');
  assert.equal(existsAtStage('tests/lab/L02/', 2), true);
  assert.equal(existsAtStage('tests/profile.spec.ts', 4), false, 'the stage model must still see that profile.spec.ts arrives in L06');
});

test('a sheet that says "same prompt" really repeats the prompt', () => {
  const bad = [];
  for (const file of labDocs()) {
    const src = readFileSync(file, 'utf8');
    const prompts = [...src.matchAll(/cydeo -p ("((?:[^"\\]|\\.)*)"|'((?:[^']|'\\'')*)')/g)].map((m) => ({ at: m.index, text: m[2] ?? m[3] }));
    for (const claim of src.matchAll(/same prompt/gi)) {
      const before = prompts.filter((p) => p.at < claim.index).at(-1);
      const after = prompts.find((p) => p.at > claim.index);
      if (before && after && before.text !== after.text) bad.push(`${relative(REPO, file)}:${src.slice(0, claim.index).split('\n').length}`);
    }
  }
  assert.deepEqual(bad, []);
});
