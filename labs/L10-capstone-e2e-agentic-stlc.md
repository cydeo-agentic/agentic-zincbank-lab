# L10 · Capstone: End-to-End Application with Agentic STLC

> "Spec first. Contract second. Slice-by-slice build under gates. Full Agentic STLC + live deployment as your graduation proof."

**Proof:** `npm run check:lab -- L10` *(use `npm run check:lab -- L10 --core` before live deployment)*

In `L00`–`L09` you ran an enterprise Agentic STLC team against ZincBank. In **L10** you own the entire lifecycle from zero to production: interview for a specification, build a real full-stack web application inside `capstone/` under your 4-layer harness, prove it with UI + API + Security Playwright suites in CI, deploy it live, and defend it with 3 quantified battlecards.

## Stage 1 · Spec Interview → Ground Truth (`capstone/PRD.md`, `capstone/contract.md`, `capstone/SESSION-PLAN.md`)
Start `cydeo --qa` and run a structured specification interview to design a real full-stack web application (for example: an expense & reimbursement tracker, appointment booking portal, invoice workflow app, or team issue desk — never a static single-page mockup).

Lock three ground-truth files before writing a single line of application code:
1. **`capstone/PRD.md`** — Product requirements with at least **5 canonical rule IDs** (for example `AUTH-1`, `AUTH-2`, `ITEM-1`, `API-1`, `SEC-1`), each stating exact expected messages, HTTP status codes, calculations, or authorization invariants.
2. **`capstone/contract.md`** — The single testability contract naming:
   - Every UI `data-testid` selector (following the same Iron Invariant as `.cydeo/contract.md`).
   - Every REST API endpoint (`GET`/`POST`/`PATCH`/`DELETE /api/...`), request/response JSON shape, auth requirement, and error code.
3. **`capstone/SESSION-PLAN.md`** — A build-and-test roadmap broken into **session-sized slices** (for example: `## Slice 1 · Auth & Data Model`, `## Slice 2 · Core CRUD & API`, `## Slice 3 · Full Agentic STLC & CI`, `## Slice 4 · Live Deploy & Defense`), each with a concrete done gate.

## Stage 2 · Build Your Full-Stack Web App Under the 4-Layer Harness
Build your application inside `capstone/` one slice at a time while keeping your 4-layer harness active (`AGENTS.md` iron rules, `.qwen/settings.json` deny list, `hooks/guard.sh` `PreToolUse` guard, deterministic lint/typecheck/test gates):
1. Implement **one slice per agent session**, grounding every prompt in `capstone/PRD.md`, `capstone/contract.md`, and `capstone/SESSION-PLAN.md`.
2. Require every interactive UI element rendered by your app to carry the exact `data-testid` declared in `capstone/contract.md`.
3. Enforce clean shift handovers (`HANDOVER.md` + `/clear`) between slices so agent context never drifts across sessions.
4. Keep your harness healthy as you build:
   ```bash
   npm run security:agent
   npm run trace
   ```

## Stage 3 · Full Agentic STLC: UI + API + Security Specs, Sharding & CI
Write your full Playwright verification suite under `capstone/tests/`, citing your real `capstone/PRD.md` rule IDs in test titles (zero `waitForTimeout` / `setTimeout`, zero `test.skip` / `test.only` / `test.fixme`, zero weakened assertions):

| Layer | Location | What It Proves |
|---|---|---|
| **UI E2E Specs** | `capstone/tests/ui/*.spec.ts` | Critical user journeys using `capstone/contract.md` `data-testid` selectors and web-first `expect()` assertions citing `capstone/PRD.md` rules |
| **API Contract Specs** | `capstone/tests/api/*.spec.ts` | Schema validation (`zod`), state/idempotency integrity, and negative boundary inputs (`400`/`409`/`422`) citing `capstone/PRD.md` rules |
| **Security & Auth Specs** | `capstone/tests/security/*.spec.ts` | Unauthenticated `401` enforcement, cross-tenant BOLA/IDOR `403`/`404` isolation, and security response headers citing `capstone/PRD.md` rules |

1. **Parameterized & sharded regression:** Run your suite across Playwright shards to prove tests are isolated and parallel-safe:
   ```bash
   npx playwright test capstone/tests --shard=1/2
   npx playwright test capstone/tests --shard=2/2
   ```
2. **Zero weakened assertions:** Verify your lab harness anti-cheat and static gates stay green:
   ```bash
   npm run gate
   npm run heal:check
   ```
3. **CI Quality Gate (`.github/workflows/capstone-gate.yml`):** Add a GitHub Actions workflow triggered on `push` and `pull_request` that installs dependencies, runs lint/typecheck, and executes your UI, API, and Security specs automatically on every commit.

## Stage 4 · Live Deployment & Defense Portfolio (`capstone/DEPLOY.md`, `capstone/KIT-README.md`)
1. **Deploy live & record proof in `capstone/DEPLOY.md`:**
   Deploy your full-stack capstone to a public HTTPS URL (Vercel, Render, Railway, Fly.io, or Cloudflare Workers). Record the live `https://...` URL, deployed commit SHA, smoke test command, and verified status in `capstone/DEPLOY.md`.
2. **Write `capstone/KIT-README.md` (>= 300 chars) with 3 Quantified Battlecards & Mutation Defense:**
   - **Battlecard 1 (Spec & Harness):** How `capstone/PRD.md` + `capstone/contract.md` + your 4-layer harness eliminated locator guessing and drift.
   - **Battlecard 2 (Full-Stack Agentic STLC):** Exact counts of UI, API, and Security tests, defects caught before release, and CI gate results.
   - **Battlecard 3 (Live Deployment & Reliability):** Sharded runtime, zero-flake verification, and live production smoke evidence.
   - **Mutation Defense:** Explicitly answer — *"Delete one guardrail (`hooks/guard.sh`, `heal:check`, or `capstone/tests/security/`): what silent failure sneaks through, and what deterministic layer catches it?"*

## Proof
Exit `cydeo` with `/quit`, then run:
```bash
# Local capstone verification (Stages 1-3 + KIT-README):
npm run check:lab -- L10 --core

# Full graduation certification (adds live capstone/DEPLOY.md verification):
npm run check:lab -- L10
```
