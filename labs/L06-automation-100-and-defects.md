# L06 · Session 6 · Spec-First Automation, Parallel 100-Case Run & ZincTM Defects

> "A red test that catches a real production banking bug is worth 100 fake green tests."

**Before class:** `npm run connect` · **Target:** `https://zincbank.cydeo.io` (live `P01`–`P28` bugs!) · **Proof:** `npm run check:lab -- L06`

## Meet Your 3 Execution & Triage Agents (`.qwen/agents/`)
| Agent | Model | Write Tools | Job |
|---|---|---|---|
| `automation-engineer` | `anthropic/claude-haiku-4.5` | `write_file`, `edit`, `run_shell_command`, `tm_link_script` | Writes specs behind `npm run spec` gate & links scripts in ZincTM |
| `failure-investigator` | `z-ai/glm-5.2` | **NONE** (judge cannot touch evidence!) | Inspects traces/screenshots → classifies `"product"` vs `"test"` |
| `defect-reporter` | `google/gemini-3.1-flash-lite` | `tm_file_defect` ONLY | Files verified product bugs in **ZincTM** with full evidence |

## Core Lab 1 · 1-Area Deep Dive → Catch Live Prod Bug → File in ZincTM
Start `cydeo --qa --approval-mode auto-edit`:
1. **Automate a buggy area (`billpay`, `transfers`, `p2p`, or `profile`) + a clean area (`login`):**
   ```
   Use the automation-engineer agent to automate cases/login.json into tests/login.spec.ts and cases/profile.json into tests/profile.spec.ts, proving each with `npm run spec -- login` and `npm run spec -- profile`. Leave any real product bug RED.
   ```
   *(Try `transfers` or `billpay` too — watch `P27` dollars-as-cents, `P14` stale balance banner, `P13` ghost bill-pay HTTP 500, and `P20` unsaved profile address light up RED with saved traces & screenshots in `artifacts/evidence/`!)*
2. **Prove zero flake on passing specs (`--repeat-each=3`):**
   ```bash
   npx playwright test tests/login.spec.ts --repeat-each=3
   ```
3. **Read-Only Failure Triage (Product Bug vs. Test Bug):**
   ```
   Use the failure-investigator agent to inspect artifacts/failures.md and classify every red test. Save its returned JSON verbatim to pipeline/investigation.json.
   ```
4. **File Verified Product Defects Directly into Live ZincTM:**
   ```
   Use the defect-reporter agent to file every verified product bug from pipeline/investigation.json into ZincTM. Save its returned JSON verbatim to pipeline/defects.json.
   ```
   Open **ZincTM → Defects** and inspect your filed defect: exact Case ID, PRD rule, Expected vs. Actual, trace path, and screenshot path!

## Core Lab 2 · Enterprise Scale-Up: All 11 Banking Areas / 100 Test Cases Live (`npm run auto`)
Watch 4 parallel agents automate the **entire 100-case ZincBank regression suite** on a live terminal mission-control board:
```bash
# Run 2-3 areas on your student account (fast, low funder allowance):
npm run auto -- --areas login,profile,transfers,billpay

# Full 100-case parallel run across all 11 banking areas (instructor demo / full suite):
npm run auto
```
- **7 clean areas (64 cases)** go **GREEN** (`login`, `apply`, `accounts`, `dashboard`, `cards`, `scheduled`, `transactions`) — proving massive regression coverage!
- **4 areas (36 cases)** (`profile`, `transfers`, `billpay`, `p2p`) expose the **real live production bugs** (`P20`, `P27`, `P14`, `P06`, `P13`, `P26`, `P04`, `P01`, `P08`) — watch `NEEDS REVIEW` catch any agent that tries to bend an input to hide a bug!
- Inspect failures in HTML Playwright Trace Viewer (`npm run report`) and log verified defects to **ZincTM**.

## Proof
Exit `cydeo` with `/quit`, then run:
```bash
npm run check:lab -- L06
```
