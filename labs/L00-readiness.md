# L00 · Readiness (5 minutes, once)

No local server and no Stripe sandbox needed — ZincBank is live at `https://zincbank.cydeo.io`.

1. Open this repository in a GitHub Codespace. Click **Trust Folder & Continue** if prompted and wait for **Setup finished** (~2 minutes).
2. Sign in to CYDEO AI Lab:
   ```bash
   cydeo login
   ```
   Cmd/Ctrl+click the URL, sign in at `ai.cydeo.com/login` with your Hive email (tick Cloudflare Turnstile if shown), approve, and wait for `Logged in.`
   *(If Qwen shows a VS Code Companion popup, choose `3. No, don't ask again`.)*
3. Verify every connection is green:
   ```bash
   npm run doctor
   npm run check:lab -- L00
   ```
Verdict must say `PASS`. *(Note: `ZincBank funder login: WARN` is normal until Session 6 — before S6, run `npm run setup` by itself to save your funded `zinc.<name>.<code>@zinc.test` login into `.env`.)*

---

## Bonus / First Agent Task (L00-V5)

Once `npm run check:lab -- L00` says `PASS`, try your first real grounded agent task on the synthetic 3-month statement shipped in [`labs/data/zincbank-transactions.csv`](data/zincbank-transactions.csv) (60 synthetic retail transactions across Sep–Nov 2026, zero real PII).

1. Start your agent (`cydeo --qa`) and paste:
   ```
   Read labs/data/zincbank-transactions.csv. Do NOT guess totals by eye — write and run a short deterministic Node or Python check to:
   1. Verify the exact row count (60 transactions) and date range.
   2. Sum total credits, total debits, and net cash flow in exact integer cents.
   3. Find the 4 hidden recurring forgotten subscriptions billed on the same day every month across all 3 months (list each merchant, category, monthly charge, 3-month total, and combined annual cost).
   ```
2. Exit with `/quit`, then verify the deterministic count yourself right in bash:
   ```bash
   wc -l labs/data/zincbank-transactions.csv
   ```
   *(Expect `61` lines: 1 header + 60 transactions. The 4 hidden recurring subscriptions total `$93.93/month` — `$281.79` over 3 months, `$1,127.16/year`.)*
