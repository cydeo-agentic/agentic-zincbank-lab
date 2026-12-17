#!/usr/bin/env node
/**
 * Deterministic smoke verifier for student-built ZincTM MCP server (`mcp/my-zinctm/server.ts`).
 * Run: npm run mcp:test:zinctm
 * Launches the server over stdio, checks tools, least privilege (zero delete tools),
 * live ZincTM auth (`my_tm_whoami`), live requirements read (`my_tm_list_requirements`),
 * and secret-free audit logging (`artifacts/mcp-zinctm/calls.log`).
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const SERVER = 'mcp/my-zinctm/server.ts';
const LOG = 'artifacts/mcp-zinctm/calls.log';

let failed = 0;
const say = (ok, msg) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
};
const textOf = (res) => (res?.content ?? []).map((c) => c.text ?? '').join('\n');
const logLines = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean).length : 0);

console.log('\nZincTM MCP From-Scratch Smoke Check (mcp/my-zinctm/server.ts)\n');

if (!existsSync(SERVER)) {
  say(false, `${SERVER} does not exist yet (build it with plain \`cydeo\`, or run \`npm run catchup -- MCP\`)`);
  process.exit(1);
}

mkdirSync('artifacts/mcp-zinctm', { recursive: true });

const transport = new StdioClientTransport({
  command: 'npx',
  args: ['tsx', SERVER],
  env: { ...process.env },
  stderr: 'pipe',
});
const client = new Client({ name: 'lab-zinctm-mcp-smoke', version: '1.0.0' });

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);

  const required = [
    'my_tm_whoami',
    'my_tm_list_requirements',
    'my_tm_update_requirement',
    'my_tm_list_test_cases',
    'my_tm_create_test_case',
    'my_tm_update_test_case',
    'my_tm_review_test_case',
    'my_tm_link_script',
    'my_tm_file_defect',
  ];
  say(
    required.every((r) => names.includes(r)),
    `exposes required tools: ${required.join(', ')} (found: ${names.join(', ') || 'none'})`,
  );

  const readDefs = ['my_tm_whoami', 'my_tm_list_requirements', 'my_tm_list_test_cases'].map((n) => tools.find((t) => t.name === n));
  say(
    readDefs.every((d) => d?.annotations?.readOnlyHint === true),
    'read-only tools declare annotations.readOnlyHint = true',
  );

  // Least-privilege check: ZERO delete/remove tools!
  const destructive = names.filter((n) => /delete|remove|drop|purge/i.test(n));
  say(
    destructive.length === 0,
    destructive.length === 0
      ? 'least-privilege check: zero delete/remove tools exposed'
      : `destructive tool(s) exposed: ${destructive.join(', ')}`,
  );

  const before = logLines();

  // 1. Live ZincTM identity check
  const meRes = await client.callTool({ name: 'my_tm_whoami', arguments: {} });
  const meText = textOf(meRes);
  say(
    !meRes.isError && /email|displayName|member|cohort|role/i.test(meText) && !/UNAUTHENTICATED|401/.test(meText),
    'my_tm_whoami() authenticates live against https://zinctm.cydeo.io (zero 401!)',
  );

  // 2. Live ZincTM requirements read
  const reqRes = await client.callTool({ name: 'my_tm_list_requirements', arguments: { moduleCode: 'D' } });
  const reqText = textOf(reqRes);
  say(
    !reqRes.isError && /requirements|module|title|XFER|Moving Money|REQ/i.test(reqText),
    'my_tm_list_requirements({ moduleCode: "D" }) returns real ZincBank requirements',
  );

  // 3. Live ZincTM test-cases read
  const tcRes = await client.callTool({ name: 'my_tm_list_test_cases', arguments: {} });
  const tcText = textOf(tcRes);
  say(
    !tcRes.isError && /testCases|count|\[\]/i.test(tcText),
    'my_tm_list_test_cases() returns live test-case list from ZincTM',
  );

  // 4. Audit log + zero secret leakage check
  const logBody = existsSync(LOG) ? readFileSync(LOG, 'utf8') : '';
  say(logLines() >= before + 3, `server appended audit entries to ${LOG}`);
  say(!/ztm_|sb-.*auth|Bearer\s+[A-Za-z0-9_-]{10}/i.test(logBody), 'audit log contains zero leaked tokens or cookies');
} catch (err) {
  say(false, `could not start or call ${SERVER}: ${err.message}`);
} finally {
  await client.close().catch(() => {});
}

console.log(`\n${failed ? `${failed} check(s) failed.` : 'ALL ZINCTM MCP CHECKS PASSED.'}\n`);
process.exit(failed ? 1 : 0);
