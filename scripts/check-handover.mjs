#!/usr/bin/env node
/**
 * Session 3 (L03) deterministic handover check. Run: npm run check:handover
 * Verifies HANDOVER.md exists, has structured sections, and that artifacts/L03/post-clear-report.md
 * carries forward exact ZincBank Case IDs & PRD rule IDs verbatim after `/clear`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { SELF_PACED } from './lib/self-paced.mjs';

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

const handover = read('HANDOVER.md');
const report = read('artifacts/L03/post-clear-report.md');
const idRe = /\b(?:ZB-[A-Z0-9]+-\d+|TC-\d+)\b/g;
const ruleRe = /\b(?:AUTH|APPLY|DASH|ACCT|XFER|BILL|P2P|SCHED|CARD|TXN|STMT|PROF|SEC)-\d+\b/g;

check('HANDOVER.md exists (>= 200 chars)', handover.length >= 200, `${handover.length} chars`);
const hIds = [...new Set(handover.match(idRe) ?? [])];
const hRules = [...new Set(handover.match(ruleRe) ?? [])];
check('HANDOVER.md carries exact ZincBank case IDs', hIds.length >= 1, hIds.join(', ') || 'none');
check('HANDOVER.md cites exact PRD rule IDs', hRules.length >= 1, hRules.join(', ') || 'none');

check('artifacts/L03/post-clear-report.md exists (written after /clear)', report.length >= 150, `${report.length} chars`);
const matchedIds = hIds.filter((id) => report.includes(id));
const matchedRules = hRules.filter((r) => report.includes(r));
check('post-clear session preserved every case ID verbatim from HANDOVER.md', hIds.length > 0 && matchedIds.length === hIds.length,
  `${matchedIds.length}/${hIds.length} matched (${matchedIds.join(', ')})`);
check('post-clear session preserved PRD rule IDs verbatim', hRules.length > 0 && matchedRules.length >= 1,
  `${matchedRules.length}/${hRules.length} matched (${matchedRules.join(', ')})`);

console.log(`\n${SELF_PACED ? '' : 'Session 3 · '}Clean Shift-Change Handover Proof\n`);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
const fails = results.filter((r) => !r.ok).length;
console.log(`\n${fails ? `${fails} check(s) failed.` : 'All handover proof present.'}\n`);
process.exit(fails ? 1 : 0);
