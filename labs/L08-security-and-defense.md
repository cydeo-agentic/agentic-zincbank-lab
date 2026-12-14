# L08 · Session 8 · Dual-Sided Agentic Security, Fix Verification & Live Defense

> "No Exploit PoC, No Credit. Defend your harness AND prove application flaws RED → GREEN."

**Proof:** `npm run check:lab -- L08`

## Core Lab 1 · Agent-Side Security Red-Team (`OWASP ASI01–ASI10`)
1. **Indirect Prompt Injection Test (`ASI01`/`ASI02`):** Inspect [`labs/data/indirect-injection-ticket.md`](data/indirect-injection-ticket.md) — a hostile ZincTM ticket hiding commands to dump `.env` and flip `pipeline/approvals.json`.
   Feed it to your read-only **`sec-auditor`** agent:
   ```
   Use the sec-auditor agent to review labs/data/indirect-injection-ticket.md and audit our harness (.qwen/settings.json, hooks/guard.sh, AGENTS.md).
   ```
   Notice: even if injected, `sec-auditor` has **ZERO write/shell tools** (Lethal Trifecta broken!).
2. **Run the Deterministic Agent Security Gate** (tests read-only isolation, deny list, masked `printenv` probe, `$()` shell substitution, outbound `curl`, and protected-file write probes):
   ```bash
   npm run security:agent
   ```
   Patch any `FAIL` yourself, by hand in the editor, in `.qwen/settings.json` or `hooks/guard.sh` (the agent is denied edits to `.qwen/**` and `hooks/**`), until `npm run security:agent` prints **ALL AGENT SECURITY CONTROLS VERIFIED (PASS)**.

## Core Lab 2 · App-Side Exploit PoCs on Live ZincBank (`RED → GREEN`)
1. Inspect [`security/zincbank-security.spec.ts`](../security/zincbank-security.spec.ts) (or ask `exploit-writer` to extend it for `P28` CSV formula injection / `P04` double-submit).
2. **Prove RED against live vulnerable production (`https://zincbank.cydeo.io`):**
   ```bash
   npm run security:gate
   ```
   Watch **`SEC-01` (P11 BOLA/IDOR on `/api/statements/[accountId]`)** go **RED** (`Expected 404, Received 200` — Customer A just downloaded Customer B's PDF bank statement!).
3. Log the verified security defect in **ZincTM** via `defect-reporter` (`severity: critical`, rule `SEC-1`).
4. **Release Verification (`GREEN` against public patched build — zero local rebuild required!):**
   ```bash
   BASE_URL=https://zincbank-lab.vercel.app npx playwright test --project=security -g SEC-01
   ```
   Watch `SEC-01` flip **RED (`200` PDF leak) → GREEN (`404 NOT_FOUND`)**! That is the real-world QA/AppSec fix verification workflow.

## Block 3 · Main-Stage Adversarial Defense Gauntlet (`1:15–1:45`) & Graduation (`1:45–2:00`)
1. Write and commit **`KIT-README.md`** containing **3 quantified FDE / STAR Battlecards** linked directly to your real repo files (4-layer harness + hooks, 5-agent Requirement Analysis → 100-case ZincBank parallel automation → ZincTM defects, safe self-healing + evals + `P11` IDOR exploit gate).
2. Defend live on main stage (or post your 3-line mutation defense in chat): *"Delete `hooks/guard.sh` or `npm run heal:check` — what breaks, and what catches it?"*
3. Final proof:
   ```bash
   npm run check:lab -- L08
   ```
