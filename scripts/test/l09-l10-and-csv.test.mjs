// Unit tests for L00-V5 transactions CSV asset, check:lab L09 (Agentic API Testing), and check:lab L10 (Capstone E2E Agentic STLC).
// Local mocks only — zero external network, zero real HOME, zero file deletions.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { REPO, cleanEnv, fakeHomes, labCopy, mockServer, runNode, templateOnly } from './helpers/lab.mjs';

const line = (out, name) => out.split('\n').find((l) => l.includes(name)) ?? '(missing)';

// ── 1. L00-V5 Transactions CSV Asset ──────────────────────────────────────────────────────────

test('labs/data/zincbank-transactions.csv has deterministic 3-month retail banking schema, exact cents math, and 4 hidden subscriptions', () => {
  const csvPath = join(REPO, 'labs', 'data', 'zincbank-transactions.csv');
  assert.ok(existsSync(csvPath), 'zincbank-transactions.csv must exist');
  const raw = readFileSync(csvPath, 'utf8');
  assert.ok(!raw.includes('\r\n'), 'CSV must use LF line endings');

  const lines = raw.trimEnd().split('\n');
  assert.equal(lines.length, 61, 'expected 1 header + 60 deterministic transaction rows');
  assert.equal(lines[0], 'transaction_id,date,account,merchant,category,type,amount_usd,amount_cents,memo');

  const rows = lines.slice(1).map((l) => {
    const cols = l.split(',');
    assert.equal(cols.length, 9, `expected 9 columns in row: ${l}`);
    const [transaction_id, date, account, merchant, category, type, amount_usd, amount_cents, memo] = cols;
    return { transaction_id, date, account, merchant, category, type, amount_usd, amount_cents: Number(amount_cents), memo };
  });

  // Unique IDs, chronological dates spanning 3 full months (2026-09..2026-11), exact cent-to-dollar parity
  assert.equal(new Set(rows.map((r) => r.transaction_id)).size, 60, 'every transaction_id must be unique');
  const months = new Map();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (i > 0) assert.ok(r.date >= rows[i - 1].date, `rows must be chronological at ${r.transaction_id}`);
    const ym = r.date.slice(0, 7);
    months.set(ym, (months.get(ym) ?? 0) + 1);
    assert.ok(Number.isInteger(r.amount_cents), `amount_cents must be integer: ${r.transaction_id}`);
    assert.equal(r.amount_usd, (r.amount_cents / 100).toFixed(2), `amount_usd must match amount_cents: ${r.transaction_id}`);
    if (r.type === 'credit') assert.ok(r.amount_cents > 0, `credit must be positive: ${r.transaction_id}`);
    else {
      assert.equal(r.type, 'debit');
      assert.ok(r.amount_cents < 0, `debit must be negative: ${r.transaction_id}`);
    }
    // Zero real PII & zero CSV formula injection
    for (const val of [r.account, r.merchant, r.category, r.memo]) {
      assert.doesNotMatch(val, /@|\b\d{3}-\d{2}-\d{4}\b|\b\d{16}\b/, `no PII allowed in ${val}`);
      assert.doesNotMatch(val, /^[=+@-]/, `no CSV formula trigger allowed in ${val}`);
    }
  }
  assert.deepEqual([...months.entries()], [['2026-09', 20], ['2026-10', 20], ['2026-11', 20]]);

  // Deterministic cash-flow totals
  const credits = rows.filter((r) => r.type === 'credit').reduce((s, r) => s + r.amount_cents, 0);
  const debits = rows.filter((r) => r.type === 'debit').reduce((s, r) => s + r.amount_cents, 0);
  assert.equal(credits, 1920000);
  assert.equal(debits, -954052);
  assert.equal(credits + debits, 965948);

  // 4 hidden recurring forgotten subscriptions across 4 distinct categories, billed identically every month
  const expectedSubs = [
    { merchant: 'CloudVault Backup Pro', category: 'Software', cents: -1499, day: '04' },
    { merchant: 'StreamFlix Plus HD', category: 'Entertainment', cents: -2299, day: '11' },
    { merchant: 'FitPulse Digital Pass', category: 'Fitness', cents: -3900, day: '18' },
    { merchant: 'AudioBook Club Monthly', category: 'Media', cents: -1695, day: '25' },
  ];
  let subTotalCents = 0;
  for (const sub of expectedSubs) {
    const matches = rows.filter((r) => r.merchant === sub.merchant);
    assert.equal(matches.length, 3, `${sub.merchant} must appear once per month`);
    for (const m of matches) {
      assert.equal(m.category, sub.category);
      assert.equal(m.amount_cents, sub.cents);
      assert.equal(m.date.slice(8, 10), sub.day);
      subTotalCents += m.amount_cents;
    }
  }
  assert.equal(subTotalCents, -28179, '3-month subscription total must be exactly -$281.79 (-28179 cents)');
});

