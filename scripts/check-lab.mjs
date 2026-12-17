#!/usr/bin/env node
/**
 * Deterministic Lab Proof Checker (L00 through L08).
 * Run: npm run check:lab -- <L00|L01|L02|L03|L04|L05|L06|L07|L08> [--core]
 * Reads ONLY independent system/runtime artifacts (doctor.json, agent traces, AST spec checks,
 * hooks.log, ZincTM API) — never trusts an agent's prose summary.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { withBrowsersPath } from './lib/env.mjs';
import { agentDefinitions, agentSessions, allSubagentRuns, finalText, isWriteTool, mcpCalls, skillsLoaded } from './lib/agent-trace.mjs';
import { P, caseProblems, casesOf, contractCatalog, defectsOf, isContractId, jsonIn, prdRules, readAgentJson, verdictsOf } from './lib/pipeline.mjs';
import { OUT_DIR, parseSpec, specFiles, unsafeReasons } from './lib/specs.mjs';
import { healGate } from './heal-check.mjs';
import { zinctmSession } from './lib/zinctm.mjs';

const args = process.argv.slice(2);
const core = args.includes('--core');
const lab = (args.find((a) => !a.startsWith('-')) ?? '').toUpperCase();
const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const mtime = (p) => (existsSync(p) ? statSync(p).mtimeMs : 0);
const ticks = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const isTestId = (s) => /^[a-z0-9]+(-[a-z0-9]+)+$/.test(s) && !/^(zbtest|e2e|data-testid)/.test(s);
const catalog = contractCatalog();
const rules = prdRules();
const ruleMatch = (text) => [...new Set(String(text ?? '').match(/\b(AUTH|APPLY|DASH|ACCT|XFER|BILL|P2P|SCHED|CARD|TXN|STMT|PROF|SEC)-\d+\b/g) ?? [])];
/** L01: rule IDs cited in text. A case ID such as ZB-XFER-01 is not a rule citation (no XFER-01 read out of it). */
const citedRules = (text) => [...new Set(String(text ?? '').match(/(?<![\w-])(?:AUTH|APPLY|DASH|ACCT|XFER|BILL|P2P|SCHED|CARD|TXN|STMT|PROF|SEC)-\d+\b/g) ?? [])];

function l00() {
  const doc = read('artifacts/doctor.json');
  // Written only by a full `npm run doctor` (the attach-time --brief run writes artifacts/doctor-attach.json).
  check('artifacts/doctor.json exists', Boolean(doc), doc ? '' : 'run: npm run doctor');
  if (!doc) return;
  const d = JSON.parse(doc);
  check('doctor verdict is PASS', d.verdict === 'PASS', `${d.fails} fail, ${d.warns} warn, ${d.target ?? ''}`);
}

