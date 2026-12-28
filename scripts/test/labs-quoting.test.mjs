// P0-1: every `cydeo -p "..."` / `cydeo -p '...'` prompt in labs/ must reach the model exactly as written.
// In double quotes bash expands $5, $0, $1 ... so "$5,000.00" arrives as ",000.00".
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { REPO, templateOnly } from './helpers/lab.mjs';

function labDocs(dir = join(REPO, 'labs')) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return labDocs(full);
    return e.name.endsWith('.md') ? [full] : [];
  });
}

/** Every cydeo -p prompt: { where, quote, raw, text } (raw keeps the shell quoting, text is what the model should get). */
export function cydeoPrompts(files = labDocs()) {
  const out = [];
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    const lineOf = (i) => src.slice(0, i).split('\n').length;
    for (const m of src.matchAll(/cydeo -p ("((?:[^"\\]|\\.)*)"|'((?:[^']|'\\'')*)')/g)) {
      const double = m[2] !== undefined;
      out.push({
        where: `${relative(REPO, file)}:${lineOf(m.index)}`,
        quote: double ? '"' : "'",
        raw: m[1],
        text: double ? m[2].replace(/\\([$`"\\])/g, '$1') : m[3].replace(/'\\''/g, "'"),
      });
    }
  }
  return out;
}

const DOLLAR_DIGIT = /(^|[^\\])\$\d/;
const amounts = (s) => s.match(/\$\d[\d,]*(?:\.\d+)?/g) ?? [];
const bashPrintf = (raw) => spawnSync('bash', ['-c', `printf %s ${raw}`], { encoding: 'utf8' });

test('the extractor finds the lab prompts (L01 blind run, L03 acts 1-2, L04 A/B)', templateOnly, () => {
  const where = cydeoPrompts().map((p) => p.where.split(':')[0]);
  for (const f of ['labs/L01-grounding-and-proof.md', 'labs/L03-context-and-handover.md', 'labs/L04-skills-mcp-trust.md']) {
    assert.ok(where.includes(f), `no cydeo -p prompt found in ${f}`);
  }
});

test('no double-quoted cydeo -p prompt contains $<digit> (bash would expand it)', () => {
  const bad = cydeoPrompts().filter((p) => p.quote === '"' && DOLLAR_DIGIT.test(p.raw));
  assert.deepEqual(bad.map((p) => `${p.where}: ${amounts(p.text).join(' ')}`), []);
});

test('every dollar amount in a cydeo -p prompt survives bash unchanged', templateOnly, () => {
  const withMoney = cydeoPrompts().filter((p) => amounts(p.text).length);
  assert.ok(withMoney.length > 0, 'expected at least one prompt with a dollar amount (L03 act 2)');
  for (const p of withMoney) {
    assert.equal(p.quote, "'", `${p.where}: a prompt with dollar amounts must be single-quoted`);
    const r = bashPrintf(p.raw);
    assert.equal(r.status, 0, `${p.where}: bash failed: ${r.stderr}`);
    assert.equal(r.stdout, p.text, `${p.where}: bash changed the prompt`);
    for (const a of amounts(p.text)) assert.ok(r.stdout.includes(a), `${p.where}: ${a} did not survive bash`);
  }
});

test('negative control: the L01 blind run and an escaped \\$5 pass', templateOnly, () => {
  const l01 = cydeoPrompts().find((p) => p.where.startsWith('labs/L01-grounding-and-proof.md'));
  assert.ok(l01, 'L01 blind-run prompt not found');
  assert.equal(DOLLAR_DIGIT.test(l01.raw), false);
  assert.equal(bashPrintf(l01.raw).stdout, l01.text);
  const escaped = '"It costs \\$5.00 today"';
  assert.equal(DOLLAR_DIGIT.test(escaped), false);
  assert.equal(bashPrintf(escaped).stdout, 'It costs $5.00 today');
});
