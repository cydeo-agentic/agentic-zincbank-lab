// Phase 0 Plumbing verification suite:
//   - Progressive 3-stage engine (init tier1 -> unlock tier2 -> unlock tier3, non-destructive merges)
//   - Complete POM support (1/2/3-level ../pages/* imports, POM safety/wait/contract scans, c.testIds coverage)
//   - Live agents.config.ts <-> .qwen/agents/*.md sync & drift detection
//   - Sanitized .cydeo/contract.md §13
//   - Tier 2 connect.mjs decoupling & agent-trace.mjs reasoning highlights
//   - check-brick.mjs (all 90 IDs) + LabReceipt Hive schema & non-blocking sync
//   - setup.mjs --auto (skips reveal when .env valid; auto-writes chmod 600 from Hive) & reset-my-data.mjs
//   - Student-safe CI (settings-deny.test.mjs passes without TEMPLATE_CI=1)
// Strictly additive: zero network, zero real HOME, zero file deletions.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { syncAgents } from '../agents-sync.mjs';
import { ALL_BRICK_IDS } from '../check-brick.mjs';
import { reasoningHighlights } from '../lib/agent-trace.mjs';
import { isPageImport, parseSpec, unsafeReasons } from '../lib/specs.mjs';
import { resetMyData } from '../reset-my-data.mjs';
import { initTier1, mergeQwenSettings, unlockTier2, unlockTier3 } from '../stage.mjs';
import { REPO, cleanEnv, fakeHomes, fakePlaywright, labCopy, mockServer, pwReport, runNode, tempDir } from './helpers/lab.mjs';

// ── 1. Progressive 3-Stage Repo Engine ────────────────────────────────────────

test('stage.mjs: mergeQwenSettings preserves student rules, hooks, and mcpServers without duplicates', () => {
  const student = {
    permissions: {
      allow: ['Bash(npm run gate)', 'Skill(prove-a-defect)'],
      deny: ['Edit(.qwen/**)', 'Edit(fixtures.ts)', 'Write(fixtures.ts)'],
    },
    mcpServers: { evidence: { command: 'npx', args: ['tsx', 'mcp/evidence/server.ts'] } },
    hooks: { PreToolUse: [{ matcher: '.*', hooks: [{ type: 'command', command: 'bash hooks/guard.sh' }] }] },
    $version: 4,
  };
  const tier3 = JSON.parse(readFileSync(join(REPO, '.qwen', 'settings.json'), 'utf8'));
  const { merged } = mergeQwenSettings(student, tier3);

  for (const keep of ['Edit(fixtures.ts)', 'Write(fixtures.ts)', 'Edit(.qwen/**)']) {
    assert.ok(merged.permissions.deny.includes(keep), `lost student deny ${keep}`);
  }
  assert.ok(merged.permissions.allow.includes('Skill(prove-a-defect)'), 'lost student allow');
  for (const agent of ['Agent(coverage-fidelity-validator)', 'Agent(pr-reviewer)', 'Agent(orchestrator)']) {
    assert.ok(merged.permissions.allow.includes(agent), `missing merged Tier 3 allow ${agent}`);
  }
  assert.deepEqual(merged.mcpServers, student.mcpServers);
  assert.deepEqual(merged.hooks, student.hooks);
  assert.equal(merged.permissions.deny.filter((x) => x === 'Edit(.qwen/**)').length, 1, 'no duplicate denies');
});