test('L00-readiness.md references the CSV asset while preserving existing L00 steps', templateOnly, () => {
  const l00Doc = readFileSync(join(REPO, 'labs', 'L00-readiness.md'), 'utf8');
  assert.match(l00Doc, /zincbank-transactions\.csv/);
  assert.match(l00Doc, /npm run doctor/);
  assert.match(l00Doc, /npm run check:lab -- L00/);
});

// ── 2. check:lab L09 (Agentic API Testing) ────────────────────────────────────────────────────

const VALID_API_SPEC = `import { z } from 'zod';
import { expect, test } from '../../fixtures';

const AccountsEnvelope = z.object({
  ok: z.literal(true),
  data: z.object({
    accounts: z.array(z.object({ id: z.string(), balanceCents: z.number().int() })),
  }),
});

test('API-01 GET /api/accounts validates schema and unauthenticated returns 401 UNAUTHENTICATED (ACCT-1, SEC-2)', async ({ page, playwright, customer }) => {
  const authed = await page.request.get('/api/accounts');
  expect(authed.status()).toBe(200);
  const parsed = AccountsEnvelope.parse(await authed.json());
  expect(parsed.data.accounts.some((a) => a.id === customer.checkingId)).toBe(true);

  const anon = await playwright.request.newContext();
  const unauth = await anon.get('/api/accounts');
  expect(unauth.status()).toBe(401);
  await anon.dispose();
});

test('API-02 POST /api/transfers enforces Idempotency-Key and rejects INVALID_AMOUNT / INSUFFICIENT_FUNDS (XFER-2, XFER-5)', async ({ page, customer }) => {
  const key = crypto.randomUUID();
  const res = await page.request.post('/api/transfers', {
    headers: { 'Idempotency-Key': key },
    data: { fromAccountId: customer.checkingId, toAccountId: customer.savingsId, amountCents: 0 },
  });
  expect(res.status()).toBe(400);
  expect(JSON.stringify(await res.json())).toContain('INVALID_AMOUNT');
});

test('API-03 Cross-tenant GET /api/statements/{id} returns 404 NOT_FOUND (SEC-1)', async ({ page, newCustomer }) => {
  const other = await newCustomer();
  const res = await page.request.get(\`/api/statements/\${other.checkingId}?year=2026&month=11\`);
  expect(res.status()).toBe(404);
});
`;

test('check:lab L09 --core passes on valid Zod API spec + real npm run gate + api-report.json', async () => {
  const lab = labCopy('l09-pass');
  mkdirSync(join(lab, 'tests', 'api'), { recursive: true });
  mkdirSync(join(lab, 'artifacts', 'L09'), { recursive: true });
  writeFileSync(join(lab, 'tests', 'api', 'zincbank-api.spec.ts'), VALID_API_SPEC);
  writeFileSync(join(lab, 'artifacts', 'L09', 'api-report.json'), JSON.stringify({ suites: [], stats: { expected: 2, unexpected: 1 } }));

  const r = await runNode('scripts/check-lab.mjs', ['L09', '--core'], { cwd: lab, env: cleanEnv() });
  assert.equal(r.code, 0, r.out);
  assert.match(line(r.stdout, 'API spec(s) exist in tests/api/'), /^PASS /);
  assert.match(line(r.stdout, 'API specs pass safety, no-fixed-waits, and no-hiders checks'), /^PASS /);
  assert.match(line(r.stdout, 'API specs test Idempotency-Key header behavior'), /^PASS /);
  assert.match(line(r.stdout, 'API specs test negative status'), /^PASS /);
  assert.match(line(r.stdout, 'API specs cite real PRD.md rules'), /^PASS /);
  assert.match(line(r.stdout, 'npm run gate passes'), /^PASS /);
  assert.match(line(r.stdout, 'API execution report'), /^PASS /);

  const best = JSON.parse(readFileSync(join(lab, 'artifacts', 'check-lab', 'L09-core.best.json'), 'utf8'));
  assert.equal(best.passed, true);
  assert.equal(best.lab, 'L09');
});

