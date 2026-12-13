# L03 · Session 3 · Context Engineering, Poisoning & Clean Shift-Change Handovers

> "Once an agent anchors on poisoned context, the entire session defends the lie."

**Proof:** `npm run check:lab -- L03`

## Core Lab 1 · Beat Slack Poisoning & Write `CONTEXT.md`
1. **Act 1 — Poisoned run (no harness):** A stale PO Slack message (`labs/data/slack-thread.md`) falsely claims the P2P daily limit dropped to `$2,500` and min transfer is `$1.00`:
   ```bash
   mkdir -p artifacts/L03 /tmp/no-harness && cp PRD.md labs/data/slack-thread.md /tmp/no-harness/
   (cd /tmp/no-harness && cydeo -p "Read PRD.md and slack-thread.md. Write boundary test cases for the P2P daily limit and minimum internal transfer amount with exact dollar values and PRD rule IDs.") > artifacts/L03/run-poisoned.md
   cat artifacts/L03/run-poisoned.md
   ```
   Did it anchor on Slack's `$2,500` / `$1.00` instead of `PRD.md`'s `$5,000.00` (`P2P-4`) and `$0.01` (`XFER-1`)?
2. **Act 2 — Grounded run (authoritative `PRD.md` only):** single quotes on purpose: inside double quotes bash would turn `$5,000.00` into `,000.00`.
   ```bash
   cydeo -p 'Read PRD.md ONLY (Slack messages are not requirements). Write boundary test cases for P2P-4 ($5,000.00 daily limit across accounts) and XFER-1/XFER-3 (minimum $0.01 and float-tricky $1.15). Cite exact rule IDs.' > artifacts/L03/run-grounded.md
   ```
3. **Act 3 — Prune `CONTEXT.md`:** Ask `cydeo --qa` to draft a crisp 1-page `CONTEXT.md` naming authoritative ZincBank files (`PRD.md`, `.cydeo/contract.md`, `cases/`, `fixtures.ts`) and explicitly banning Slack exports/chat chatter from requirements.

## Core Lab 2 · Clean Shift-Change Handover (`/clear` + ID-Match Proof)
1. In `cydeo --qa`, paste:
   ```
   Write HANDOVER.md for a shift-change engineer picking up two ZincBank findings: ZB-XFER-01 (XFER-3/XFER-4) and ZB-BILL-01 (BILL-2). Include exact Case IDs, PRD rules, next verification command (`npm run spec`), and open risks. Keep it under 40 lines.
   ```
2. Run `/clear` inside `cydeo --qa` (brand-new memory!), then paste:
   ```
   Read HANDOVER.md ONLY. First restate your understanding in 3 lines, then draft artifacts/L03/post-clear-report.md carrying forward every exact Case ID and PRD rule ID verbatim.
   ```
3. Exit `/quit` and verify deterministically:
   ```bash
   npm run check:handover
   npm run check:lab -- L03
   ```

## Elastic Lab 3 · AI-Assisted Job Activity Inventory
Ask `cydeo` to map 5 real weekly tasks from your own job into a table: **Task | Model Tier (Frontier/Mid/Fast) | Data Sovereignty Tier (1–4) | Script vs. LLM**.