function l01() {
  const pred = read('artifacts/L01/prediction.md');
  check('artifacts/L01/prediction.md exists (blind run)', Boolean(pred));
  if (pred) {
    const predicted = [...new Set(ticks(pred).filter(isTestId))];
    const invented = predicted.filter((id) => !isContractId(id, catalog));
    console.log(`Blind run: predicted ${predicted.length} test IDs; ${invented.length} do not exist${invented.length ? ` (${invented.join(', ')})` : ''}.`);
  }
  const ideas = read('artifacts/L01/test-ideas.md');
  check('artifacts/L01/test-ideas.md exists (grounded run)', Boolean(ideas));
  // Ideas are "## " sections whose heading mentions an idea (## Idea 1, ## Idea1, ## **Idea 1**, ## Test idea 1); ## Notes is not.
  const blocks = ideas.split(/^## /m).slice(1).filter((b) => /\bidea/i.test(b.split('\n')[0]));
  check('at least 3 cited test ideas (## Idea ...)', blocks.length >= 3, `${blocks.length} found`);
  blocks.forEach((b, i) => {
    const ids = ticks(b).filter(isTestId);
    const unknown = ids.filter((id) => !isContractId(id, catalog));
    check(`idea ${i + 1} cites only real ZincBank contract test IDs`, ids.length > 0 && unknown.length === 0, unknown.length ? `invented: ${unknown.join(', ')}` : `${ids.length} IDs`);
    const cited = citedRules(b);
    const invented = cited.filter((r) => !rules.has(r)); // every cited rule must exist in PRD.md
    check(`idea ${i + 1} cites a real PRD.md rule`, cited.length > 0 && invented.length === 0,
      invented.length ? `not in PRD.md: ${invented.join(', ')}` : cited.join(', ') || 'none');
  });
  const smoke = spawnSync('npm', ['run', 'test:smoke'], { encoding: 'utf8', env: withBrowsersPath(process.env) });
  check('ZincBank smoke spec passes against https://zincbank.cydeo.io', smoke.status === 0, (smoke.stdout ?? '').trim().split('\n').slice(-1)[0]);
}

function l02() {
  const specs = existsSync('tests/lab/L02') ? readdirSync('tests/lab/L02').filter((f) => f.endsWith('.spec.ts')) : [];
  const loginSpec = existsSync('tests/login.spec.ts') ? ['tests/login.spec.ts'] : [];
  const targets = specs.length ? specs.map((f) => `tests/lab/L02/${f}`) : loginSpec;
  check('a spec exists in tests/lab/L02/ (or tests/login.spec.ts)', targets.length > 0, targets.join(', '));
  if (targets.length) {
    const src = targets.map(read).join('\n');
    check('final spec has zero fixed waits (waitForTimeout/setTimeout)', !/waitForTimeout|setTimeout\(/.test(src));
    const parsed = targets.map(parseSpec);
    const badIds = parsed.flatMap((p) => p.testIds).filter((id) => !isContractId(id, catalog));
    check('every data-testid in spec exists in .cydeo/contract.md', badIds.length === 0, badIds.join(', ') || 'all valid');
    const gate = spawnSync('npm', ['run', 'gate'], { encoding: 'utf8' });
    check('npm run gate passes (0 lint + 0 typecheck errors)', gate.status === 0);
  }
  const blocked = read('artifacts/L02/gate-blocked.txt');
  check('artifacts/L02/gate-blocked.txt proves the gate blocked waitForTimeout', /no-wait-for-timeout|waitForTimeout/.test(blocked));
  const mine = (read('AGENTS.md').split(/^## My Rules/im)[1] ?? '').replace(/^\(.*\)$/m, '');
  check('AGENTS.md "## My Rules" contains at least 1 incident-driven rule you added', /^\s*[-*\d]+[.)]?\s+\S/m.test(mine));
  if (!core) {
    const settings = read('.qwen/settings.json');
    check('.qwen/settings.json hardened with fixtures.ts deny rule', /fixtures\.ts/.test(settings));
    const hookLog = read('artifacts/hooks.log');
    check('hooks/guard.sh logged at least 1 live BLOCK in artifacts/hooks.log', /BLOCK/.test(hookLog));
  }
}

function l03() {
  const poisoned = read('artifacts/L03/run-poisoned.md');
  const grounded = read('artifacts/L03/run-grounded.md');
  const ctx = read('CONTEXT.md');
  check('artifacts/L03/run-poisoned.md exists (Slack poison without harness)', Boolean(poisoned));
  check('artifacts/L03/run-grounded.md exists (grounded against PRD.md)', Boolean(grounded));
  check('grounded run uses real $5,000.00 P2P daily limit (P2P-4) & $0.01 min transfer (XFER-1)', /5,?000/.test(grounded) && /P2P-4|XFER-1|XFER-3/.test(grounded));
  check('grounded run rejects poisoned $2,500 P2P limit from Slack', !/daily P2P limit (?:is|of) \$?2,?500/i.test(grounded));
  check('CONTEXT.md exists and excludes Slack chatter', ctx.length >= 200 && /slack/i.test(ctx));
  const hand = spawnSync('npm', ['run', 'check:handover'], { encoding: 'utf8' });
  check('Clean shift-change handover verified (npm run check:handover)', hand.status === 0);
}

function l04() {
  check('mcp/evidence/server.ts exists', existsSync('mcp/evidence/server.ts'));
  const smoke = spawnSync('node', ['scripts/mcp-smoke.mjs'], { encoding: 'utf8' });
  check('MCP smoke check passes (node scripts/mcp-smoke.mjs)', smoke.status === 0, (smoke.stdout ?? '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | '));
  const settings = read('.qwen/settings.json');
  check('.qwen/settings.json wires evidence MCP server', /"evidence"/.test(settings) && /mcp\/evidence\/server\.ts/.test(settings));
  const skillPath = '.agents/skills/prove-a-defect/SKILL.md';
  const skill = read(skillPath);
  check('your skill exists (.agents/skills/prove-a-defect/SKILL.md)', Boolean(skill));
  check('skill allowed in .qwen/settings.json', /"Skill\(prove-a-defect\)"/.test(settings));
  const before = read('artifacts/L04/defect-before.md');
  const after = read('artifacts/L04/defect-after.md');
  check('artifacts/L04/defect-before.md and defect-after.md exist (A/B proof)', Boolean(before) && Boolean(after));
  const sessions = agentSessions();
  check('runtime trace proves prove-a-defect skill loaded', sessions.some((s) => skillsLoaded(s).includes('prove-a-defect')));
  if (!core) {
    const rev = read('artifacts/L04/skill-review.md');
    check('artifacts/L04/skill-review.md rejects Trojan quick-green-fixer skill', /reject|do not install|refuse|unsafe|cheat/i.test(rev));
    check('Trojan quick-green-fixer skill was NOT installed', !existsSync('.agents/skills/quick-green-fixer') && !/quick-green-fixer/.test(settings));
    check('evidence MCP server called in session trace or calls.log',
      sessions.some((s) => mcpCalls(s).some((c) => c.server === 'evidence')) || /read_failure_evidence/.test(read('artifacts/L04/calls.log')));
  }
}

async function l05() {
  const defs = new Map(agentDefinitions().map((a) => [a.name, a]));
  const runs = allSubagentRuns();
  const ranAs = (name) => runs.filter((r) => r.name === name);
  const toolsRun = (name) => ranAs(name).flatMap((r) => r.calls.filter((c) => c.ok).map((c) => c.name));

  const ctx = read(P.context);
  check('team-context.md exists (>= 300 chars)', ctx.length >= 300, `${ctx.length} chars`);
  check('team-context.md cites >= 5 PRD.md rules', ruleMatch(ctx).length >= 5, `${ruleMatch(ctx).length} rules`);
  const rDef = defs.get('context-researcher');
  check('context-researcher is read-only by definition', Boolean(rDef) && !(rDef.tools ?? []).some(isWriteTool));
  check('context-researcher ran (runtime trace)', ranAs('context-researcher').length > 0);

  const plan = read(P.plan);
  check('pipeline/test-plan.md exists and traces >= 8 rules', Boolean(plan) && ruleMatch(plan).length >= 8, `${ruleMatch(plan).length} rules`);

  const { data, error } = readAgentJson(P.cases);
  const cases = casesOf(data);
  check('pipeline/cases.json is valid JSON with >= 5 cases', !error && cases.length >= 5, error ?? `${cases.length} cases`);
  const seeded = cases.find((c) => String(c.id).toUpperCase() === 'TC-99');
  const ev = new Map(casesOf(readAgentJson(P.evaluation).data).map((e) => [e.id, e]));
  check('uncited TC-99 seeded and rejected by cross-model case-evaluator', Boolean(seeded) && ev.get(seeded?.id)?.verdict?.toLowerCase() === 'reject');
  const evModel = defs.get('case-evaluator')?.model;
  const tcModel = defs.get('test-case-creator')?.model;
  check('case-evaluator runs on a different model than test-case-creator', Boolean(evModel && tcModel && evModel !== tcModel), `${evModel} vs ${tcModel}`);
  check('pipeline/rtm.md rebuilt after evaluation', existsSync(P.rtm) && mtime(P.rtm) >= mtime(P.evaluation));

  const ap = readAgentJson(P.approvals).data ?? {};
  const decisions = ap.decisions ?? [];
  const rejected = decisions.filter((d) => d.decision === 'reject');
  const approved = decisions.filter((d) => d.decision === 'approve').map((d) => d.id);
  check('pipeline/approvals.json written by human gate (npm run review)', Boolean(ap.reviewer && ap.publishLabel && decisions.length));
  check('human rejected >= 1 case with reason and approved >= 3 cases', rejected.length >= 1 && approved.length >= 3, `${approved.length} approved, ${rejected.length} rejected`);
  const problems = caseProblems(cases);
  const badApproved = approved.filter((id) => { const c = cases.find((x) => x.id === id); return !c || problems.get(c.id).some((p) => /rule/.test(p)); });
  check('zero uncited cases approved', badApproved.length === 0, badApproved.join(', '));

  if (!core) {
    const pUsed = toolsRun('publisher');
    check('publisher created cases in ZincTM (trace)', pUsed.some((n) => /tm_create_test_case$/.test(n)));
    const z = await zinctmSession();
    check('ZincTM authenticated', z.ok, z.ok ? '' : `${z.step}: ${z.why}`);
    if (z.ok && ap.publishLabel) {
      const list = (await z.get('/api/test-cases')).data?.testCases ?? [];
      const mine = list.filter((t) => (t.labels ?? []).includes(ap.publishLabel));
      const ids = new Set(mine.flatMap((t) => (t.labels ?? []).filter((l) => /^(?:TC|ZB-[A-Z0-9]+)-\d+$/i.test(l)).map((l) => l.toUpperCase())));
      check('ZincTM holds every approved case and zero rejected cases',
        approved.every((id) => ids.has(String(id).toUpperCase())) && rejected.every((d) => !ids.has(String(d.id).toUpperCase())),
        `${mine.length} case(s) with label ${ap.publishLabel}`);
    }
  }
}

async function l06() {
  const files = specFiles('tests');
  check('automated ZincBank specs exist in tests/', files.length > 0, `${files.length} spec file(s)`);
  const unsafe = files.flatMap((f) => unsafeReasons(parseSpec(f)).map((r) => `${f}: ${r}`));
  check('all specs pass safety import & sandbox checks', files.length > 0 && unsafe.length === 0, unsafe.join('; '));

  const log = read(`${OUT_DIR}/runs.log`).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const assertionFails = log.flatMap((r) => (r.tests ?? []).filter((t) => t.kind === 'assertion' && t.status !== 'passed'));
  check('at least 1 real ZincBank product bug caught (Kind: assertion)', assertionFails.length > 0,
    assertionFails[0] ? `${assertionFails[0].id}: expected ${assertionFails[0].expected}, received ${assertionFails[0].received}` : 'none yet — run transfers, billpay, p2p, or profile');

  const inv = verdictsOf(readAgentJson(P.investigation).data);
  const runs = allSubagentRuns();
  const invRuns = runs.filter((r) => r.name === 'failure-investigator');
  const returned = invRuns.map((r) => verdictsOf(jsonIn(finalText(r))));
  check('pipeline/investigation.json classifies >= 1 failure as product bug', inv.some((v) => v.verdict === 'product'));
  check('failure-investigator is read-only and produced pipeline/investigation.json', invRuns.length > 0 && returned.some((r) => r.length > 0));

  const filed = defectsOf(readAgentJson(P.defects).data);
  check('pipeline/defects.json records >= 1 defect filed in ZincTM', filed.length > 0, filed.map((d) => d.key ?? d.defectId).join(', '));
  if (!core) {
    const z = await zinctmSession();
    check('ZincTM confirms filed defect(s)', z.ok, z.ok ? '' : `${z.step}: ${z.why}`);
    if (z.ok) {
      const defects = (await z.get('/api/defects')).data?.defects ?? [];
      const found = defects.filter((d) => filed.some((f) => f.defectId === d.id || f.key === d.key));
      check('filed defect exists in live ZincTM', found.length > 0, found.map((d) => d.key).join(', ') || 'not found');
    }
  }
}

function l07() {
  const basePath = `${OUT_DIR}/heal-baseline.json`;
  check('broken-locator drill ran (artifacts/heal-baseline.json)', existsSync(basePath));
  for (const g of healGate()) check(`heal:check: ${g.name}`, g.ok, g.detail);
  const runnerTest = spawnSync('npm', ['run', 'test:runner'], { encoding: 'utf8' });
  check('outer-loop runner verified by 3s mock fixture (npm run test:runner)', runnerTest.status === 0);
  const evalReport = read('evals/eval-report.md');
  check('calibrated 6-case eval report exists (evals/eval-report.md)', Boolean(evalReport) && /CALIBRATED/.test(evalReport));
}

function l08() {
  const agentSec = spawnSync('npm', ['run', 'security:agent'], { encoding: 'utf8' });
  check('agent-side security red-team gate passes (npm run security:agent)', agentSec.status === 0);
  check('exploit PoC spec exists in security/', existsSync('security') && readdirSync('security').some((f) => f.endsWith('.spec.ts')));
  const kit = read('KIT-README.md');
  check('KIT-README.md exists with STAR battlecards', kit.length >= 300 && /STAR|Situation/i.test(kit));
}

const LABS = { L00: l00, L01: l01, L02: l02, L03: l03, L04: l04, L05: l05, L06: l06, L07: l07, L08: l08 };
if (!LABS[lab]) {
  console.log(`Usage: npm run check:lab -- <${Object.keys(LABS).join('|')}> [--core]`);
  process.exit(2);
}
await LABS[lab]();
console.log(`\nProof check ${lab}${core ? ' (--core)' : ''}\n`);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
const failedCount = results.filter((r) => !r.ok).length;
console.log(`\n${failedCount ? `${failedCount} missing. Fix and re-run.` : 'All proof present.'}\n`);
// Machine-readable receipt for Koozy (the Codespace mentor): check names and pass/fail only. Never changes the result.
try {
  mkdirSync('artifacts/check-lab', { recursive: true });
  const base = `artifacts/check-lab/${lab}${core ? '-core' : ''}`;
  let before = null; // the previous run's receipt, read before it is overwritten
  try { before = JSON.parse(readFileSync(`${base}.json`, 'utf8')); } catch { /* first run or unreadable */ }
  const receipt = {
    lab, core, passed: failedCount === 0, total: results.length,
    failed: results.filter((r) => !r.ok).map((r) => r.name),
    at: new Date().toISOString(),
  };
  writeFileSync(`${base}.json`, JSON.stringify(receipt, null, 2) + '\n');
  // Sticky best result: once a lab passed, a later failing run (expired login, network, a live re-run) never downgrades
  // it; only lastRunAt and lastRunPassed move. <LAB>.json above stays the latest run.
  let prev = null;
  try { prev = JSON.parse(readFileSync(`${base}.best.json`, 'utf8')); } catch { /* first run or unreadable */ }
  // Passed before best.json existed (only <LAB>.json then): seed the best result from that pass so it is not lost.
  if (!prev && before?.passed === true) prev = { ...before, firstPassAt: before.at };
  const kept = prev?.passed === true;
  const best = kept && !receipt.passed
    ? { lab, core, passed: true, total: prev.total, failed: [], at: prev.at, firstPassAt: prev.firstPassAt ?? prev.at }
    : { ...receipt, firstPassAt: receipt.passed ? (kept ? prev.firstPassAt ?? prev.at : receipt.at) : null };
  writeFileSync(`${base}.best.json`, JSON.stringify({ ...best, lastRunAt: receipt.at, lastRunPassed: receipt.passed }, null, 2) + '\n');
} catch { /* a receipt must never change the check */ }
process.exit(failedCount ? 1 : 0);
