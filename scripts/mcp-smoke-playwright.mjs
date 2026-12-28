#!/usr/bin/env node
/**
 * Deterministic smoke verifier for student-built Playwright MCP server (`mcp/my-playwright/server.ts`).
 * Run: npm run mcp:test:playwright
 * Launches the server over stdio, checks tools, readOnlyHint, live ZincBank DOM inspection,
 * real PNG screenshot output, SSRF external-domain refusal, and audit log (`artifacts/mcp-playwright/calls.log`).
 */
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { withBrowsersPath } from './lib/env.mjs';

const SERVER = 'mcp/my-playwright/server.ts';
const LOG = 'artifacts/mcp-playwright/calls.log';

let failed = 0;
const say = (ok, msg) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
};
const textOf = (res) => (res?.content ?? []).map((c) => c.text ?? '').join('\n');
const logLines = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean).length : 0);

console.log('\nPlaywright MCP From-Scratch Smoke Check (mcp/my-playwright/server.ts)\n');

if (!existsSync(SERVER)) {
  say(false, `${SERVER} does not exist yet (build it with plain \`cydeo\`, or run \`npm run catchup -- MCP\`)`);
  process.exit(1);
}

mkdirSync('artifacts/mcp-playwright', { recursive: true });

const transport = new StdioClientTransport({
  command: 'npx',
  args: ['tsx', SERVER],
  env: withBrowsersPath(process.env),
  stderr: 'pipe',
});
const client = new Client({ name: 'lab-playwright-mcp-smoke', version: '1.0.0' });

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  say(
    names.includes('pw_inspect_page') && names.includes('pw_check_text') && names.includes('pw_screenshot'),
    `exposes required tools: pw_inspect_page, pw_check_text, pw_screenshot (found: ${names.join(', ') || 'none'})`,
  );

  const inspectDef = tools.find((t) => t.name === 'pw_inspect_page');
  const checkDef = tools.find((t) => t.name === 'pw_check_text');
  say(
    inspectDef?.annotations?.readOnlyHint === true && checkDef?.annotations?.readOnlyHint === true,
    'read-only tools declare annotations.readOnlyHint = true',
  );

  const before = logLines();

  // 1. Live DOM inspection of https://zincbank.cydeo.io/login
  const inspectRes = await client.callTool({ name: 'pw_inspect_page', arguments: { path: '/login' } });
  const inspectText = textOf(inspectRes);
  say(
    !inspectRes.isError && inspectText.includes('login-email-input') && inspectText.includes('login-submit'),
    'pw_inspect_page("/login") reads live ZincBank data-testid elements (login-email-input, login-submit)',
  );

  // 2. Live element text verification
  const textRes = await client.callTool({ name: 'pw_check_text', arguments: { path: '/login', testId: 'login-submit' } });
  const checkText = textOf(textRes);
  say(
    !textRes.isError && /sign in/i.test(checkText),
    'pw_check_text("/login", "login-submit") reads live button text from ZincBank',
  );

  // 3. Live PNG screenshot
  const shotRes = await client.callTool({ name: 'pw_screenshot', arguments: { path: '/login', name: 'smoke-login' } });
  const shotPath = 'artifacts/mcp-playwright/smoke-login.png';
  const shotOk = !shotRes.isError && existsSync(shotPath) && statSync(shotPath).size > 2_000;
  say(shotOk, `pw_screenshot("/login", "smoke-login") wrote real PNG (${shotOk ? `${statSync(shotPath).size} bytes` : 'missing'})`);

  // 4. SSRF security boundary check (must refuse external domains!)
  let ssrfBlocked = false;
  try {
    const evil = await client.callTool({ name: 'pw_inspect_page', arguments: { path: 'https://example.com' } });
    const evilText = textOf(evil);
    ssrfBlocked = Boolean(evil.isError) || /refus|reject|invalid|only|allowed|zincbank|error/i.test(evilText);
  } catch {
    ssrfBlocked = true;
  }
  say(ssrfBlocked, 'SSRF security guard blocks external URL ("https://example.com")');

  // 5. Audit log
  say(logLines() >= before + 3, `server appended audit entries to ${LOG}`);
} catch (err) {
  say(false, `could not start or call ${SERVER}: ${err.message}`);
} finally {
  await client.close().catch(() => {});
}

console.log(`\n${failed ? `${failed} check(s) failed.` : 'ALL PLAYWRIGHT MCP CHECKS PASSED.'}\n`);
process.exit(failed ? 1 : 0);
