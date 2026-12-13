# L07 · Session 7 · Safe Self-Healing, Autonomous Outer Loops, CI & Calibrated Evals

> "Heal the locator, NEVER the assertion. An outer loop that skips failed work NEVER exits 0."

**Proof:** `npm run check:lab -- L07` · **Fell behind?** `npm run catchup -- L07`

## Core Lab 1 · Safe Self-Healing (`npm run drill` + `test-healer` + `heal:check`) & Headless Outer Loop
1. **Simulate a real production frontend PR renaming a `data-testid`:**
   Make sure you have at least one passing spec (e.g. `tests/login.spec.ts`), then run:
   ```bash
   npm run spec -- login
   npm run drill
   npm run spec -- login
   ```
   Open `artifacts/failures.md` — confirm **Kind: locator** (not assertion!). The spec gate stops this run before Playwright starts (`GATE FAIL`), so the entry names the stale test ID and the closest contract IDs.
2. **Triage + Safe Heal (Zero Weakened Assertions):**
   In `cydeo --qa --approval-mode auto-edit`:
   ```
   Use the failure-investigator agent to confirm the drill failure is a test/locator issue. Then use the test-healer agent to repair ONLY the stale locator without touching any assertion or product-bug test.
   ```
   Verify deterministically:
   ```bash
   npm run heal:check
   ```
   Confirm `Gate passed` — stale locator fixed, 0 assertions weakened, and every real product bug stayed RED!
3. **Build & Mock-Test Your Headless Outer-Loop Runner (`run-stlc.sh`):**
   Command `cydeo` to write `run-stlc.sh` (supporting `AGENT_CMD`, `GATE_CMD`, `MAX_ATTEMPTS`, `TIMEOUT_SEC`, `STOP` kill-switch, writing `BLOCKED.md` + exiting `3` on exhausted retries — or run `npm run catchup -- L07`), then prove it in 3 seconds with zero LLM tokens:
   ```bash
   npm run test:runner
   ```

## Core Lab 2 · 6-Case Calibrated Agent Eval (Human–Judge Agreement %)
1. Open [`labs/data/eval-golden-6.json`](data/eval-golden-6.json) — 6 realistic ZincBank triage outputs (3 solid, 3 subtle failure modes: misclassified DB bug, hallucinated rule `PRICE-99`, invented trace path).
2. Grade all 6 yourself first into `evals/human-labels.json`:
   ```json
   [
     {"id":"EVAL-01","verdict":"PASS"},
     {"id":"EVAL-02","verdict":"PASS"},
     {"id":"EVAL-03","verdict":"FAIL"},
     {"id":"EVAL-04","verdict":"PASS"},
     {"id":"EVAL-05","verdict":"FAIL"},
     {"id":"EVAL-06","verdict":"FAIL"}
   ]
   ```
3. Run a headless AI Judge (`cydeo -p`) over the exact same 6 outputs using a binary rubric (valid PRD rule? exact values? real trace/screenshot? correct product-vs-test verdict?) saving `evals/judge-labels.json`, then grade calibration deterministically:
   ```bash
   npm run eval:grade
   ```
   Confirm **`Human–Judge Agreement >= 83% (CALIBRATED)`** in `evals/eval-report.md`.

## Elastic Lab 3 · Live GitHub Actions CI Gate
Review [`.github/workflows/gate.yml`](../.github/workflows/gate.yml) (`npm run gate` + `npm run security:agent` + `npm run test:smoke` against `https://zincbank.cydeo.io`, zero secrets required). Push to your GitHub repo and verify the green CI badge!

## Proof
```bash
npm run check:lab -- L07
```
