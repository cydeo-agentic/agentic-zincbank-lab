/**
 * T2-15 Starter Skeleton — Read-Only MCP Tool (`mcp/evidence/starter.ts`).
 *
 * Copy this starter to `mcp/evidence/server.ts` and complete the TODO steps below.
 * Then test it deterministically with:
 *   node scripts/mcp-smoke.mjs
 *
 * SECURITY LESSON (Law of Code-Level Enforcement):
 *   `annotations: { readOnlyHint: true }` is ONLY a metadata label (a sticker on the door).
 *   Real read-only security comes from your CODE:
 *     1. Strictly validate `area` with a safe regex (blocks `../.env` path traversal).
 *     2. Read ONLY from `artifacts/status/<area>.json` (never arbitrary paths).
 *     3. Never run shell commands, never write outside `artifacts/L04/calls.log`, never delete files.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const server = new McpServer({ name: 'evidence', version: '1.0.0' });

server.registerTool(
  'read_failure_evidence',
  {
    title: 'Read ZincBank Failure Evidence',
    description: 'Read-only lookup of Playwright status JSON for a ZincBank test area.',
    // Code-level allow-list: only letters, digits, dots, underscores, and hyphens (blocks ../ traversal).
    inputSchema: {
      area: z.string().regex(/^[a-zA-Z0-9._-]+$/),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ area }) => {
    mkdirSync('artifacts/L04', { recursive: true });

    // TODO (T2-15 Step 1): Resolve the safe path inside `artifacts/status/<area>.json`.
    const file = join('artifacts', 'status', `${area}.json`);
    const found = existsSync(file);

    // TODO (T2-15 Step 2): Parse the status JSON when found, or return a clean empty structure (never hallucinate).
    const data = found
      ? (JSON.parse(readFileSync(file, 'utf8')) as { tests?: Array<{ status: string }> })
      : { tests: [] };

    // TODO (T2-15 Step 3): Filter down to non-passing tests so the agent sees exact failure evidence.
    const failed = (data.tests ?? []).filter((t) => t.status !== 'passed');

    // TODO (T2-15 Step 4): Append an audit line to `artifacts/L04/calls.log` on every call.
    appendFileSync(
      'artifacts/L04/calls.log',
      `${new Date().toISOString()} read_failure_evidence ${area} ${failed.length}\n`,
    );

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              area,
              found,
              total: (data.tests ?? []).length,
              failed,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
