#!/usr/bin/env node
/**
 * Session 7 Calibrated Agent Eval Grader. Run: npm run eval:grade
 * Compares human labels (evals/human-labels.json) against judge labels (evals/judge-labels.json)
 * on the 6-case ZincBank golden triage/defect dataset and writes evals/eval-report.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { SELF_PACED } from './lib/self-paced.mjs';

const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const golden = readJson('labs/data/eval-golden-6.json');
const human = readJson('evals/human-labels.json');
const judge = readJson('evals/judge-labels.json');

if (!golden) { console.log('Missing labs/data/eval-golden-6.json'); process.exit(1); }
if (!human) {
  console.log(`Missing evals/human-labels.json. Label the 6 cases first (${SELF_PACED
    ? 'copy evals/human-labels.starter.json to that name and write PASS or FAIL for each case'
    : 'see labs/L07-self-healing-loops-evals.md'}).`);
  process.exit(1);
}
if (!judge) { console.log('Missing evals/judge-labels.json. Let the AI judge label the same 6 cases first: npm run eval:judge'); process.exit(1); }

const byId = (arr) => new Map((Array.isArray(arr) ? arr : arr.cases ?? []).map((x) => [String(x.id).toUpperCase(), x]));
const hMap = byId(human);
const jMap = byId(judge);

let agreed = 0;
let humanPass = 0;
let judgePass = 0;
const rows = [];

for (const g of golden) {
  const id = String(g.id).toUpperCase();
  const hv = String(hMap.get(id)?.verdict ?? 'MISSING').toUpperCase();
  const jv = String(jMap.get(id)?.verdict ?? 'MISSING').toUpperCase();
  const match = hv === jv && (hv === 'PASS' || hv === 'FAIL');
  if (match) agreed++;
  if (hv === 'PASS') humanPass++;
  if (jv === 'PASS') judgePass++;
  rows.push(`| ${id} | ${g.scenario} | ${hv} | ${jv} | ${match ? 'AGREE' : 'DISAGREE'} |`);
}

const total = golden.length;
const agreementPct = Math.round((agreed / total) * 100);
const passRatePct = Math.round((humanPass / total) * 100);
const judgePassPct = Math.round((judgePass / total) * 100);

const md = [
  '# Calibrated Agent Eval Report (ZincBank Triage & Defect Quality)',
  '',
  `Generated: ${new Date().toISOString()}`,
  '',
  `- **Golden Dataset:** ${total} ZincBank cases (\`labs/data/eval-golden-6.json\`)`,
  `- **Human–Judge Agreement:** **${agreed}/${total} (${agreementPct}%)** ${agreementPct >= 83 ? '(CALIBRATED)' : '(NEEDS RUBRIC REFINEMENT)'}`,
  `- **Human Pass Rate:** ${humanPass}/${total} (${passRatePct}%)`,
  `- **Judge Pass Rate:** ${judgePass}/${total} (${judgePassPct}%)`,
  '',
  '| Case | Scenario | Human | Judge | Calibration |',
  '|---|---|---|---|---|',
  ...rows,
  '',
].join('\n');

mkdirSync('evals', { recursive: true });
writeFileSync('evals/eval-report.md', md);
console.log(md);
if (existsSync('labs/data/eval-golden-6.answers.json')) console.log('Now compare your reasons with ours: labs/data/eval-golden-6.answers.json\n');
process.exit(agreementPct >= 83 ? 0 : 1);