test('stage.mjs: init tier1 -> student edits -> unlock tier2 -> student hardening -> unlock tier3 preserves every student edit', () => {
  const dest = tempDir('stage-e2e');
  const t1 = initTier1({ dir: dest, sourceRoot: REPO, linkNodeModules: true });
  assert.equal(t1.stage, 'tier-1-starter');

  // Tier 1 has ZERO pre-built agents, ZERO cases/, ZERO .husky/pre-push
  assert.equal(existsSync(join(dest, '.qwen', 'agents')), false);
  assert.equal(existsSync(join(dest, 'cases')), false);
  assert.equal(existsSync(join(dest, '.husky', 'pre-push')), false);

  // Tier 1 Explorer shows exact 6 visible items while runtime files stay on disk hidden via files.exclude
  const vs1 = JSON.parse(readFileSync(join(dest, '.vscode', 'settings.json'), 'utf8'));
  assert.equal(vs1['chat.disableAIFeatures'], true);
  assert.equal(vs1['files.exclude']['fixtures.ts'], true);
  assert.equal(vs1['files.exclude']['scripts'], true);
  assert.equal(vs1['files.exclude']['.cydeo/stages'], true);
  assert.equal(existsSync(join(dest, 'fixtures.ts')), true);
  assert.equal(existsSync(join(dest, 'tests', 'smoke', 'smoke.spec.ts')), true);
  assert.equal(existsSync(join(dest, 'labs', 'data', 'zincbank-transactions.csv')), true);

  const pkg1 = JSON.parse(readFileSync(join(dest, 'package.json'), 'utf8'));
  assert.deepEqual(
    Object.keys(pkg1.scripts).sort(),
    ['check:brick', 'check:tier1', 'doctor', 'koozy', 'lint', 'report', 'reset:my-data', 'setup', 'stage', 'test:smoke', 'trace', 'typecheck'],
  );

  // Simulate a student editing fixtures.ts before unlocking Tier 2
  const fixturesSentinel = '\n// STUDENT_EDIT_MARKER_TIER1\n';
  writeFileSync(join(dest, 'fixtures.ts'), readFileSync(join(dest, 'fixtures.ts'), 'utf8') + fixturesSentinel);

  // Unlock Tier 2 (offline from dest/.cydeo/stages/payloads.json!)
  const t2 = unlockTier2({ dir: dest, sourceRoot: dest });
  assert.equal(t2.stage, 'tier-2-harness');
  assert.ok(readFileSync(join(dest, 'fixtures.ts'), 'utf8').includes('STUDENT_EDIT_MARKER_TIER1'), 'fixtures.ts overwritten');
  const vs2 = JSON.parse(readFileSync(join(dest, '.vscode', 'settings.json'), 'utf8'));
  assert.equal(vs2['files.exclude']['fixtures.ts'], false, 'fixtures.ts must be unhidden in Tier 2');
  assert.equal(existsSync(join(dest, 'pages', 'LoginPage.ts')), true);
  assert.equal(existsSync(join(dest, 'pages', 'TransferPage.ts')), true);
  assert.equal(existsSync(join(dest, 'docs', 'HOW-FIXTURES-WORK.md')), true);
  assert.equal(existsSync(join(dest, 'mcp', 'evidence', 'starter.ts')), true);
  assert.equal(existsSync(join(dest, 'hooks', 'guard.sh')), true);
  assert.equal(existsSync(join(dest, 'AGENTS.md')), true);

  // Verify Tier 2 starts with minimal 10-rule deny list (no fixtures.ts yet!)
  const qwen2 = JSON.parse(readFileSync(join(dest, '.qwen', 'settings.json'), 'utf8'));
  assert.equal(qwen2.permissions.deny.length, 10, 'Tier 2 should start with exact 10 deny rules');
  assert.equal(qwen2.permissions.deny.some((r) => r.includes('fixtures.ts')), false);

  // Simulate Tier 2 student work (T2-05, T2-09, T2-11, T2-15, T2-16)
  writeFileSync(join(dest, 'AGENTS.md'), readFileSync(join(dest, 'AGENTS.md'), 'utf8') + '\n- 2026-12-27 Never add waitForTimeout.\n');
  writeFileSync(join(dest, 'hooks', 'guard.sh'), readFileSync(join(dest, 'hooks', 'guard.sh'), 'utf8') + '\n# STUDENT_HOOK_COMMENT\n');
  qwen2.permissions.deny.push('Edit(fixtures.ts)', 'Write(fixtures.ts)');
  qwen2.permissions.allow.push('Skill(prove-a-defect)');
  qwen2.mcpServers = { evidence: { command: 'npx', args: ['tsx', 'mcp/evidence/server.ts'] } };
  qwen2.hooks = { PreToolUse: [{ matcher: '.*', hooks: [{ type: 'command', command: 'bash hooks/guard.sh' }] }] };
  writeFileSync(join(dest, '.qwen', 'settings.json'), JSON.stringify(qwen2, null, 2) + '\n');

  // Unlock Tier 3 (offline from dest/.cydeo/stages/payloads.json!)
  const t3 = unlockTier3({ dir: dest, sourceRoot: dest });
  assert.equal(t3.stage, 'tier-3-enterprise');
  assert.equal(existsSync(join(dest, 'agents.config.ts')), true);
  assert.equal(existsSync(join(dest, '.qwen', 'agents', 'coverage-fidelity-validator.md')), true);
  assert.equal(existsSync(join(dest, '.qwen', 'agents', 'pr-reviewer.md')), true);
  assert.equal(existsSync(join(dest, '.qwen', 'agents', 'orchestrator.md')), true);
  assert.equal(existsSync(join(dest, 'evals', 'human-labels.starter.json')), true);
  assert.equal(existsSync(join(dest, '.github', 'workflows', 'gate.yml')), true);
  assert.equal(existsSync(join(dest, '.husky', 'pre-push')), true);
  assert.ok(readdirSync(join(dest, 'cases')).filter((f) => f.endsWith('.json')).length >= 11);

  // Confirm ZERO student edits were overwritten or lost!
  assert.ok(readFileSync(join(dest, 'fixtures.ts'), 'utf8').includes('STUDENT_EDIT_MARKER_TIER1'));
  assert.ok(readFileSync(join(dest, 'AGENTS.md'), 'utf8').includes('Never add waitForTimeout'));
  assert.ok(readFileSync(join(dest, 'hooks', 'guard.sh'), 'utf8').includes('STUDENT_HOOK_COMMENT'));
  const qwen3 = JSON.parse(readFileSync(join(dest, '.qwen', 'settings.json'), 'utf8'));
  assert.ok(qwen3.permissions.deny.includes('Edit(fixtures.ts)'));
  assert.ok(qwen3.permissions.deny.includes('Write(fixtures.ts)'));
  assert.ok(qwen3.permissions.allow.includes('Skill(prove-a-defect)'));
  assert.ok(qwen3.permissions.allow.includes('Agent(coverage-fidelity-validator)'));
  assert.ok(qwen3.permissions.allow.includes('Agent(pr-reviewer)'));
  assert.ok(qwen3.permissions.allow.includes('Agent(orchestrator)'));
  assert.deepEqual(qwen3.mcpServers, qwen2.mcpServers);
  assert.deepEqual(qwen3.hooks, qwen2.hooks);
});

