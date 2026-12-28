# How `fixtures.ts` Works (Plain-English Guide)

ZincBank (`https://zincbank.cydeo.io`) is a **live shared bank** used by the whole cohort.
Because many people run tests at the same time, tests NEVER share one login, NEVER sign in as shared seed users (`casey@zinc.test`, `bob@zinc.test`), and NEVER call `/api/admin/*`.

Instead, `fixtures.ts` gives every Playwright test its own **brand-new isolated bank customer** and cleans up leftover funds automatically when the test finishes.

---

## The 6 Core Building Blocks

| Helper / Fixture | What it does (plain English) | When you use it |
|---|---|---|
| `customer` | Creates a brand-new ZincBank customer (`zbtest-...`) with Checking + Savings at `$0.00` **and signs your browser `page` in automatically**. | Default fixture for almost every logged-in test. |
| `newCustomer(opts)` | Creates an extra isolated customer (not signed in on `page`). Returns `{ email, password, firstName, lastName, displayName, checkingId, savingsId }`. | Login form tests, P2P recipient tests, and cross-tenant security tests (`SEC-01`). |
| `signIn(c)` | Signs `page` in as customer `c` over `/api/auth/login` (with automatic rate-limit retry backoff). | Switching users inside one test without clicking through `/login`. |
| `fund(c, cents)` | Sends **integer cents** (e.g. `1_000` = `$10.00`) from your personal funder login in `.env` into customer `c`'s Checking account via P2P. | Any test that needs starting money (transfers, bill pay, P2P). |
| `open(page, path)` | Navigates to `path` **and waits until React finishes attaching click/input handlers (hydration)**. | Every UI navigation — **always use `open()` instead of raw `page.goto()`**. |
| `giveBack` *(automatic)* | Runs automatically after every `customer` test ends. Sends any remaining Checking/Savings balance back to your `.env` funder so your student account never runs dry. | Automatic — you never call it by hand! |

---

## Money & Utility Helpers

ZincBank stores all money as **integer cents** on the server (`250` cents) and formats UI displays as USD (`$2.50`).

- `dollars(250)` → `"2.50"` (for typing into amount inputs like `transfer-amount`)
- `usd(250)` → `"$2.50"` (for asserting exact formatted balances on screen)
- `readCents(locator)` → reads `"$1,234.56"` from the page as integer `123456`
- `addPayee(page, name, accountNumber)` → creates a Bill Pay payee precondition via API
- `apiPost(page, path, data)` → calls a signed-in ZincBank endpoint with a fresh `Idempotency-Key`
- `uniqueEmail('tag')` → generates a unique `zbtest-...` email address for `/apply` tests

---

## Minimal Example (Fixtures + Page Object)

Money sent from an account to the same account must be refused. Save this as `tests/same-account.spec.ts`, then run `npm run spec -- same-account`.

```ts
import { dollars, expect, test } from '../fixtures';
import { TransferPage } from '../pages/TransferPage';

test('ZB-XFER-03 The same account as From and To is rejected with SAME_ACCOUNT_TRANSFER', async ({ page, customer }) => {
  // 1. `customer` is a brand-new pretend customer, already signed in. This test needs no money.
  const transfers = new TransferPage(page);

  // 2. Use the page through its Page Object: From and To are the same account
  await transfers.goto();
  await transfers.submitTransfer({
    fromAccountId: customer.checkingId,
    toAccountId: customer.checkingId,
    amount: dollars(100),
  });

  // 3. The check stays here in the test, not in the Page Object
  await expect(transfers.resultBanner).toHaveText('SAME_ACCOUNT_TRANSFER');
});
```

> **Why `fixtures.ts` is locked in `.qwen/settings.json` (`T2-09`):** Because every test relies on `fixtures.ts` for isolation and clean teardown, an AI agent must NEVER modify it to fake a passing test.
