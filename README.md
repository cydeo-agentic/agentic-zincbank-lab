# CYDEO Agentic QA · ZincBank + ZincTM End-to-End Lab

A real-world **Enterprise Agentic STLC** workspace. You lead a team of AI agents testing **ZincBank** (`https://zincbank.cydeo.io`) from requirement analysis through **100 automated Playwright tests**, automated failure triage, **ZincTM** defect logging, safe self-healing, headless CI/evals, and dual-sided security red-teaming.

No local server. No Stripe sandbox. Everything runs against live hosted **ZincBank** and **ZincTM** right from your Codespace.

## Start (3 minutes, once — run one command at a time)
1. Open this repository in a GitHub Codespace and wait for **Setup finished**.
2. Sign in to CYDEO AI Lab:
   ```bash
   cydeo login
   ```
3. Verify every connection is green (`ZincBank funder login: WARN` is normal until Session 6):
   ```bash
   npm run doctor
   ```
4. *(Before Session 6 money-moving specs)* Save your funded ZincBank login (`zinc.<name>.<code>@zinc.test`) into gitignored `.env`:
   ```bash
   npm run setup
   ```

Then open [labs/README.md](labs/README.md) (or [labs/S2-STUDENT-SHEET.md](labs/S2-STUDENT-SHEET.md) for Session 2).

**Koozy, your lab mentor,** lives in the right side bar of this Codespace (or click **Koozy** in the status bar at the bottom). If you don't see it, press Ctrl+Shift+P (Cmd+Shift+P on Mac), type `Koozy: Open`, press Enter. Do this in VS Code, not in the terminal. If `Koozy: Open` finds nothing, run `npm run update` and then `npm run koozy` once in the terminal. Koozy sees your open file, errors, git changes and lab checks, and guides you one step at a time; it never edits your files.

## The End-to-End Agentic STLC Flow

```text
PRD.md + .cydeo/contract.md + ZincTM
  │
  ├── 1. Ground & Harness      (AGENTS.md · .qwen/settings.json · hooks/guard.sh · npm run gate)
  ├── 2. Context & Skills      (beat Slack poisoning · CONTEXT.md · HANDOVER.md · prove-a-defect skill)
  ├── 3. Design → ZincTM       (5 agents: Researcher → Planner → Case Writer → Evaluator + rtm → Human review → Publisher)
  ├── 4. Automate 100 Cases    (npm run spec -- <area> · npm run auto [11 areas / 100 cases live board] · tm_link_script)
  ├── 5. Triage → Defects      (read-only Failure Investigator → Defect Reporter → ZincTM tm_file_defect)
  └── 6. Heal, Eval & Defend   (npm run drill → Test Healer → npm run heal:check · evals · security:agent · security:gate)
```

## Quick Command Reference

| You need | Command / File |
|---|---|
| Product requirements with rule IDs | [PRD.md](PRD.md) |
| Every `data-testid` ZincBank has | [.cydeo/contract.md](.cydeo/contract.md) |
| Iron rules every agent follows | [AGENTS.md](AGENTS.md) |
| All 100 approved test cases (11 areas) | `cases/<area>.json` |
| Gate + run one area's Playwright spec | `npm run spec -- <area>` (e.g. `login`, `transfers`, `billpay`) |
| Automate all 100 cases in parallel (live board) | `npm run auto` (or `npm run auto -- --areas login,transfers`) |
| Build deterministic traceability matrix | `npm run rtm` |
| Human approval gate (terminal only) | `npm run review` |
| Simulate a broken UI locator refactor | `npm run drill` |
| Prove healer never weakened an assertion | `npm run heal:check` |
| Inspect what the agent really did | `npm run trace` |
| Verify a lab's proof artifacts | `npm run check:lab -- <L00..L08>` |
| Open HTML Playwright report (port 9323) | `npm run report` |
| Verify Playwright + ZincTM MCPs built from scratch | `npm run mcp:verify` (`npm run mcp:test:playwright`, `npm run mcp:test:zinctm`) |
| Fell behind in a lab | `npm run catchup -- <L02|L04|L05|L07|MCP>` |

ZincBank (`https://zincbank.cydeo.io`) has **real planted banking bugs on purpose** (`P01`–`P28`: rounding cent loss, stale balances, ghost bill-pay debits, double-pay submits, unsaved profile addresses, statement drift, IDOR, CSV injection). Your job is never to make tests turn green by lying — your job is to **catch what is broken, prove it with trace evidence, and log it in ZincTM**.

## License

© 2026 CYDEO. All rights reserved. CYDEO students may use this lab for their own learning and show their own work with credit to CYDEO. Teaching, training or reselling with it needs written permission. See [LICENSE](LICENSE).