// ── 2. Complete POM Support (specs.mjs + spec.mjs) ────────────────────────────

test('specs.mjs whitelists 1/2/3-level pages imports and blocks traversal or node builtins', () => {
  assert.equal(isPageImport('../pages/LoginPage'), true);
  assert.equal(isPageImport('../../pages/TransferPage'), true);
  assert.equal(isPageImport('../../../pages/TransferPage'), true);
  assert.equal(isPageImport('../pages/../scripts/setup.mjs'), false);
  assert.equal(isPageImport('node:fs'), false);

  const lab = tempDir('pom-import-check');
  const specFile = join(lab, 'sample.spec.ts');
  writeFileSync(specFile, `import { test } from '../../../fixtures';\nimport { TransferPage } from '../../../pages/TransferPage';\nvoid test; void TransferPage;\n`);
  assert.deepEqual(unsafeReasons(parseSpec(specFile)), []);
});

test('spec.mjs validates POM-backed area specs for c.testIds coverage and blocks POM waits/fake testIds', async () => {
  const lab = labCopy('pom-spec-gate');
  // Reduce cases/transfers.json to 1 case so we can test POM-backed coverage cleanly
  const transfers = JSON.parse(readFileSync(join(lab, 'cases', 'transfers.json'), 'utf8')).slice(0, 1);
  writeFileSync(join(lab, 'cases', 'transfers.json'), JSON.stringify(transfers, null, 2) + '\n');

  const specPath = join(lab, 'tests', 'transfers.spec.ts');
  writeFileSync(specPath, `import { dollars, expect, test } from '../fixtures';
import { TransferPage } from '../pages/TransferPage';

test('ZB-XFER-01 $2.50 checking to savings succeeds with new balance $7.50', async ({ page, customer, fund }) => {
  await fund(customer, 1_000);
  const transfer = new TransferPage(page);
  await transfer.goto();
  await transfer.submitTransfer({
    fromAccountId: customer.checkingId,
    toAccountId: customer.savingsId,
    amount: dollars(250),
  });
  await expect(transfer.resultBanner).toHaveText('Transferred — new balance $7.50.');
});
`);

  const { real } = fakeHomes('pom-spec');
  const bin = fakePlaywright(lab);
  const report = join(lab, 'report.json');
  writeFileSync(report, JSON.stringify(pwReport([{ title: 'ZB-XFER-01 $2.50 checking to savings succeeds with new balance $7.50', file: 'transfers.spec.ts', status: 'passed' }])));
  const env = cleanEnv({ HOME: real, PATH: `${bin}:${process.env.PATH}`, FAKE_PW_REPORT: report });

  // Clean POM spec passes spec gate!
  const pass = await runNode('scripts/spec.mjs', ['transfers'], { cwd: lab, env });
  assert.equal(pass.code, 0, pass.out);

  // Inject a waitForTimeout inside pages/TransferPage.ts -> spec gate MUST catch it (zero bypass!)
  const origPom = readFileSync(join(lab, 'pages', 'TransferPage.ts'), 'utf8');
  writeFileSync(join(lab, 'pages', 'TransferPage.ts'), origPom.replace('await this.submitButton.click();', 'await this.page.waitForTimeout(500);\n    await this.submitButton.click();'));
  const waitFail = await runNode('scripts/spec.mjs', ['transfers'], { cwd: lab, env });
  assert.equal(waitFail.code, 1, 'spec gate must reject waitForTimeout inside imported POM');
  assert.match(waitFail.stdout, /pages\/TransferPage\.ts.*waitForTimeout/);

  // Inject an invented data-testid inside pages/TransferPage.ts -> spec gate MUST catch it!
  writeFileSync(join(lab, 'pages', 'TransferPage.ts'), origPom.replace("getByTestId('transfer-submit')", "getByTestId('transfer-fake-btn')"));
  const badIdFail = await runNode('scripts/spec.mjs', ['transfers'], { cwd: lab, env });
  assert.equal(badIdFail.code, 1, 'spec gate must reject invented testId inside imported POM');
  assert.match(badIdFail.stdout, /transfer-fake-btn.*not in \.cydeo\/contract\.md/);
});