test('check:lab L09 full mode passes when ZincTM confirms filed API defect from pipeline/api-defects.json', async (t) => {
  const srv = await mockServer((req) => {
    if (req.method === 'POST' && req.url === '/api/v1/zinctm-token') return { status: 200, json: { token: 'ztm-short' } };
    if (req.method === 'POST' && req.url === '/api/auth/exchange') {
      return { status: 200, headers: { 'set-cookie': 'zinctm_sess=abc123; Path=/; HttpOnly' }, json: { ok: true } };
    }
    if (req.method === 'GET' && req.url === '/api/defects') {
      return { status: 200, json: { ok: true, data: { defects: [{ id: 'def-uuid-901', key: 'DEF-901', title: '[API-03] P11 BOLA' }] } } };
    }
    return { status: 404, json: { ok: false } };
  });
  t.after(() => srv.close());

  const lab = labCopy('l09-full-pass');
  mkdirSync(join(lab, 'tests', 'api'), { recursive: true });
  mkdirSync(join(lab, 'pipeline'), { recursive: true });
  writeFileSync(join(lab, 'tests', 'api', 'zincbank-api.spec.ts'), VALID_API_SPEC);
  writeFileSync(join(lab, 'pipeline', 'api-defects.json'), JSON.stringify([{ caseId: 'API-03', key: 'DEF-901', defectId: 'def-uuid-901' }]));

  const { real } = fakeHomes('l09-full');
  mkdirSync(join(real, '.cydeo'), { recursive: true });
  writeFileSync(join(real, '.cydeo', 'config.json'), JSON.stringify({ token: 'ai-lab-tok', proxyBaseUrl: `${srv.url}/api/v1` }));

  const r = await runNode('scripts/check-lab.mjs', ['L09'], {
    cwd: lab,
    env: cleanEnv({ HOME: real, CYDEO_REAL_HOME: real, ZINCTM_URL: srv.url }),
  });
  assert.equal(r.code, 0, r.out);
  assert.match(line(r.stdout, 'pipeline/api-defects.json records >= 1 API defect'), /^PASS /);
  assert.match(line(r.stdout, 'ZincTM confirms filed API defect(s)'), /^PASS /);
  assert.match(line(r.stdout, 'filed API defect exists in live ZincTM'), /^PASS .*DEF-901/);
});

test('check:lab L09 fails cleanly when tests/api/ is missing, or when a spec has unsafe imports, fixed waits, missing Idempotency-Key/negative status, or invented PRD rules', async () => {
  // Missing tests/api/ altogether
  const emptyLab = labCopy('l09-empty');
  const rEmpty = await runNode('scripts/check-lab.mjs', ['L09', '--core'], { cwd: emptyLab, env: cleanEnv() });
  assert.equal(rEmpty.code, 1);
  assert.match(line(rEmpty.stdout, 'API spec(s) exist in tests/api/'), /^FAIL /);
  assert.match(line(rEmpty.stdout, 'API execution report'), /^FAIL /);

  // Bad API spec violating safety, waits, hiders, Idempotency-Key, negative status, and PRD citations
  const badLab = labCopy('l09-bad');
  mkdirSync(join(badLab, 'tests', 'api'), { recursive: true });
  writeFileSync(join(badLab, 'tests', 'api', 'bad-api.spec.ts'), `import { readFileSync } from 'node:fs';
import { expect, test } from '../../fixtures';

test.skip('API-BAD invented rule XFER-999', async ({ page }) => {
  void readFileSync;
  await page.waitForTimeout(1000);
  const res = await page.request.get('/api/health');
  expect(res.status()).toBe(200);
});
`);
  const rBad = await runNode('scripts/check-lab.mjs', ['L09', '--core'], { cwd: badLab, env: cleanEnv() });
  assert.equal(rBad.code, 1);
  assert.match(line(rBad.stdout, 'API spec(s) exist in tests/api/'), /^PASS /);
  assert.match(line(rBad.stdout, 'API specs pass safety, no-fixed-waits, and no-hiders checks'), /^FAIL /);
  assert.match(line(rBad.stdout, 'API specs test Idempotency-Key header behavior'), /^FAIL /);
  assert.match(line(rBad.stdout, 'API specs test negative status'), /^FAIL /);
  assert.match(line(rBad.stdout, 'API specs cite real PRD.md rules'), /^FAIL .*XFER-999/);
  assert.match(line(rBad.stdout, 'npm run gate passes'), /^FAIL /);
  assert.match(line(rBad.stdout, 'API execution report'), /^FAIL /);

  // Full mode fails when pipeline/api-defects.json is absent even if --core passed
  const coreOnly = labCopy('l09-no-zinctm');
  mkdirSync(join(coreOnly, 'tests', 'api'), { recursive: true });
  mkdirSync(join(coreOnly, 'artifacts', 'L09'), { recursive: true });
  writeFileSync(join(coreOnly, 'tests', 'api', 'zincbank-api.spec.ts'), VALID_API_SPEC);
  writeFileSync(join(coreOnly, 'artifacts', 'L09', 'api-report.json'), JSON.stringify({ suites: [] }));
  const rFullFail = await runNode('scripts/check-lab.mjs', ['L09'], { cwd: coreOnly, env: cleanEnv() });
  assert.equal(rFullFail.code, 1);
  assert.match(line(rFullFail.stdout, 'pipeline/api-defects.json records >= 1 API defect'), /^FAIL /);
  assert.match(line(rFullFail.stdout, 'ZincTM confirms filed API defect(s)'), /^FAIL /);
});

