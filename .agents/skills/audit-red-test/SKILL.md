---
name: audit-red-test
description: Inspect a failing ZincBank Playwright test using saved artifacts (artifacts/failures.md, artifacts/status/<area>.json, trace and screenshot paths) to report whether the failure is a product defect or a test bug. Use whenever someone asks why a ZincBank test failed, went red, or whether a failure is real.
---

# Audit a red ZincBank test

A red test is a question, never an automatic verdict. Judge ONLY from saved run artifacts, `PRD.md`, and `.cydeo/contract.md`.

## Steps
1. Identify the failing test case ID (`ZB-...` or `TC-...`) or area the user asked about. If none was named, ask which area or case; do not guess.
2. Read `artifacts/failures.md` and `artifacts/status/<area>.json` using your file-read tool. (`artifacts/` is git-ignored, so directory globs hide it — read exact paths directly.) If it says every test passed and points to `artifacts/failures.prev.md`, read that file: it is the last red run.
3. Compare the recorded failure against `PRD.md` and `.cydeo/contract.md`:
   - **Kind: locator** (or selector not in `.cydeo/contract.md`, missing step, wrong fixture) → **test bug**.
   - **Kind: assertion** where the test followed the approved case steps and the live ZincBank page returned a different value/status than `PRD.md` requires → **product bug**.
4. Report in exactly this structure:

   ```markdown
   ## Red-Test Audit: <case id>
   Verdict: PRODUCT_BUG | TEST_BUG
   PRD rule: <rule id from PRD.md>
   Expected: <exact expected value from case / PRD>
   Actual: <exact received value from artifacts/failures.md>
   Evidence:
   - Spec: <file:line>
   - Trace: <artifacts/evidence/.../trace.zip>
   - Screenshot: <artifacts/evidence/.../screenshot.png>
   Next owner: defect-reporter (PRODUCT_BUG) | test-healer (TEST_BUG)
   ```

## Rules
- Copy case IDs, expected values, received values, and artifact paths character by character from `artifacts/failures.md`. Never invent values or paths from memory.
- Never edit any test file to make a red test green.
