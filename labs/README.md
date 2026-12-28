# ZincBank + ZincTM End-to-End Agentic STLC Labs

Every lab ends with a deterministic proof check: `npm run check:lab -- <L00..L10>`. Checks inspect real system artifacts (Playwright reports, AST spec checks, `hooks.log`, agent traces, and live ZincTM) — never an agent's self-report.

| Lab | Session | Date | What You Build & Prove |
|---|---|---|---|
| [L00 Readiness](L00-readiness.md) | S1 / S2 Prep | Before S2 | Codespace + `cydeo login` + `npm run setup` + `npm run doctor` PASS against `https://zincbank.cydeo.io` + L00-V5 CSV audit |
| [L01 Grounding & Proof](L01-grounding-and-proof.md) | S1 | Thu Dec 3 | Blind prediction vs. `.cydeo/contract.md` + first passing ZincBank spec + `npm run trace` |
| [L02 Harness, Gates & Hooks](L02-harness-and-gates.md) | **S2** | **Fri Dec 4** | Wait & expected-value cheat gate · 3 deny-list attacks · live `PreToolUse` hook (`hooks/guard.sh`) |
| [S2 Student Sheet](S2-STUDENT-SHEET.md) | **S2 Live** | **Fri Dec 4** | Exact 3-hour class run-sheet with copy-paste commands for tomorrow |
| [L03 Context & Handover](L03-context-and-handover.md) | S3 | Thu Dec 10 | Beat poisoned Slack thread · prune `CONTEXT.md` · clean `/clear` + `HANDOVER.md` ID-match proof |
| [L04 Skills, MCP & Trust](L04-skills-mcp-trust.md) | S4 | Fri Dec 11 | ZincTM MCP + read-only `mcp/evidence/server.ts` · A/B `prove-a-defect` skill · Trojan skill audit |
| [Build Playwright & ZincTM MCP](L04B-build-playwright-zinctm-mcp.md) | **S5** | **Thu Dec 17** | Build **Playwright MCP** (`mcp/my-playwright/server.ts`) & **ZincTM MCP** (`mcp/my-zinctm/server.ts`) **from scratch** + live smoke gates (`npm run mcp:verify`) |
| [L05 Req Analysis → ZincTM](L05-requirements-to-zinctm.md) | S5 | Thu Dec 17 | 5 agents (Researcher → Planner → Cases → `TC-99` + Cross-Model Evaluator + `rtm` → Human `review` → Publisher → ZincTM) |
| [L06 Automate 100 + Defects](L06-automation-100-and-defects.md) | S6 | Fri Dec 18 | 1 area deep dive → **all 100 ZincBank cases (`npm run auto`)** → read-only `failure-investigator` → `defect-reporter` → ZincTM |
| [L07 Self-Heal, Loops & Evals](L07-self-healing-loops-evals.md) | S7 | Mon Dec 21 | `npm run drill` + safe `test-healer` + `heal:check` · headless `run-stlc.sh` (`BLOCKED.md` exit `3`) · 6-case calibrated eval · CI |
| [L08 Security & Live Defense](L08-security-and-defense.md) | S8 | Tue Dec 22 | Agent red-team (`security:agent`) · live ZincBank exploit PoCs (`P11` IDOR, headers — RED→GREEN) · `KIT-README.md` defense |
| [L09 Agentic API Testing](L09-agentic-api-testing.md) | S9 / Self-Paced | Self-Paced | Contract-grounded API specs (`tests/api/` + `zod` + `Idempotency-Key` + `401`/`404` BOLA + boundaries) → read-only triage → ZincTM defect |
| [L10 Capstone: E2E Agentic STLC](L10-capstone-e2e-agentic-stlc.md) | S10 / Capstone | Capstone | Spec interview (`capstone/PRD.md`, `contract.md`, `SESSION-PLAN.md`) → full-stack app build → UI + API + Security specs + CI → live `DEPLOY.md` & `KIT-README.md` |

One terminal is enough for almost every lab — no local app server required (`https://zincbank.cydeo.io` is live 24/7). Always exit `cydeo` with `/quit` so the runtime flushes your session trace.