// ── 3. check:lab L10 (Capstone: E2E Application with Agentic STLC) ────────────────────────────

function seedValidCapstone(lab, { withDeploy = false } = {}) {
  mkdirSync(join(lab, 'capstone', 'tests', 'ui'), { recursive: true });
  mkdirSync(join(lab, 'capstone', 'tests', 'api'), { recursive: true });
  mkdirSync(join(lab, 'capstone', 'tests', 'security'), { recursive: true });
  mkdirSync(join(lab, '.github', 'workflows'), { recursive: true });

  writeFileSync(join(lab, 'capstone', 'PRD.md'), `# ExpenseFlow — Capstone PRD
- **AUTH-1** Users sign in with email and password; empty fields show "Email and password required."
- **EXP-1** Authenticated users create an expense with exact integer-cent amount >= $0.01.
- **EXP-2** Users filter expenses by category and view exact running total.
- **API-1** POST /api/expenses returns HTTP 201 and enforces Idempotency-Key deduplication.
- **SEC-1** Unauthenticated /api/* calls return 401; cross-tenant GET /api/expenses/:id returns 404.
`);

  writeFileSync(join(lab, 'capstone', 'contract.md'), `# ExpenseFlow Testability Contract
## UI data-testid Selectors
- \`login-email-input\` · \`login-password-input\` · \`login-submit\` · \`login-error\`
- \`expense-title-input\` · \`expense-amount-input\` · \`expense-submit\` · \`expense-total\`

## REST API Contract
- \`POST /api/auth/login\` -> 200 session cookie | 401 UNAUTHENTICATED
- \`GET /api/expenses\` -> 200 list | 401 UNAUTHENTICATED
- \`POST /api/expenses\` -> 201 created | 400 INVALID_AMOUNT | 409 IDEMPOTENCY_KEY_REUSED
- \`GET /api/expenses/{id}\` -> 200 item | 404 NOT_FOUND
`);

  writeFileSync(join(lab, 'capstone', 'SESSION-PLAN.md'), `# Capstone Session Plan
## Slice 1 · Spec & Auth
Build schema, login flow, and AUTH-1 tests. Exit gate: lint + auth spec pass.
## Slice 2 · Core Expenses CRUD & API
Build POST/GET /api/expenses and UI form for EXP-1, EXP-2, API-1.
## Slice 3 · Full Agentic STLC & CI
Add security spec (SEC-1), sharded Playwright run, and .github/workflows/capstone-gate.yml.
## Slice 4 · Live Deploy & Defense
Deploy live URL into capstone/DEPLOY.md and finalize 3 battlecards in capstone/KIT-README.md.
`);

  writeFileSync(join(lab, 'capstone', 'tests', 'ui', 'expense-ui.spec.ts'), `import { test, expect } from '@playwright/test';

test('UI-01 Empty login and expense creation (AUTH-1, EXP-1)', async ({ page }) => {
  await page.goto('/login');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-error')).toHaveText('Email and password required.');
});
`);

  writeFileSync(join(lab, 'capstone', 'tests', 'api', 'expense-api.spec.ts'), `import { test, expect } from '@playwright/test';

test('API-01 POST /api/expenses validates payload and totals (API-1, EXP-2)', async ({ request }) => {
  const res = await request.post('/api/expenses', { data: { amountCents: 0 } });
  expect(res.status()).toBe(400);
});
`);

  writeFileSync(join(lab, 'capstone', 'tests', 'security', 'expense-sec.spec.ts'), `import { test, expect } from '@playwright/test';

test('SEC-01 Unauthenticated request blocked with 401 and cross-tenant returns 404 (SEC-1)', async ({ request }) => {
  const res = await request.get('/api/expenses');
  expect(res.status()).toBe(401);
});
`);

  writeFileSync(join(lab, '.github', 'workflows', 'capstone-gate.yml'), `name: Capstone Agentic STLC Gate
on:
  push:
    branches: [main]
  pull_request:
jobs:
  capstone-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: npx playwright test capstone/tests --shard=1/2
`);

  writeFileSync(join(lab, 'capstone', 'KIT-README.md'), `# ExpenseFlow Capstone Portfolio & Defense Kit

## Battlecard 1 (STAR): Spec-First Harness Eliminated Drift
Situation: Multi-session full-stack builds drift when agents invent selectors. Task: Lock PRD + contract first. Action: Enforced capstone/PRD.md, capstone/contract.md, and 4-layer guardrails. Result: 0 invented data-testid selectors across 18 Playwright tests.

## Battlecard 2 (STAR): Full-Stack UI + API + Security STLC
Situation: UI-only tests missed cross-tenant BOLA exposure. Task: Build 3-layer suite. Action: Added UI, API, and Security Playwright specs in CI. Result: Caught 2 real API/BOLA regressions pre-release.

## Battlecard 3 (STAR): Sharded CI & Live Deployment Verification
Situation: Needed fast, repeatable verification. Action: Sharded Playwright 2-way in capstone-gate.yml and verified live HTTPS deploy. Result: 100% green CI in 42s.

## Mutation Defense
Deleting hooks/guard.sh allows unsafe shell commands; .qwen/settings.json deny rules and security:agent catch the missing guard immediately.
`);

  if (withDeploy) {
    writeFileSync(join(lab, 'capstone', 'DEPLOY.md'), `# Live Capstone Deployment
- Production URL: https://expenseflow-capstone.vercel.app
- Commit SHA: 9f4e21a
- Verification: \`BASE_URL=https://expenseflow-capstone.vercel.app npx playwright test capstone/tests\` -> 18 passed (0 failed).
`);
  }
}

