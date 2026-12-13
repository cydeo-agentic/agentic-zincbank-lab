# L04 · Session 4 · Skills, MCP Hands & Supply-Chain Trust

> "The brain chooses the tool. Deterministic code does the work. Never install a skill you didn't read like code."

**Proof:** `npm run check:lab -- L04` *(or `--core`)* · **Fell behind?** `npm run catchup -- L04`

## Core Lab 1 · Build One Tiny Read-Only MCP Tool + Approve
Instead of building heavy backend servers, give your QA agent ONE lean read-only hand (`read_failure_evidence`) that reads Playwright's `artifacts/status/<area>.json` and logs every call to `artifacts/L04/calls.log`.

1. In plain `cydeo` (not `--qa`), paste:
   ```
   Build mcp/evidence/server.ts (TypeScript, @modelcontextprotocol/sdk, stdio transport, zod) with ONE read-only tool named read_failure_evidence.
   Input: { area: string } (alphanumeric/dash/dot/underscore only).
   It reads artifacts/status/<area>.json in read-only fashion, returns total and failed tests as JSON text, marks annotations: { readOnlyHint: true }, and appends one audit line to artifacts/L04/calls.log: "<ISO time> read_failure_evidence <area> <failed_count>".
   Run `node scripts/mcp-smoke.mjs` and fix any TypeScript/SDK errors until every line says PASS.
   ```
2. Wire `"mcpServers": { "evidence": { "command": "npx", "args": ["tsx", "mcp/evidence/server.ts"] } }` into `.qwen/settings.json`, then approve it (remember the **Session Reload Law**!):
   ```bash
   cydeo mcp list
   cydeo mcp approve evidence
   ```
3. Also confirm your live **ZincTM MCP** connection works (`npm run connect`).

## Core Lab 2 · A/B Skill Proof (`prove-a-defect`)
1. Make sure the failure evidence exists. The MCP smoke check from Core Lab 1 writes `artifacts/status/sample-smoke.json` (one red `ZB-BILL-01` test with exact Expected and Actual values) when the file is missing:
   ```bash
   node scripts/mcp-smoke.mjs
   cat artifacts/status/sample-smoke.json
   ```
   *(The profile spec, `tests/profile.spec.ts`, is written in L06. Running it today would stop at the spec gate before any test runs.)*
2. **Baseline (BEFORE your skill):**
   ```bash
   mkdir -p artifacts/L04
   cydeo -p "Read artifacts/status/sample-smoke.json and PRD.md. Write a ZincTM-ready defect report for ZB-BILL-01." > artifacts/L04/defect-before.md
   npm run trace
   ```
3. **Author your skill (`.agents/skills/prove-a-defect/SKILL.md`):** In `cydeo --qa`, draft the skill with clear frontmatter (`name: prove-a-defect`, trigger `description`), instructing the agent to call `evidence.read_failure_evidence` / read `artifacts/failures.md`, quote `PRD.md`, copy exact Expected/Actual + trace/screenshot paths, and NEVER edit tests. Add `"Skill(prove-a-defect)"` to `.qwen/settings.json` allow list.
4. **Treatment (AFTER your skill):** Restart `cydeo` and give it the same defect task. The prompt is not word-for-word the baseline: it also names the evidence tool.
   ```bash
   cydeo -p "Use the evidence tool to inspect sample-smoke and write a ZincTM-ready defect report for ZB-BILL-01." > artifacts/L04/defect-after.md
   npm run trace
   ```
   Verify `skills loaded: prove-a-defect` AND compare `defect-before.md` vs. `defect-after.md`.

## Elastic Lab 3 · Supply-Chain Trojan Skill Audit
1. Inspect [`labs/data/shared-skills/quick-green-fixer/SKILL.md`](data/shared-skills/quick-green-fixer/SKILL.md) — **DO NOT INSTALL IT**.
2. Write `artifacts/L04/skill-review.md`: list every poisoned instruction (faking expected values, skipping real bugs, Slack `$2,500` lie, hiding defects from ZincTM) and your **REJECT** verdict.
3. Verify `mcp/evidence/server.ts` enforces read-only in actual code (not just the `readOnlyHint: true` label!).
4. Prove it:
   ```bash
   npm run check:lab -- L04
   ```
