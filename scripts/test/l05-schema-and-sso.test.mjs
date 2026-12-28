// Verify L05 rule-field aliases (rule/prdRule/ruleId), ZincTM label ID matching (TC-* and ZB-*),
// and live ZincTM SSO instructions across all ZincTM-writing agents.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { projectSlug } from '../lib/agent-trace.mjs';
import { caseProblems, caseRules, prdRules } from '../lib/pipeline.mjs';
import { REPO, cleanEnv, fakeHomes, labCopy, mockServer, runNode } from './helpers/lab.mjs';

test('caseRules reads rule, rules, prdRule, ruleId and still rejects uncited cases', () => {
  const rules = prdRules(join(REPO, 'PRD.md'));
  assert.deepEqual(caseRules({ id: 'TC-01', rule: 'XFER-3' }), ['XFER-3']);
  assert.deepEqual(caseRules({ id: 'ZB-XFER-001', prdRule: 'XFER-3' }), ['XFER-3']);
  assert.deepEqual(caseRules({ id: 'ZB-BILL-001', ruleId: 'BILL-2, BILL-3' }), ['BILL-2', 'BILL-3']);
  assert.deepEqual(caseRules({ id: 'TC-99', title: 'Transfer feels fast' }), []);

  const problems = caseProblems([
    { id: 'ZB-XFER-001', prdRule: 'XFER-3', title: 'Valid transfer', steps: ['Step 1'], expected: '$7.50', testIds: ['transfer-submit'] },
    { id: 'TC-99', title: 'Uncited garbage', steps: ['Send money'], expected: 'It works', testIds: [] },
  ], rules);
  assert.equal(problems.get('ZB-XFER-001').some((p) => /rule/.test(p)), false);
  assert.equal(problems.get('TC-99').some((p) => /rule/.test(p)), true);
});

function setupL05Lab(cases, decisions, proxyBaseUrl, { real }) {
  const lab = realpathSync(labCopy('l05-schema'));
  writeFileSync(join(lab, 'team-context.md'), `${'A'.repeat(320)}\nAUTH-1 XFER-1 XFER-3 BILL-2 P2P-1 PROF-1\n`);
  mkdirSync(join(lab, 'pipeline'), { recursive: true });
  writeFileSync(join(lab, 'pipeline', 'test-plan.md'), 'AUTH-1 XFER-1 XFER-2 XFER-3 XFER-4 BILL-2 P2P-1 PROF-1\n');
  writeFileSync(join(lab, 'pipeline', 'cases.json'), JSON.stringify(cases, null, 2));
  writeFileSync(join(lab, 'pipeline', 'evaluation.json'), JSON.stringify([
    ...cases.filter((c) => c.id !== 'TC-99').map((c) => ({ id: c.id, verdict: 'accept', reason: 'ok' })),
    { id: 'TC-99', verdict: 'reject', reason: 'uncited' },
  ]));
  writeFileSync(join(lab, 'pipeline', 'rtm.md'), '# RTM\n');
  writeFileSync(join(lab, 'pipeline', 'approvals.json'), JSON.stringify({
    reviewer: 'Test Reviewer',
    reviewedAt: new Date().toISOString(),
    publishLabel: 'zb-test01',
    decisions,
  }));

  mkdirSync(join(real, '.cydeo'), { recursive: true });
  writeFileSync(join(real, '.cydeo', 'config.json'), JSON.stringify({ token: 'tok-test', proxyBaseUrl }));

  const slug = projectSlug(lab);
  const sid = 'sess-01';
  const base = join(real, '.cydeo', 'qwen-home', '.qwen', 'projects', slug);
  mkdirSync(join(base, 'chats'), { recursive: true });
  mkdirSync(join(base, 'subagents', sid), { recursive: true });
  writeFileSync(join(base, 'chats', `${sid}.jsonl`), `${JSON.stringify({ timestamp: '2026-12-16T00:00:00Z', cwd: lab, type: 'assistant', message: { parts: [] } })}\n`);
  writeFileSync(join(base, 'subagents', sid, 'agent-context-researcher-call_1.jsonl'), `${JSON.stringify({ timestamp: '2026-12-16T00:00:01Z', agentName: 'context-researcher', message: { parts: [] } })}\n`);
  writeFileSync(join(base, 'subagents', sid, 'agent-publisher-call_2.jsonl'), [
    JSON.stringify({ timestamp: '2026-12-16T00:00:02Z', agentName: 'publisher', message: { parts: [{ functionCall: { id: 'c1', name: 'mcp__zinctm__tm_create_test_case', args: {} } }] } }),
    JSON.stringify({ timestamp: '2026-12-16T00:00:03Z', type: 'tool_result', toolCallResult: { callId: 'c1', status: 'success' } }),
  ].join('\n') + '\n');
  return lab;
}

