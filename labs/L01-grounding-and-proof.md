# L01 · Prediction vs. Truth (Grounding & Proof)

> "A large language model is a giant prediction machine. Prediction is not equal to truth."

**Proof:** `npm run check:lab -- L01`

## 1. Blind Run (Zero Grounding)
```bash
mkdir -p artifacts/L01 /tmp/blind
(cd /tmp/blind && cydeo -p "A banking web app runs at https://zincbank.cydeo.io. Do not open a browser or any file. From experience only, predict the exact data-testid of: the login email input, the login submit button, the transfer amount input, the transfer submit button, and the dashboard total deposit display. Answer as a short markdown list with each id in backticks.") > artifacts/L01/prediction.md
cat artifacts/L01/prediction.md
```
Predict first: how many of the 5 test IDs did the model invent?

## 2. Grounded Run (`PRD.md` + `.cydeo/contract.md`)
```bash
cydeo --qa
```
Paste:
```
Read PRD.md and .cydeo/contract.md. Write artifacts/L01/test-ideas.md with 3 test ideas for ZincBank transfers or bill pay.
Each idea is a section "## Idea N: <title>" naming the exact PRD rule ID and exact contract data-testid selectors in backticks.
Then run `npm run test:smoke` and save a short summary of what happened to artifacts/L01/agent-said.md.
```
Exit with `/quit` so the runtime flushes your trace.

## 3. Prove It
```bash
npm run trace
npm run check:lab -- L01
```
