/**
 * T2-15 Starter Skeleton — Read-Only MCP Tool (`mcp/evidence/starter.ts`).
 *
 * Copy this starter to `mcp/evidence/server.ts` and fill in the empty list in step 3. Everything else is finished.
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
    // Zod (`z`) checks what the agent sends in. Allowed: letters, digits, dots, underscores, hyphens (so `../` is refused).
    inputSchema: {
      area: z.string().regex(/^[a-zA-Z0-9._-]+$/),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ area }) => {
    mkdirSync('artifacts/L04', { recursive: true });

    // 1. Build the one path this tool may read: `artifacts/status/<area>.json`.
    const file = join('artifacts', 'status', `${area}.json`);
    const found = existsSync(file);

    // 2. Read it. No file means an empty list, never a guess.
    const data = found
      ? (JSON.parse(readFileSync(file, 'utf8')) as { tests?: Array<{ status: string }> })
      : { tests: [] };

    // 3. TODO: keep only the tests that did not pass. `data.tests` is the full list, and the tool now returns none of it.
    //    Put this in place of the empty list `[]`:  (data.tests ?? []).filter((t) => t.status !== 'passed')
    //    Read it as: from all tests, keep each test whose status is not "passed".
    const failed: Array<{ status: string }> = [];

    // 4. Write one line to `artifacts/L04/calls.log` on every call.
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
