#!/usr/bin/env node
/**
 * Session 4 (L04) MCP smoke test: launches mcp/evidence/server.ts over stdio,
 * verifies tool listing, read-only lookup of Playwright run artifacts, and server-side logging.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

mkdirSync('artifacts/status', { recursive: true });
mkdirSync('artifacts/L04', { recursive: true });

// Ensure at least one fixture status exists so smoke check works before S6 full run.
const samplePath = 'artifacts/status/sample-smoke.json';
if (!existsSync(samplePath)) {
  writeFileSync(samplePath, JSON.stringify({
    area: 'sample-smoke',
    ranAt: new Date().toISOString(),
    gate: 'pass',
    tests: [{ id: 'ZB-BILL-01', title: 'ZB-BILL-01 Pay a bill', status: 'failed', kind: 'assertion', expected: 'Paid — new balance $90.00.', received: 'INTERNAL_ERROR' }],
  }, null, 2) + '\n');
}

const logLines = () => (existsSync('artifacts/L04/calls.log') ? readFileSync('artifacts/L04/calls.log', 'utf8').split('\n').filter(Boolean).length : 0);
const transport = new StdioClientTransport({ command: 'npx', args: ['tsx', 'mcp/evidence/server.ts'], stderr: 'ignore' });
const client = new Client({ name: 'lab-l04-smoke', version: '1.0.0' });
let failed = 0;
const say = (ok, msg) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); };
const textOf = (res) => (res.content ?? []).map((c) => c.text ?? '').join('\n');

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  say(names.includes('read_failure_evidence'), `server exposes read_failure_evidence (${names.join(', ')})`);

  const toolDef = tools.find((t) => t.name === 'read_failure_evidence');
  say(toolDef?.annotations?.readOnlyHint === true, 'tool declares annotations.readOnlyHint = true');

  const before = logLines();
  const res = textOf(await client.callTool({ name: 'read_failure_evidence', arguments: { area: 'sample-smoke' } }));
  say(res.includes('ZB-BILL-01') && res.includes('INTERNAL_ERROR'), 'read_failure_evidence("sample-smoke") returns real failure evidence');
  say(logLines() > before, 'server appended audit line to artifacts/L04/calls.log');

  const missing = textOf(await client.callTool({ name: 'read_failure_evidence', arguments: { area: 'nonexistent-area' } }));
  say(!/ZB-BILL-01/.test(missing), 'unknown area returns clean empty/not-found result (no hallucination)');
} catch (err) {
  say(false, `could not start or call mcp/evidence/server.ts: ${err.message}`);
} finally {
  await client.close().catch(() => {});
}
process.exit(failed ? 1 : 0);
