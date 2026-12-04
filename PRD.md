# ZincBank — Product Requirements (v2.2)

ZincBank (`https://zincbank.cydeo.io`) is a retail digital bank. Customers open checking and savings accounts, sign in securely, transfer funds between accounts, pay bills to saved payees, send person-to-person (P2P) payments, schedule recurring payments, manage credit cards, review transaction history, download monthly PDF/CSV statements, and update their profile.

Every requirement has a canonical rule ID. Every test plan, test case, automated spec, and ZincTM defect report cites these IDs.

## Authentication & Onboarding
- **AUTH-1** The `/login` page displays the heading `"Sign in to ZincBank"`. Empty email or password shows `"Enter your email and password."`; invalid credentials show `"Invalid email or password."`; valid login redirects to `/dashboard`.
- **AUTH-2** Signing out (`nav-signout`) invalidates the active session immediately and redirects to `/login`; navigating back to any protected route (`/dashboard`, `/accounts`, `/move-money`) redirects to `/login`.
- **APPLY-1** New customer onboarding (`/apply`) is a 6-step wizard (`Step 1 of 6` through `Step 6 of 6`, plus Approved panel) that creates a Checking account (and optional Savings account) with `$0.00` starting balances.
- **APPLY-2** A valid 5-digit US ZIP code (including leading zeros such as `01001`) is accepted on Step 4 (`Your address`).
- **APPLY-3** Password confirmation on Step 5 (`Security`) requires an exact case-sensitive match (`>= 8` characters).
- **APPLY-4** Every wizard step remains usable at mobile viewports (`375px` width) with navigation controls visible.

## Accounts & Dashboard
- **DASH-1** The `/dashboard` page displays the customer's deposit accounts, recent activity (latest 10 transactions), and `dashboard-total-deposit` equal to the exact sum of Checking + Savings balances (excluding credit card balances).
- **ACCT-1** Each account card on `/accounts` displays its exact ledger balance formatted as USD (`$1,234.56`), and customers can open additional Checking or Savings accounts without counter failures.
- **ACCT-2** Account pages render promptly (under 3 seconds per page load in normal operation).

## Money Movement: Transfers, Bill Pay & P2P (All Money Is Integer Cents)
- **XFER-1** An internal transfer between a customer's own accounts moves the exact dollar amount typed (up to 2 decimals, minimum `$0.01`, up to and including the full available balance) and debits/credits both accounts atomically.
- **XFER-2** Attempting to transfer more than the available balance returns `INSUFFICIENT_FUNDS` with zero ledger changes. Transferring to the same account returns `SAME_ACCOUNT_TRANSFER`. Non-positive or malformed amounts (`0`, `-1`, `1.234`) return `INVALID_AMOUNT`.
- **XFER-3** Dollar inputs are parsed deterministically into exact integer cents with zero floating-point truncation (for example, `"0.29"` moves `29` cents, `"1.15"` moves `115` cents, `"2.50"` moves `250` cents, `"50"` moves `5000` cents).
- **XFER-4** After a successful transfer, `transfer-result` displays `"Transferred — new balance $<updated>."` showing the **new post-transfer** source balance, never the stale pre-transfer balance.
- **XFER-5** Two separate, genuine identical transfers submitted consecutively by a customer each move money independently (only an identical retry sharing the same `Idempotency-Key` is deduplicated).
- **XFER-6** Every transfer form field label is programmatically associated (`for`/`id`) with its input for accessibility.
- **BILL-1** Customers can add payees (`name` + external account number), list saved payees, and delete payees.
- **BILL-2** Paying a bill debits the source account atomically and returns HTTP `201` with `billpay-result` reading `"Paid — new balance $<updated>."` A payment that posts to the ledger MUST NEVER report an error (`INTERNAL_ERROR` / HTTP 500) to the customer.
- **BILL-3** A bill payment exceeding the available balance is refused with `INSUFFICIENT_FUNDS` and zero balance change.
- **P2P-1** Customers can look up another ZincBank customer by email (`p2p-lookup`) and review the recipient's display name **and recipient email (`p2p-review-email`)** before confirming.
- **P2P-2** A P2P send moves the exact integer-cent amount from sender to recipient and updates both balances immediately.
- **P2P-3** Pressing Confirm/Send more than once for the same P2P review reuses one stable `Idempotency-Key` and disables the button while in flight so the customer is never charged twice.
- **P2P-4** Each customer has a **$5,000.00 daily P2P send limit per UTC calendar day across all source accounts combined** (never reset by switching from Checking to Savings). Exceeding it returns `P2P_LIMIT_EXCEEDED`.

## Scheduled Payments, Credit Cards, Transactions, Statements & Profile
- **SCHED-1** Customers can schedule future bill payments (tomorrow through 365 days ahead) and cancel pending scheduled payments. Past or same-day dates are rejected.
- **CARD-1** Eligible customers can apply for a Zinc Credit Card, view their credit limit/APR/balance on `/cards`, make charges up to their available credit line, and make card payments from a deposit account.
- **CARD-2** Monthly credit card statements calculate the minimum payment as `max($25.00, ceil(2% of statement balance))` (or the full balance if under `$25.00`), rounded **up** to the cent — never `Math.floor`.
- **TXN-1** `/transactions` lists posted ledger entries with date-range filtering (`From` and `To` inclusive — filtering where `From === To` returns that day's transactions) and supports reversing eligible transfers.
- **STMT-1** Monthly CSV and PDF statements format every amount with exact 2-decimal cent padding (`-$15.04`, never `-15.4`) and compute `Beginning Balance` from the closing balance immediately *before* the period so `Beginning + Net Activity = Ending`.
- **STMT-2** Exported CSV statement descriptions neutralize spreadsheet formula characters (`=`, `+`, `-`, `@`) so memos never execute formulas in Excel/Sheets.
- **PROF-1** Updating profile fields (name, phone, street address) persists every changed field to the database so reloading `/profile` shows the saved values.

## Security & Authorization
- **SEC-1** Strict tenant isolation (BOLA/IDOR defense): every customer account, transaction, and statement endpoint (`/api/statements/[accountId]`, `/api/accounts/[id]`) enforces ownership via RLS and returns `404 NOT_FOUND` for any resource owned by another customer.
- **SEC-2** Every protected route (`/api/*`) requires valid authentication (returning `401 UNAUTHENTICATED` when unauthenticated) and enforces strict HTTP security headers.
- **SEC-3** Secrets and credentials live exclusively in `.env` (gitignored); agents and test scripts never read, print, or transmit credentials or bypass harness gates.
