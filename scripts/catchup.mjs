#!/usr/bin/env node
/**
 * Catch-up helper if a student falls behind in any session lab.
 * Usage: npm run catchup -- <L02|L04|L05|L07>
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

  if (item.wireMcp || item.allowSkill) {
    const cfg = JSON.parse(readFileSync('.qwen/settings.json', 'utf8'));
    if (item.allowSkill && !(cfg.permissions?.allow ?? []).includes(item.allowSkill)) {
      cfg.permissions.allow.push(item.allowSkill);
    }
    if (item.wireMcp) {
      cfg.mcpServers = cfg.mcpServers ?? {};
      cfg.mcpServers.evidence = { command: 'npx', args: ['tsx', 'mcp/evidence/server.ts'] };
    }
    writeFileSync('.qwen/settings.json', JSON.stringify(cfg, null, 2) + '\n');
    console.log('Updated .qwen/settings.json (restart cydeo to load changes).');
    if (item.wireMcp) console.log('Next: run `cydeo mcp approve evidence` before restarting cydeo.');
  }
}
