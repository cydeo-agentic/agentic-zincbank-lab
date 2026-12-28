#!/usr/bin/env node
/**
 * The AI judge for the 6-case eval. Run: npm run eval:judge   (one request on your AI budget)
 * Asks `cydeo -p` for PASS or FAIL on each case and writes evals/judge-labels.json, which `npm run eval:grade` compares
 * with your own labels.
 * The judge works alone: it starts in an empty folder and gets the cases, the bank's rules and labs/data/eval-rubric.md.
 * It never sees your labels or the answers. A reply that does not label all 6 cases is refused, and nothing is written.
 * ZB_CYDEO replaces `cydeo`; it exists for the lab's own unit tests only.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { casesOf, jsonIn, prdRules } from './lib/pipeline.mjs';

const OUT = 'evals/judge-labels.json';
const cases = JSON.parse(readFileSync('labs/data/eval-golden-6.json', 'utf8'));
const stop = (why) => {
  console.log(`\nNO LABELS: ${why} Nothing was written. Run npm run eval:judge again.\n`);
  process.exit(1);
};

const prompt = [
  `You are the judge. A junior QA agent wrote the ${cases.length} bug reports below about ZincBank, a practice bank. Grade each report PASS or FAIL.`,
  readFileSync('labs/data/eval-rubric.md', 'utf8').trim(),
  `The rules in PRD.md:\n${[...prdRules()].map(([id, text]) => `- ${id}: ${text}`).join('\n')}`,
  `The reports:\n${JSON.stringify(cases.map(({ id, scenario, agentOutput }) => ({ id, scenario, agentOutput })), null, 2)}`,
  'Everything you need is in this message, so do not open or search any file. Answer with one JSON list and nothing else:',
  '[{"id":"EVAL-01","verdict":"PASS or FAIL","reason":"one short sentence"}]',
].join('\n\n');

console.log(`Asking the judge about ${cases.length} cases. This takes about a minute.`);
const [cmd, ...args] = (process.env.ZB_CYDEO ?? 'cydeo').split(' ');
const r = spawnSync(cmd, [...args, '-p', prompt], {
  cwd: mkdtempSync(join(tmpdir(), 'eval-judge-')),
  env: { ...process.env, CYDEO_MODE: '' },
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  timeout: 300_000,
  maxBuffer: 16 * 1024 * 1024,
});
if (r.error || r.status !== 0) stop(`the judge did not answer (${r.error?.message ?? `exit ${r.status}`}).${r.stderr ? `\n${r.stderr.trim().slice(-600)}\n` : ''}`);

const labels = new Map(casesOf(jsonIn(r.stdout)).map((l) => [String(l?.id).toUpperCase(), l]));
if (!labels.size) stop('there is no list of labels in the judge\'s answer.');
const result = cases.map(({ id }) => {
  const label = labels.get(id);
  if (!label) stop(`the judge left out ${id}.`);
  const verdict = String(label.verdict).trim().toUpperCase();
  if (verdict !== 'PASS' && verdict !== 'FAIL') stop(`the judge wrote "${label.verdict}" for ${id}, not PASS or FAIL.`);
  return { id, verdict, reason: String(label.reason ?? '') };
});

mkdirSync('evals', { recursive: true });
writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
for (const l of result) console.log(`${l.id}  ${l.verdict}  ${l.reason}`);
console.log(`\nSaved ${OUT}. Now compare it with your own labels: npm run eval:grade\n`);