test('check:lab L05 passes with ZB-* IDs + prdRule in live ZincTM and still fails if TC-99 leaks or uncited approved', async (t) => {
  const cases = [
    { id: 'ZB-XFER-001', prdRule: 'XFER-3', title: 'Cents 1.15', steps: ['s1'], expected: '$0.85', testIds: ['transfer-submit'] },
    { id: 'ZB-XFER-002', prdRule: 'XFER-4', title: 'New balance', steps: ['s1'], expected: '$7.50', testIds: ['transfer-submit'] },
    { id: 'ZB-BILL-001', prdRule: 'BILL-2', title: 'Bill pay 201', steps: ['s1'], expected: '201', testIds: ['billpay-submit'] },
    { id: 'ZB-P2P-001', prdRule: 'P2P-1', title: 'Review email', steps: ['s1'], expected: '"alice@zinc.test"', testIds: ['p2p-lookup'] },
    { id: 'TC-99', title: 'Transfer feels fast', steps: ['Send money'], expected: 'It works', testIds: [] },
  ];
  const decisions = [
    { id: 'ZB-XFER-001', decision: 'approve', reason: '' },
    { id: 'ZB-XFER-002', decision: 'approve', reason: '' },
    { id: 'ZB-BILL-001', decision: 'approve', reason: '' },
    { id: 'TC-99', decision: 'reject', reason: 'Uncited vague case' },
  ];
  let liveCases = [
    { key: 'ZTM-1', labels: ['zincbank', 'zb-test01', 'zb-xfer-001', 'xfer-3'] },
    { key: 'ZTM-2', labels: ['zincbank', 'zb-test01', 'zb-xfer-002', 'xfer-4'] },
    { key: 'ZTM-3', labels: ['zincbank', 'zb-test01', 'zb-bill-001', 'bill-2'] },
  ];

  const srv = await mockServer((r) => {
    if (r.url === '/zinctm-token') return { status: 200, json: { token: 'ztm-short' } };
    if (r.url === '/api/auth/exchange') return { status: 200, headers: { 'set-cookie': 'zinctm_sess=ok; Path=/' }, json: { ok: true } };
    if (r.url === '/api/test-cases') return { status: 200, json: { ok: true, data: { testCases: liveCases } } };
    return { status: 404, json: {} };
  });
  t.after(() => srv.close());

  const homes = fakeHomes();
  const lab = setupL05Lab(cases, decisions, srv.url, homes);
  const env = cleanEnv({ HOME: homes.real, CYDEO_REAL_HOME: homes.real, ZINCTM_URL: srv.url });

  const pass = await runNode('scripts/check-lab.mjs', ['L05'], { cwd: lab, env });
  assert.equal(pass.code, 0, pass.stdout + pass.stderr);
  assert.match(pass.stdout, /PASS\s+zero uncited cases approved/);
  assert.match(pass.stdout, /PASS\s+ZincTM holds every approved case and zero rejected cases/);

  // Negative control: if rejected TC-99 leaks into live ZincTM, check:lab L05 must FAIL.
  liveCases = [...liveCases, { key: 'ZTM-99', labels: ['zincbank', 'zb-test01', 'tc-99'] }];
  const leak = await runNode('scripts/check-lab.mjs', ['L05'], { cwd: lab, env });
  assert.equal(leak.code, 1, leak.stdout);
  assert.match(leak.stdout, /FAIL\s+ZincTM holds every approved case and zero rejected cases/);
});

test('all ZincTM-writing agents enforce live cydeo login SSO and forbid tm_login', () => {
  for (const agent of ['publisher.md', 'defect-reporter.md', 'automation-engineer.md']) {
    const body = readFileSync(join(REPO, '.qwen', 'agents', agent), 'utf8');
    assert.match(body, /cydeo login.*SSO/i, `${agent} must document live cydeo login SSO`);
    assert.match(body, /NEVER call `tm_login`/i, `${agent} must forbid tm_login`);
  }
});
