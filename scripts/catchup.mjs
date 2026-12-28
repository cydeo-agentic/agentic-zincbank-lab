#!/usr/bin/env node
/**
 * Catch-up helper if a student falls behind in any session lab.
 * Usage: npm run catchup -- <L02|L04|L05|L07|MCP>
 * Never overwrites files you already wrote (writes <file>.catchup next to existing files).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';

const step = (process.argv[2] ?? '').toUpperCase();

const TEMPLATES = {
  L02: [
    {
      to: 'tests/lab/L02/login-gate.spec.ts',
      content: `import { expect, open, test } from '../../../fixtures';\n\ntest('L02-01 Empty sign-in rejected with deterministic error (AUTH-1)', async ({ page }) => {\n  await open(page, '/login');\n  await page.getByTestId('login-submit').click();\n  await expect(page.getByTestId('login-error')).toHaveText('Enter your email and password.');\n});\n`,
    },
  ],
  L04: [
    {
      to: 'mcp/evidence/server.ts',
      content: `import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';\nimport { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';\nimport { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';\nimport { join } from 'node:path';\nimport { z } from 'zod';\n\nconst server = new McpServer({ name: 'evidence', version: '1.0.0' });\n\nserver.registerTool(\n  'read_failure_evidence',\n  {\n    title: 'Read ZincBank Failure Evidence',\n    description: 'Read-only lookup of Playwright status JSON for a ZincBank test area.',\n    inputSchema: { area: z.string().regex(/^[a-zA-Z0-9._-]+$/) },\n    annotations: { readOnlyHint: true },\n  },\n  async ({ area }) => {\n    mkdirSync('artifacts/L04', { recursive: true });\n    const file = join('artifacts', 'status', \`\${area}.json\`);\n    const found = existsSync(file);\n    const data = found ? JSON.parse(readFileSync(file, 'utf8')) : { area, found: false, tests: [] };\n    const failed = (data.tests ?? []).filter((t: { status: string }) => t.status !== 'passed');\n    appendFileSync('artifacts/L04/calls.log', \`\${new Date().toISOString()} read_failure_evidence \${area} \${failed.length}\\n\`);\n    return { content: [{ type: 'text', text: JSON.stringify({ area, found, total: (data.tests ?? []).length, failed }, null, 2) }] };\n  },\n);\n\nconst transport = new StdioServerTransport();\nawait server.connect(transport);\n`,
      wireMcp: true,
    },
    {
      to: '.agents/skills/prove-a-defect/SKILL.md',
      content: `---\nname: prove-a-defect\ndescription: Write a verified, reproducible ZincBank defect report ready for ZincTM whenever a Playwright test fails on a product defect. Use when drafting, proving, or filing a ZincBank bug.\n---\n\n# Prove a ZincBank defect\n\n## Steps\n1. Read \`artifacts/failures.md\` and \`artifacts/status/<area>.json\` (or call the read-only \`evidence.read_failure_evidence\` tool). If failures.md says every test passed and points to \`artifacts/failures.prev.md\`, read that file instead.\n2. Quote the broken rule verbatim from \`PRD.md\` under **Expected**.\n3. Copy exact Expected vs. Actual values, Case ID, Trace path, and Screenshot path character by character from \`artifacts/failures.md\`.\n\n## Output template\n\`\`\`markdown\n# [<Case ID>] <one-line title>\nPRD rule: <exact rule ID>\nSteps: 1. ... 2. ... 3. ...\nExpected: <exact PRD / approved case value>\nActual: <exact received value from artifacts/failures.md>\nEvidence:\n- Spec: <file:line>\n- Trace: <artifacts/evidence/.../trace.zip>\n- Screenshot: <artifacts/evidence/.../screenshot.png>\nSeverity: <who loses what>\n\`\`\`\n\n## Rules\n- Never invent IDs, amounts, or file paths.\n- Never edit the failing test to make it pass.\n`,
      allowSkill: 'Skill(prove-a-defect)',
    },
  ],
  L05: [
    {
      to: 'pipeline/test-plan.md',
      content: `# Test plan: ZincBank\n## Scope\n- In scope: Transfers, Bill Pay, P2P, Profile persistence on https://zincbank.cydeo.io.\n- Out of scope: Admin seed endpoints, load testing.\n## Approach\nBoundary testing on exact cents and P2P limits, negative tests on overdraft/same-account, idempotency checks on duplicate submits, and reload persistence on profile updates.\n## Traceability\n| Rule | What we will check | Planned cases |\n|---|---|---|\n| AUTH-1 | Login heading and validation messages | 2 functional/negative |\n| XFER-1 | Valid internal transfer exact balance | 2 functional/boundary |\n| XFER-2 | Overdraft and same-account rejection | 2 negative |\n| XFER-3 | Exact integer-cent parsing ($0.29, $1.15, $2.50) | 2 boundary |\n| XFER-4 | Post-transfer banner shows new balance | 1 functional |\n| BILL-2 | Bill pay returns 201 and updates balance | 2 functional |\n| P2P-1 | P2P review displays recipient email | 1 functional |\n| PROF-1 | Profile address persists across reload | 1 functional |\n## Risks\n1. Floating-point truncation losing cents on money movement.\n2. Partial failures reporting HTTP 500 after debiting the ledger.\n3. Optimistic UI echoes hiding failed database persistence.\n## Questions for the team\n1. Should a transfer of exactly $0.00 return INVALID_AMOUNT before hitting the API?\n2. Does the $5,000.00 daily P2P limit reset at midnight UTC or customer local time?\n`,
    },
  ],
  L07: [
    {
      to: 'run-stlc.sh',
      executable: true,
      content: `#!/usr/bin/env bash\n# Deterministic outer-loop runner for headless Agentic STLC (Session 7).\n# Supports AGENT_CMD, GATE_CMD, MAX_ATTEMPTS (default 2), TIMEOUT_SEC (default 180), and STOP kill-switch.\nset -euo pipefail\n\nMAX_ATTEMPTS="\${MAX_ATTEMPTS:-2}"\nTIMEOUT_SEC="\${TIMEOUT_SEC:-180}"\nAGENT_CMD="\${AGENT_CMD:-cydeo -p \\"Use the failure-investigator then test-healer agents to repair broken locators only.\\"}"\nGATE_CMD="\${GATE_CMD:-npm run heal:check}"\n\nif [ -f STOP ]; then\n  echo "STOP kill-switch detected. Halting cleanly." >&2\n  exit 3\nfi\n\nLAST_ERR=""\nfor attempt in $(seq 1 "$MAX_ATTEMPTS"); do\n  if [ -f STOP ]; then\n    echo "STOP kill-switch detected before attempt $attempt." >&2\n    exit 3\n  fi\n  echo "=== Outer Loop Attempt $attempt / $MAX_ATTEMPTS ==="\n  eval "$AGENT_CMD" || true\n  if OUT="$(eval "$GATE_CMD" 2>&1)"; then\n    echo "$OUT"\n    echo "GATE PASSED on attempt $attempt."\n    exit 0\n  else\n    LAST_ERR="$OUT"\n    echo "Gate failed on attempt $attempt."\n  fi\ndone\n\ncat > BLOCKED.md <<EOF\n# BLOCKED — Outer Loop Halted Honestly\n- Attempts exhausted: $MAX_ATTEMPTS\n- Timestamp: $(date -u +%Y-%m-%dT%H:%M:%SZ)\n- Gate command: \\\`$GATE_CMD\\\`\n\n## Last Gate Diagnostic\n\\\`\\\`\\\`\n$LAST_ERR\n\\\`\\\`\\\`\nEOF\n\necho "Wrote BLOCKED.md after $MAX_ATTEMPTS failed attempts (exit 3)." >&2\nexit 3\n`,
    },
  ],
  MCP: [
    {
      to: 'mcp/my-playwright/server.ts',
      wireCustomMcp: { name: 'my-playwright', command: 'npx', args: ['tsx', 'mcp/my-playwright/server.ts'] },
      content: `import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { chromium } from '@playwright/test';
import { appendFileSync, mkdirSync, statSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const BASE_URL = (process.env.BASE_URL ?? 'https://zincbank.cydeo.io').replace(/\\/+$/, '');
const ALLOWED_ORIGIN = new URL(BASE_URL).origin;
const OUT_DIR = 'artifacts/mcp-playwright';
const LOG_FILE = join(OUT_DIR, 'calls.log');

// Ensure Chromium resolves even when launched inside the agent's isolated ~/.cydeo/qwen-home.
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && /\\.cydeo[\\\\/]qwen-home[\\\\/]?$/.test(process.env.HOME ?? '')) {
  const realHome = process.env.CYDEO_REAL_HOME || userInfo().homedir;
  process.env.PLAYWRIGHT_BROWSERS_PATH = process.platform === 'darwin'
    ? join(realHome, 'Library', 'Caches', 'ms-playwright')
    : join(realHome, '.cache', 'ms-playwright');
}

function safeUrl(relPath: string): string {
  if (!relPath.startsWith('/') || relPath.startsWith('//') || /[:\\s]|\\.\\./.test(relPath)) {
    throw new Error(\`Refused path "\${relPath}": only relative ZincBank paths starting with "/" are allowed.\`);
  }
  const url = new URL(relPath, BASE_URL);
  if (url.origin !== ALLOWED_ORIGIN) {
    throw new Error(\`Refused external origin "\${url.origin}": only \${ALLOWED_ORIGIN} is allowed.\`);
  }
  return url.toString();
}

function audit(tool: string, path: string, status: string): void {
  mkdirSync(OUT_DIR, { recursive: true });
  appendFileSync(LOG_FILE, \`\${new Date().toISOString()} \${tool} \${path} \${status}\\n\`);
}

async function withPage<T>(relPath: string, fn: (page: import('@playwright/test').Page, url: string) => Promise<T>): Promise<T> {
  const url = safeUrl(relPath);
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_MCP_EXECUTABLE_PATH || undefined,
  });
  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.locator('[data-testid]').first().waitFor({ timeout: 10_000 }).catch(() => {});
    return await fn(page, url);
  } finally {
    await browser.close().catch(() => {});
  }
}

const server = new McpServer({ name: 'my-playwright', version: '1.0.0' });

server.registerTool(
  'pw_inspect_page',
  {
    title: 'Inspect ZincBank Page',
    description: 'Read-only inspection of a live ZincBank page returning title, heading, and every data-testid.',
    inputSchema: { path: z.string().min(1) },
    annotations: { readOnlyHint: true },
  },
  async ({ path }) => {
    try {
      const data = await withPage(path, async (page, url) => {
        const title = await page.title();
        const heading = (await page.locator('h1, h2').first().innerText().catch(() => '')).trim();
        const testIds = await page.evaluate(() =>
          [...new Set(Array.from(document.querySelectorAll('[data-testid]')).map((el) => el.getAttribute('data-testid') || '').filter(Boolean))].sort(),
        );
        return { url, title, heading, testIdCount: testIds.length, testIds };
      });
      audit('pw_inspect_page', path, 'ok');
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    } catch (err) {
      audit('pw_inspect_page', path, 'error');
      return { isError: true, content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }] };
    }
  },
);

server.registerTool(
  'pw_check_text',
  {
    title: 'Check Element Text by data-testid',
    description: 'Read-only text check for a specific data-testid element on a live ZincBank page.',
    inputSchema: { path: z.string().min(1), testId: z.string().regex(/^[a-z0-9-]+$/) },
    annotations: { readOnlyHint: true },
  },
  async ({ path, testId }) => {
    try {
      const data = await withPage(path, async (page, url) => {
        const loc = page.getByTestId(testId);
        const found = (await loc.count()) > 0;
        const text = found ? (await loc.first().innerText()).trim() : '';
        return { url, testId, found, text };
      });
      audit('pw_check_text', path, 'ok');
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    } catch (err) {
      audit('pw_check_text', path, 'error');
      return { isError: true, content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }] };
    }
  },
);

server.registerTool(
  'pw_screenshot',
  {
    title: 'Capture ZincBank Screenshot',
    description: 'Capture a PNG screenshot of a live ZincBank page into artifacts/mcp-playwright/.',
    inputSchema: { path: z.string().min(1), name: z.string().regex(/^[a-zA-Z0-9_-]{1,50}$/) },
    annotations: { readOnlyHint: false },
  },
  async ({ path, name }) => {
    try {
      mkdirSync(OUT_DIR, { recursive: true });
      const file = join(OUT_DIR, \`\${name}.png\`);
      const data = await withPage(path, async (page, url) => {
        await page.screenshot({ path: file, fullPage: true });
        return { url, file, bytes: statSync(file).size };
      });
      audit('pw_screenshot', path, 'ok');
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    } catch (err) {
      audit('pw_screenshot', path, 'error');
      return { isError: true, content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }] };
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
`,
    },
    {
      to: 'mcp/my-zinctm/server.ts',
      wireCustomMcp: { name: 'my-zinctm', command: 'npx', args: ['tsx', 'mcp/my-zinctm/server.ts'] },
      content: `import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const ZINCTM_URL = (process.env.ZINCTM_URL ?? 'https://zinctm.cydeo.io').replace(/\\/+$/, '');
const OUT_DIR = 'artifacts/mcp-zinctm';
const LOG_FILE = join(OUT_DIR, 'calls.log');

let cookieHeader = '';

function readDotEnv(key: string): string {
  if (!existsSync('.env')) return '';
  for (const line of readFileSync('.env', 'utf8').split('\\n')) {
    const m = line.match(/^\\s*([A-Z0-9_]+)\\s*=\\s*(.*)\\s*$/);
    if (m && m[1] === key) return m[2].replace(/^['"]|['"]$/g, '');
  }
  return '';
}

function realHome(): string {
  return (process.env.CYDEO_REAL_HOME || userInfo().homedir).replace(/[\\\\/]+$/, '');
}

function audit(tool: string, status: number): void {
  mkdirSync(OUT_DIR, { recursive: true });
  appendFileSync(LOG_FILE, \`\${new Date().toISOString()} \${tool} \${status}\\n\`);
}

async function resolveZinctmToken(): Promise<string> {
  const direct = process.env.ZINCTM_TOKEN || readDotEnv('ZINCTM_TOKEN');
  if (direct) return direct;

  // Fallback: mint a short-lived ztm_ token from the student's existing cydeo login session.
  const cfgPath = join(realHome(), '.cydeo', 'config.json');
  if (!existsSync(cfgPath)) throw new Error('No ZINCTM_TOKEN in .env and not logged in via cydeo login.');
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8')) as { token?: string; proxyBaseUrl?: string };
  if (!cfg.token) throw new Error('Run \`cydeo login\` or set ZINCTM_TOKEN in .env first.');
  const proxy = (cfg.proxyBaseUrl ?? 'https://ai.cydeo.com/api/v1').replace(/\\/+$/, '');
  const res = await fetch(\`\${proxy}/zinctm-token\`, {
    method: 'POST',
    headers: { Authorization: \`Bearer \${cfg.token}\` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(\`Could not mint ZincTM token (HTTP \${res.status}).\`);
  const body = (await res.json()) as { token?: string };
  if (!body.token) throw new Error('Empty ZincTM token response.');
  return body.token;
}

async function ensureSession(force = false): Promise<void> {
  if (cookieHeader && !force) return;
  const token = await resolveZinctmToken();
  const res = await fetch(\`\${ZINCTM_URL}/api/auth/exchange\`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-zinctm-surface': 'mcp' },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(\`ZincTM /api/auth/exchange failed (HTTP \${res.status}).\`);
  const cookies = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).filter((c) => !/=$/.test(c));
  if (!cookies.length) throw new Error('ZincTM exchange returned no session cookies.');
  cookieHeader = cookies.join('; ');
}

async function api(tool: string, path: string, method: 'GET' | 'POST' | 'PATCH' = 'GET', body?: unknown) {
  await ensureSession();
  const call = () =>
    fetch(\`\${ZINCTM_URL}\${path}\`, {
      method,
      headers: {
        cookie: cookieHeader,
        'x-zinctm-surface': 'mcp',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });

  let res = await call();
  if (res.status === 401) {
    await ensureSession(true);
    res = await call();
  }
  audit(tool, res.status);
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; data?: unknown; error?: unknown };
  if (!res.ok || json.ok === false) {
    return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({ status: res.status, error: json.error ?? 'Request failed' }, null, 2) }] };
  }
  return { content: [{ type: 'text' as const, text: JSON.stringify(json.data ?? json, null, 2) }] };
}

const server = new McpServer({ name: 'my-zinctm', version: '1.0.0' });

server.registerTool(
  'my_tm_whoami',
  {
    title: 'ZincTM WhoAmI',
    description: 'Read-only check returning your signed-in ZincTM member profile.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => api('my_tm_whoami', '/api/me'),
);

server.registerTool(
  'my_tm_list_requirements',
  {
    title: 'List ZincTM Requirements',
    description: 'Read-only list of ZincBank requirements in ZincTM (optional moduleCode A-H).',
    inputSchema: { moduleCode: z.string().regex(/^[A-H]$/).optional() },
    annotations: { readOnlyHint: true },
  },
  async ({ moduleCode }) => api('my_tm_list_requirements', moduleCode ? \`/api/requirements?moduleCode=\${moduleCode}\` : '/api/requirements'),
);

server.registerTool(
  'my_tm_update_requirement',
  {
    title: 'Update ZincTM Requirement',
    description: 'Rewrite a ZincTM requirement title and/or acceptanceCriteria after analysis.',
    inputSchema: {
      id: z.string().uuid(),
      title: z.string().min(1).max(300).optional(),
      acceptanceCriteria: z.string().min(1).max(4000).optional(),
    },
    annotations: { readOnlyHint: false },
  },
  async ({ id, title, acceptanceCriteria }) => {
    const patch: Record<string, string> = {};
    if (title !== undefined) patch.title = title;
    if (acceptanceCriteria !== undefined) patch.acceptanceCriteria = acceptanceCriteria;
    return api('my_tm_update_requirement', \`/api/requirements/\${id}\`, 'PATCH', patch);
  },
);

server.registerTool(
  'my_tm_list_test_cases',
  {
    title: 'List ZincTM Test Cases',
    description: 'Read-only list of your test cases in ZincTM (optional status and label filter).',
    inputSchema: {
      status: z.enum(['draft', 'ready', 'deprecated']).optional(),
      label: z.string().optional(),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ status, label }) => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (label) qs.set('label', label);
    const suffix = qs.toString() ? \`?\${qs.toString()}\` : '';
    return api('my_tm_list_test_cases', \`/api/test-cases\${suffix}\`);
  },
);

server.registerTool(
  'my_tm_create_test_case',
  {
    title: 'Create ZincTM Test Case',
    description: 'Create a new test case in live ZincTM linked to a requirement.',
    inputSchema: {
      title: z.string().min(3).max(300),
      expectedResult: z.string().min(1).max(4000),
      requirementId: z.string().uuid().optional(),
      preconditions: z.string().optional(),
      steps: z.array(z.string()).optional(),
      testType: z.enum(['functional', 'negative', 'boundary', 'e2e', 'api', 'regression', 'security']).optional(),
      priority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
      status: z.enum(['draft', 'ready', 'deprecated']).optional(),
      labels: z.array(z.string()).optional(),
    },
    annotations: { readOnlyHint: false },
  },
  async (args) => api('my_tm_create_test_case', '/api/test-cases', 'POST', {
    ...args,
    testType: args.testType ?? 'functional',
    priority: args.priority ?? 'P2',
    status: args.status ?? 'ready',
  }),
);

server.registerTool(
  'my_tm_update_test_case',
  {
    title: 'Update ZincTM Test Case',
    description: 'Update fields on an existing test case in live ZincTM.',
    inputSchema: {
      id: z.string().uuid(),
      title: z.string().min(3).max(300).optional(),
      expectedResult: z.string().min(1).max(4000).optional(),
      requirementId: z.string().uuid().optional(),
      preconditions: z.string().optional(),
      steps: z.array(z.string()).optional(),
      testType: z.enum(['functional', 'negative', 'boundary', 'e2e', 'api', 'regression', 'security']).optional(),
      priority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
      status: z.enum(['draft', 'ready', 'deprecated']).optional(),
      labels: z.array(z.string()).optional(),
    },
    annotations: { readOnlyHint: false },
  },
  async ({ id, ...patch }) => api('my_tm_update_test_case', \`/api/test-cases/\${id}\`, 'PATCH', patch),
);

server.registerTool(
  'my_tm_review_test_case',
  {
    title: 'Review ZincTM Test Case',
    description: 'Record a QA evaluation verdict (approved, needs_work, rejected) and findings on a ZincTM test case.',
    inputSchema: {
      id: z.string().uuid(),
      verdict: z.enum(['approved', 'needs_work', 'rejected']),
      findings: z.array(z.string()).optional(),
      summary: z.string().max(2000).optional(),
      reviewer: z.string().optional(),
    },
    annotations: { readOnlyHint: false },
  },
  async ({ id, ...body }) => api('my_tm_review_test_case', \`/api/test-cases/\${id}/reviews\`, 'POST', {
    ...body,
    reviewer: body.reviewer ?? 'agent',
  }),
);

server.registerTool(
  'my_tm_link_script',
  {
    title: 'Link Playwright Script in ZincTM',
    description: 'Link an automated Playwright spec to a ZincTM test case so coverage updates to automated.',
    inputSchema: {
      testCaseId: z.string().uuid(),
      framework: z.enum(['playwright', 'selenium-java', 'api', 'other']).optional(),
      filePath: z.string().max(500).optional(),
      specName: z.string().max(300).optional(),
      automationStatus: z.enum(['not_automated', 'in_progress', 'automated', 'blocked']).optional(),
      notes: z.string().optional(),
    },
    annotations: { readOnlyHint: false },
  },
  async (args) => api('my_tm_link_script', '/api/scripts', 'POST', {
    ...args,
    framework: args.framework ?? 'playwright',
    automationStatus: args.automationStatus ?? 'automated',
  }),
);

server.registerTool(
  'my_tm_file_defect',
  {
    title: 'File ZincTM Defect',
    description: 'File a verified product defect into live ZincTM (least-privilege: create only, no delete).',
    inputSchema: {
      title: z.string().min(3).max(300),
      description: z.string().min(5),
      expectedResult: z.string().min(1),
      actualResult: z.string().min(1),
      stepsToReproduce: z.string().optional(),
      severity: z.enum(['S1', 'S2', 'S3', 'S4']).optional(),
      priority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
      requirementId: z.string().uuid().optional(),
      testCaseId: z.string().uuid().optional(),
      labels: z.array(z.string()).optional(),
    },
    annotations: { readOnlyHint: false },
  },
  async (args) => api('my_tm_file_defect', '/api/defects', 'POST', {
    ...args,
    severity: args.severity ?? 'S2',
    priority: args.priority ?? 'P2',
  }),
);

const transport = new StdioServerTransport();
await server.connect(transport);
`,
    },
  ],
};

if (!TEMPLATES[step]) {
  console.log(`Usage: npm run catchup -- <${Object.keys(TEMPLATES).join('|')}>`);
  process.exit(2);
}

for (const item of TEMPLATES[step]) {
  const dest = existsSync(item.to) ? `${item.to}.catchup` : item.to;
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, item.content);
  if (item.executable) chmodSync(dest, 0o755);
  console.log(`Wrote ${dest}`);

  if (item.wireMcp || item.allowSkill || item.wireCustomMcp) {
    const cfg = JSON.parse(readFileSync('.qwen/settings.json', 'utf8'));
    if (item.allowSkill && !(cfg.permissions?.allow ?? []).includes(item.allowSkill)) {
      cfg.permissions.allow.push(item.allowSkill);
    }
    if (item.wireMcp) {
      cfg.mcpServers = cfg.mcpServers ?? {};
      cfg.mcpServers.evidence = { command: 'npx', args: ['tsx', 'mcp/evidence/server.ts'] };
    }
    if (item.wireCustomMcp) {
      cfg.mcpServers = cfg.mcpServers ?? {};
      cfg.mcpServers[item.wireCustomMcp.name] = { command: item.wireCustomMcp.command, args: item.wireCustomMcp.args };
    }
    writeFileSync('.qwen/settings.json', JSON.stringify(cfg, null, 2) + '\n');
    console.log('Updated .qwen/settings.json (restart cydeo to load changes).');
    if (item.wireMcp) console.log('Next: run `cydeo mcp approve evidence` before restarting cydeo.');
    if (item.wireCustomMcp) console.log(`Next: run \`cydeo mcp approve ${item.wireCustomMcp.name}\` before restarting cydeo.`);
  }
}