// ── 3. agents.config.ts + agents-sync.mjs ─────────────────────────────────────

test('agents-sync.mjs --check passes on repo and detects + fixes frontmatter drift', async () => {
  const clean = await syncAgents({ rootDir: REPO, checkOnly: true });
  assert.equal(clean.ok, true, clean.issues.join('\n'));
  assert.equal(clean.total, 14);

  const lab = labCopy('agents-sync-drift');
  const pubPath = join(lab, '.qwen', 'agents', 'publisher.md');
  writeFileSync(pubPath, readFileSync(pubPath, 'utf8').replace(/model: .+/, 'model: wrong/drift-model'));
  const drifted = await syncAgents({ rootDir: lab, checkOnly: true });
  assert.equal(drifted.ok, false);
  assert.match(drifted.issues.join('\n'), /publisher.*wrong\/drift-model/);

  const fixed = await syncAgents({ rootDir: lab, checkOnly: false });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.synced.length, 1);
  const recheck = await syncAgents({ rootDir: lab, checkOnly: true });
  assert.equal(recheck.ok, true);
});

// ── 4. Sanitized .cydeo/contract.md §13 ───────────────────────────────────────

test('.cydeo/contract.md §13 has zero forbidden page.goto, shared seed users, or /api/admin/reset', () => {
  const contract = readFileSync(join(REPO, '.cydeo', 'contract.md'), 'utf8');
  const sec13 = contract.split(/^## 13\./m)[1]?.split(/^## 14\./m)[0] ?? '';
  assert.ok(sec13.length > 200, '§13 missing');
  assert.doesNotMatch(sec13, /page\.goto\(/);
  assert.doesNotMatch(sec13, /casey@zinc\.test|bob@zinc\.test/i);
  assert.doesNotMatch(sec13, /\/api\/admin\/reset/);
  assert.match(sec13, /open\(page, '\/login'\)/);
});

// ── 5. connect.mjs Tier 2 decoupling & agent-trace.mjs reasoning highlights ───

test('reasoningHighlights extracts crisp 1-line highlights from thought and text parts', () => {
  const dir = tempDir('trace-reason');
  const rec = join(dir, 'session.jsonl');
  writeFileSync(rec, [
    JSON.stringify({ type: 'assistant', message: { parts: [{ thought: true, text: 'First verify PRD.md XFER-3 before editing any spec.\nExtra detail.' }] } }),
    JSON.stringify({ type: 'assistant', message: { parts: [{ thought: true, text: 'Run npm run spec -- transfers to prove the real product failure.' }] } }),
  ].join('\n') + '\n');
  const hl = reasoningHighlights(rec, 3);
  assert.deepEqual(hl, [
    'First verify PRD.md XFER-3 before editing any spec.',
    'Run npm run spec -- transfers to prove the real product failure.',
  ]);
});

test('connect.mjs passes STLC agents check in tier-2-harness even with 0 agents', async () => {
  const dest = tempDir('connect-t2');
  initTier1({ dir: dest, sourceRoot: REPO, linkNodeModules: true });
  unlockTier2({ dir: dest, sourceRoot: dest });
  const { real } = fakeHomes('connect-t2');
  const r = await runNode('scripts/connect.mjs', [], { cwd: dest, env: cleanEnv({ HOME: real, CYDEO_REAL_HOME: real }) });
  assert.match(r.stdout, /^PASS\s+STLC agents \(\.qwen\/agents\)/m, r.stdout);
});

// ── 6. check-brick.mjs (90 bricks + LabReceipt + Hive sync) ───────────────────

test('check-brick.mjs covers all 90 canonical bricks and syncs valid LabReceipt payload to Hive', async (t) => {
  assert.equal(ALL_BRICK_IDS.length, 90, `expected 90 bricks (26+25+31+8), got ${ALL_BRICK_IDS.length}`);
  for (const sample of ['T1-01', 'T1-26', 'T2-01', 'T2-25', 'T3-01', 'T3-31', 'OPT-01', 'OPT-08']) {
    assert.ok(ALL_BRICK_IDS.includes(sample), `missing brick ${sample}`);
  }

  let receivedReceipt = null;
  let receivedAuth = null;
  const hive = await mockServer((req) => {
    if (req.method === 'POST' && req.url === '/api/tutor/codespace/lab-receipt') {
      receivedAuth = req.headers.authorization;
      receivedReceipt = JSON.parse(req.body);
      return { status: 200, json: { id: 'rcpt-1', corroboration: 'self_attested', duplicate: false } };
    }
    return { status: 404, json: {} };
  });
  t.after(() => hive.close());

  const lab = labCopy('brick-receipt');
  // T3-02 passes only after a change: here the version that shipped had another turn cap.
  const shipped = readFileSync(join(lab, 'agents.config.ts'), 'utf8').replace(/maxTurns: \d+/, 'maxTurns: 99');
  writeFileSync(join(lab, '.cydeo', 'stages', 'payloads.json'), JSON.stringify({ files: { 'agents.config.ts': shipped } }));
  const { real } = fakeHomes('brick-receipt');
  mkdirSync(join(real, '.cydeo'), { recursive: true });
  writeFileSync(join(real, '.cydeo', 'config.json'), JSON.stringify({ token: 'cydeo_test_tok_123', hiveUrl: hive.url }));

  const r = await runNode('scripts/check-brick.mjs', ['T3-02'], {
    cwd: lab,
    env: cleanEnv({ HOME: real, CYDEO_REAL_HOME: real, HIVE_URL: hive.url }),
  });
  assert.equal(r.code, 0, r.out);
  assert.equal(receivedAuth, 'Bearer cydeo_test_tok_123');
  assert.equal(receivedReceipt?.lab, 'T3-02');
  assert.equal(receivedReceipt?.family, 'agentic');
  assert.equal(receivedReceipt?.passed, true);
  assert.deepEqual(receivedReceipt?.failed, []);
  assert.equal(receivedReceipt?.defense, null);
  assert.equal(receivedReceipt?.shareWithTeam, false);
  assert.match(receivedReceipt?.evidence?.checkerSha256 ?? '', /^[0-9a-f]{64}$/);
  assert.ok(existsSync(join(lab, 'artifacts', 'check-lab', 'T3-02.json')));
  assert.ok(existsSync(join(lab, 'artifacts', 'check-lab', 'T3-02.best.json')));

  // Offline / unreachable Hive MUST NOT change exit code!
  const offline = await runNode('scripts/check-brick.mjs', ['T3-02'], {
    cwd: lab,
    env: cleanEnv({ HOME: real, CYDEO_REAL_HOME: real, HIVE_URL: 'http://127.0.0.1:9' }),
  });
  assert.equal(offline.code, 0, offline.out);
  assert.match(offline.stdout, /Hive receipt sync: offline/);
});

// ── 7. setup.mjs --auto & reset-my-data.mjs ───────────────────────────────────

test('setup.mjs --auto populates .env (mode 600) from Hive and skips reveal when .env is already valid', async (t) => {
  let reveals = 0;
  const EMAIL = 'zinc.auto.1234@zinc.test';
  const PASSWORD = 'Auto-Secret-Never-Log-99!';
  const srv = await mockServer((req) => {
    if (req.method === 'POST' && req.url === '/api/tutor/codespace/zincbank-login') {
      reveals++;
      return { status: 200, json: { email: EMAIL, password: PASSWORD, baseUrl: srv.url } };
    }
    if (req.method === 'POST' && req.url === '/api/auth/login') {
      return { status: 200, headers: { 'set-cookie': 'zb_session=ok; Path=/; HttpOnly' }, json: { ok: true } };
    }
    if (req.method === 'GET' && req.url === '/api/accounts') {
      return { status: 200, json: { ok: true, data: { accounts: [{ type: 'checking', balanceCents: 500_000, balance: '$5,000.00' }] } } };
    }
    return { status: 404, json: {} };
  });
  t.after(() => srv.close());

  const dir = tempDir('setup-auto');
  const { real } = fakeHomes('setup-auto');
  mkdirSync(join(real, '.cydeo'), { recursive: true });
  writeFileSync(join(real, '.cydeo', 'config.json'), JSON.stringify({ token: 'cydeo_tok_auto', hiveUrl: srv.url }));
  const env = cleanEnv({ HOME: real, CYDEO_REAL_HOME: real, BASE_URL: srv.url, HIVE_URL: srv.url });

  // First run: calls Hive once, writes .env with mode 0600, never prints password
  const first = await runNode(join(REPO, 'scripts', 'setup.mjs'), ['--auto'], { cwd: dir, env });
  assert.equal(first.code, 0, first.out);
  assert.equal(reveals, 1);
  assert.equal(first.out.includes(PASSWORD), false, 'password must never appear in stdout');
  assert.equal(statSync(join(dir, '.env')).mode & 0o777, 0o600);
  assert.ok(readFileSync(join(dir, '.env'), 'utf8').includes(`ZB_FUNDER_EMAIL=${EMAIL}`));

  // Second run: .env already verifies -> MUST NOT call Hive again!
  const second = await runNode(join(REPO, 'scripts', 'setup.mjs'), ['--auto'], { cwd: dir, env });
  assert.equal(second.code, 0, second.out);
  assert.equal(reveals, 1, 'second --auto run must skip Hive reveal when .env is already valid');
  assert.match(second.stdout, /skipped Hive reveal/);
});

test('reset-my-data.mjs authenticates, sends session cookie to /api/student/reset-my-data, and never logs password', async (t) => {
  let resetCookie = null;
  const PASSWORD = 'Reset-Secret-Never-Print-42!';
  const srv = await mockServer((req) => {
    if (req.method === 'POST' && req.url === '/api/auth/login') {
      return { status: 200, headers: { 'set-cookie': 'zb_session=student123; Path=/; HttpOnly' }, json: { ok: true } };
    }
    if (req.method === 'POST' && req.url === '/api/student/reset-my-data') {
      resetCookie = req.headers.cookie;
      return {
        status: 200,
        json: {
          ok: true,
          data: { checkingBalanceCents: 500_000, savingsBalanceCents: 1_500_000, transactionsCount: 25, payeesCount: 2 },
        },
      };
    }
    return { status: 404, json: {} };
  });
  t.after(() => srv.close());

  const out = await resetMyData({
    baseUrl: srv.url,
    email: 'zinc.reset.5555@zinc.test',
    password: PASSWORD,
  });
  assert.equal(out.ok, true, out.message);
  assert.equal(resetCookie, 'zb_session=student123');
  assert.equal(out.message.includes(PASSWORD), false);
  assert.match(out.message, /\$5,000\.00/);
  assert.match(out.message, /\$15,000\.00/);
  assert.match(out.message, /Transactions: 25/);
});
