#!/usr/bin/env node
/**
 * L02 proof that the deterministic gate blocked a fixed wait. Run: npm run gate:prove
 * Runs `npm run gate` and shows its output. Saves that output to artifacts/L02/gate-blocked.txt only when the gate
 * failed AND named playwright/no-wait-for-timeout (or waitForTimeout, as check:lab L02 accepts). A proof you already have
 * is never replaced.
 * Exit 0 when a valid proof exists after the run, 1 otherwise (with a one-line reason).
 * (`npm run gate 2>&1 | tee ...` rewrote the file on every run, so one clean re-run erased the proof.)
 * LAB_TEST_GATE_CMD replaces `npm run gate`; it exists for the lab's own unit tests only.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { SELF_PACED } from './lib/self-paced.mjs';

const STEP = SELF_PACED ? '' : ' (step 2)'; // a step of the live-class sheet L02
const PROOF = 'artifacts/L02/gate-blocked.txt';
const RULE = 'no-wait-for-timeout';
const isProof = (text) => /no-wait-for-timeout|waitForTimeout/.test(text); // the same pattern check:lab L02 accepts
const hadProof = existsSync(PROOF) && isProof(readFileSync(PROOF, 'utf8'));

const testCmd = process.env.LAB_TEST_GATE_CMD;
const gate = testCmd
  ? spawnSync(testCmd, { shell: true, encoding: 'utf8' })
  : spawnSync('npm', ['run', 'gate'], { encoding: 'utf8' });
const out = `${gate.stdout ?? ''}${gate.stderr ?? ''}${gate.error ? `${gate.error.message}\n` : ''}`;
const code = gate.status ?? 1;
process.stdout.write(out);

if (hadProof) {
  console.log(`\nPROOF KEPT: ${PROOF} already shows the gate blocking playwright/${RULE}. This run (exit ${code}) changed nothing.`);
  process.exit(0);
}
if (code !== 0 && isProof(out)) {
  mkdirSync(dirname(PROOF), { recursive: true });
  writeFileSync(PROOF, `$ npm run gate   (exit ${code} at ${new Date().toISOString()})\n\n${out}`);
  console.log(`\nPROOF SAVED: ${PROOF}. The gate blocked the fixed wait (playwright/${RULE}).`);
  if (SELF_PACED) console.log('L02 is only a folder name. It is not a lesson and not a layer of your harness.');
  process.exit(0);
}
console.log(code === 0
  ? `\nNO PROOF: the gate passed, so nothing was blocked. Have the agent add the waitForTimeout${STEP}, then run npm run gate:prove again.`
  : `\nNO PROOF: the gate failed, but not on playwright/${RULE}. Fix those errors, add the wait${STEP}, then run npm run gate:prove again.`);
process.exit(1);
