# L09 · Agentic API Testing: Contracts, Idempotency & Defect Triage

> "UI tests prove what the browser drew. API tests prove what the ledger actually did."

**Before lab:** `npm run connect` · **Target:** `https://zincbank.cydeo.io` (25+ live REST endpoints in [`.cydeo/contract.md`](../.cydeo/contract.md)) · **Proof:** `npm run check:lab -- L09` *(or `--core` for local checks without live ZincTM)*

## ZincBank Live REST Surface (Grounded in `.cydeo/contract.md` & `PRD.md`)
All customer endpoints require a signed-in session cookie (otherwise `401 UNAUTHENTICATED`). All money values in the API are **integer cents** (`2550` = `$25.50`). **Never call `/api/admin/*` or sign in as shared seed users** — create fresh isolated customers via `fixtures.ts` (`customer`, `newCustomer`, `fund`).

| Endpoint Group | Live Endpoints | `PRD.md` Rules & Contract Invariants |
|---|---|---|
| **Auth & Public** | `POST /api/auth/login` · `POST /api/auth/logout` · `POST /api/auth/register` · `POST /api/onboarding/submit` · `GET /api/health` | `AUTH-1`, `AUTH-2`, `APPLY-1`, `SEC-2` (`401 UNAUTHENTICATED` without session) |
| **Accounts & Profile** | `GET/POST /api/accounts` · `GET /api/accounts/{id}` · `GET /api/dashboard` · `GET/PATCH /api/profile` · `POST /api/auth/change-password` | `ACCT-1`, `DASH-1`, `PROF-1`, `SEC-1` (`404 NOT_FOUND` on another customer's account) |
| **Transfers & Bill Pay** | `POST /api/transfers`\* · `POST /api/bill-pay`\* · `GET/POST /api/payees` · `DELETE /api/payees/{id}` · `GET/POST /api/scheduled-payments` · `DELETE /api/scheduled-payments/{id}` | `XFER-1`–`XFER-5`, `BILL-1`–`BILL-3`, `SCHED-1` · \*requires UUID `Idempotency-Key`; reuse with different body → `409 IDEMPOTENCY_KEY_REUSED` |
| **P2P** | `GET /api/p2p/limits` · `POST /api/p2p/recipients/lookup` · `POST /api/p2p/transfers`\* | `P2P-1`–`P2P-4` (`$5,000.00` = `500000` cents daily UTC limit; `P2P_LIMIT_EXCEEDED`) |
| **Ledger, Statements & Cards** | `GET /api/transactions` · `POST /api/transactions/{transactionId}/reverse`\* · `GET /api/statements/{accountId}/periods` · `GET /api/statements/{accountId}?year=&month=` · `GET /api/credit/card` · `POST /api/credit/apply` · `POST /api/credit/pay` · `POST /api/credit/charge` · `GET /api/credit/statements/{accountId}?year=&month=` | `TXN-1`, `STMT-1`, `STMT-2`, `CARD-1`, `CARD-2`, `SEC-1` (`P11` cross-tenant statement leak on live prod) |

## Core Lab 1 · Contract-Grounded API Specs (`tests/api/*.spec.ts`)
Start `cydeo --qa --approval-mode auto-edit` and paste:
```
Read AGENTS.md, PRD.md, .cydeo/contract.md, and fixtures.ts.
Write tests/api/zincbank-api.spec.ts importing ONLY from '../../fixtures' and 'zod' (zero fixed waits, zero skipped tests, fresh isolated customers only — never call /api/admin/*).
Cite exact PRD.md rule IDs in test titles and cover:
1. Schema validation with zod on GET /api/accounts (ACCT-1) and GET /api/p2p/limits (P2P-4: integer cents, daily limit 500000).
2. Idempotency-Key deduplication & conflict on POST /api/transfers (XFER-1, XFER-3, XFER-5):
   - Replaying the exact same Idempotency-Key + identical body debits the source account only once.
   - Reusing the same Idempotency-Key with a different amount returns HTTP 409 (IDEMPOTENCY_KEY_REUSED).
   - Two distinct Idempotency-Key UUIDs for identical transfers each move money independently.
3. Negative auth & BOLA/IDOR authorization checks (SEC-1, SEC-2):
   - Unauthenticated GET /api/accounts (fresh request context, no cookie) returns 401 UNAUTHENTICATED.
   - Cross-tenant GET /api/accounts/{customerB.checkingId} and GET /api/statements/{customerB.checkingId}?year=...&month=... as Customer A must return 404 NOT_FOUND. Leave real product bugs RED!
4. Negative boundary & bill-pay contract checks (XFER-2, BILL-2, BILL-3):
   - Non-positive amount (0 or -100) returns INVALID_AMOUNT; overdraft returns INSUFFICIENT_FUNDS with zero balance change; same-account transfer returns SAME_ACCOUNT_TRANSFER.
   - Valid POST /api/bill-pay returns HTTP 201 and debits atomically (leave P13 ghost HTTP 500 RED if observed).
```

Run your deterministic lint/typecheck gate and capture a machine-readable JSON execution report:
```bash
npm run gate
mkdir -p artifacts/L09
PLAYWRIGHT_JSON_OUTPUT_NAME=artifacts/L09/api-report.json npx playwright test tests/api --project=chromium --reporter=list,json
```
*(You can also run `npm run spec -- api` to generate `artifacts/failures.md`, or `npm run test:api` for a quick live re-run.)*

## Core Lab 2 · Read-Only API Failure Investigation → ZincTM Defect
1. **Triage red API tests with read-only isolation (judge cannot touch specs or evidence):**
   In `cydeo --qa --approval-mode auto-edit`:
   ```
   Use the failure-investigator agent to inspect artifacts/L09/api-report.json (and artifacts/failures.md if present) against PRD.md and .cydeo/contract.md. Classify every failing API test as "product" or "test" with exact HTTP status, error code, and PRD rule ID. Save its returned JSON verbatim to pipeline/api-investigation.json.
   ```
2. **File verified API product bugs in live ZincTM via MCP:**
   ```
   Use the defect-reporter agent to file every verified "product" bug from pipeline/api-investigation.json into ZincTM via tm_file_defect (never file "test" failures). Save its returned JSON verbatim to pipeline/api-defects.json.
   ```
   Open **ZincTM → Defects** and verify your filed API defect carries the endpoint path, exact PRD rule (`SEC-1` or `BILL-2`), Expected vs. Actual HTTP status/body, and spec reference.

## Elastic Lab 3 · Negative Boundary Matrix & Contract Drift Check
1. Add a parameterized boundary matrix to `tests/api/zincbank-api.spec.ts` (or `tests/api/boundaries.spec.ts`) probing `amountCents` values (`0`, `-1`, `12.34`, `999_999_999`) and missing/malformed `Idempotency-Key` headers against `/api/transfers` and `/api/bill-pay`, asserting strict `zod` `.strict()` envelope parsing (`ok`, `data`, `error.code`) so any silent schema drift fails immediately.
2. **Release verification (`RED → GREEN` against the public patched build):**
   ```bash
   BASE_URL=https://zincbank-lab.vercel.app npm run test:api
   ```
   Compare the live production run (`https://zincbank.cydeo.io`) against `zincbank-lab.vercel.app` and verify fixed defects flip from `RED` to `GREEN` without modifying a single assertion.

## Proof
Exit `cydeo` with `/quit`, then run:
```bash
npm run check:lab -- L09
```
*(Run `npm run check:lab -- L09 --core` to verify specs, `Idempotency-Key`, negative status checks, PRD rule citations, `npm run gate`, and local report/defects before checking live ZincTM.)*