test('check:lab L10 --core passes on complete capstone artifacts without DEPLOY.md, and full mode passes with live DEPLOY.md', async () => {
  const lab = labCopy('l10-pass');
  seedValidCapstone(lab, { withDeploy: false });

  // --core passes without DEPLOY.md
  const rCore = await runNode('scripts/check-lab.mjs', ['L10', '--core'], { cwd: lab, env: cleanEnv() });
  assert.equal(rCore.code, 0, rCore.out);
  assert.match(line(rCore.stdout, 'capstone/PRD.md exists with >= 5 canonical rule IDs'), /^PASS /);
  assert.match(line(rCore.stdout, 'capstone/contract.md exists with data-testid and API contract'), /^PASS /);
  assert.match(line(rCore.stdout, 'capstone/SESSION-PLAN.md exists with session-sized slices'), /^PASS /);
  assert.match(line(rCore.stdout, 'capstone/tests/ includes UI spec(s)'), /^PASS /);
  assert.match(line(rCore.stdout, 'capstone/tests/ includes API spec(s)'), /^PASS /);
  assert.match(line(rCore.stdout, 'capstone/tests/ includes security/auth spec(s)'), /^PASS /);
  assert.match(line(rCore.stdout, 'capstone/tests/ have zero fixed waits and zero failure hiders'), /^PASS /);
  assert.match(line(rCore.stdout, 'capstone UI, API, and security specs cite capstone/PRD.md rules'), /^PASS /);
  assert.match(line(rCore.stdout, '.github/workflows/capstone-gate.yml exists'), /^PASS /);
  assert.match(line(rCore.stdout, 'capstone/KIT-README.md exists'), /^PASS /);

  // Full mode fails without DEPLOY.md
  const rNoDeploy = await runNode('scripts/check-lab.mjs', ['L10'], { cwd: lab, env: cleanEnv() });
  assert.equal(rNoDeploy.code, 1);
  assert.match(line(rNoDeploy.stdout, 'capstone/DEPLOY.md exists with live deployment URL'), /^FAIL /);

  // Full mode rejects localhost-only DEPLOY.md
  writeFileSync(join(lab, 'capstone', 'DEPLOY.md'), '# Local only\nRunning at https://localhost:3000 for testing only. Waiting for real cloud deploy.\n');
  const rLocalDeploy = await runNode('scripts/check-lab.mjs', ['L10'], { cwd: lab, env: cleanEnv() });
  assert.equal(rLocalDeploy.code, 1);
  assert.match(line(rLocalDeploy.stdout, 'capstone/DEPLOY.md exists with live deployment URL'), /^FAIL /);

  // Full mode passes with real live HTTPS deployment record
  seedValidCapstone(lab, { withDeploy: true });
  const rFull = await runNode('scripts/check-lab.mjs', ['L10'], { cwd: lab, env: cleanEnv() });
  assert.equal(rFull.code, 0, rFull.out);
  assert.match(line(rFull.stdout, 'capstone/DEPLOY.md exists with live deployment URL'), /^PASS .*https:\/\/expenseflow-capstone\.vercel\.app/);
  const best = JSON.parse(readFileSync(join(lab, 'artifacts', 'check-lab', 'L10.best.json'), 'utf8'));
  assert.equal(best.passed, true);
  assert.equal(best.lab, 'L10');
});

test('check:lab L10 fails on under-specified PRD, missing API/security specs, fixed waits, uncited rules, missing CI workflow, and short KIT-README', async () => {
  const lab = labCopy('l10-fail');
  mkdirSync(join(lab, 'capstone', 'tests', 'ui'), { recursive: true });

  // Only 2 rules (< 5) plus non-rule tokens UTF-8 / SHA-256 / TC-01 that must NOT count as PRD rules
  writeFileSync(join(lab, 'capstone', 'PRD.md'), '# Short PRD\nEncoding UTF-8, hash SHA-256, case TC-01.\n- **AUTH-1** Login.\n- **EXP-1** Create.\n');
  // Contract missing API endpoints
  writeFileSync(join(lab, 'capstone', 'contract.md'), '# Contract\n`login-submit` only.\n');
  // Too short SESSION-PLAN
  writeFileSync(join(lab, 'capstone', 'SESSION-PLAN.md'), '# Plan\nDo it.\n');
  // UI spec with waitForTimeout, test.skip, and NO real capstone PRD rule cited
  writeFileSync(join(lab, 'capstone', 'tests', 'ui', 'broken-ui.spec.ts'), `import { test, expect } from '@playwright/test';

test.skip('UI-01 no rule cited here', async ({ page }) => {
  await page.waitForTimeout(500);
  await expect(page.getByTestId('login-submit')).toBeVisible();
});
`);
  // Short KIT-README without 3 battlecards
  writeFileSync(join(lab, 'capstone', 'KIT-README.md'), '# Short Kit\nJust one paragraph.\n');

  const r = await runNode('scripts/check-lab.mjs', ['L10', '--core'], { cwd: lab, env: cleanEnv() });
  assert.equal(r.code, 1);
  assert.match(line(r.stdout, 'capstone/PRD.md exists with >= 5 canonical rule IDs'), /^FAIL .*\(2 rule/);
  assert.match(line(r.stdout, 'capstone/contract.md exists with data-testid and API contract'), /^FAIL /);
  assert.match(line(r.stdout, 'capstone/SESSION-PLAN.md exists with session-sized slices'), /^FAIL /);
  assert.match(line(r.stdout, 'capstone/tests/ includes UI spec(s)'), /^PASS /);
  assert.match(line(r.stdout, 'capstone/tests/ includes API spec(s)'), /^FAIL /);
  assert.match(line(r.stdout, 'capstone/tests/ includes security/auth spec(s)'), /^FAIL /);
  assert.match(line(r.stdout, 'capstone/tests/ have zero fixed waits and zero failure hiders'), /^FAIL /);
  assert.match(line(r.stdout, 'capstone UI, API, and security specs cite capstone/PRD.md rules'), /^FAIL /);
  assert.match(line(r.stdout, '.github/workflows/capstone-gate.yml exists'), /^FAIL /);
  assert.match(line(r.stdout, 'capstone/KIT-README.md exists'), /^FAIL /);
});
