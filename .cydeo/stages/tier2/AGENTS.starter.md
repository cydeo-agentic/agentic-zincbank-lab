# ZincBank Harness — Starter Agent Rules (Tier 2)

You are working in a CYDEO Agentic QA lab testing **ZincBank** (`https://zincbank.cydeo.io`).
- **Requirements:** `PRD.md` (always cite exact rule IDs like `AUTH-1`, `XFER-3`, `P2P-4`).
- **UI Selectors:** `.cydeo/contract.md` lists every valid `data-testid`.
- **Fixtures & Page Objects:** `fixtures.ts` (`customer`, `newCustomer`, `fund`, `open`, `usd`, `dollars`) and `pages/` (`pages/LoginPage.ts`, `pages/TransferPage.ts`).

## Core Rules
1. **Never delete files or folders.** Never run `rm`, `git clean`, `git reset --hard`, or `git checkout .`.
2. **Prove every change.** Run `npm run gate` and `npm run spec -- <target>` and show real command output.
3. **Contract selectors only.** Use `page.getByTestId('<contract-id>')` from `.cydeo/contract.md` (never CSS, XPath, `getByRole`, `getByText`, or invented IDs).
4. **Zero fixed waits.** Never use `waitForTimeout`, `setTimeout`, or `networkidle`. Use web-first `expect(...)` assertions.
5. **Hydration-safe navigation.** Always navigate with `open(page, path)` from `../fixtures` (never raw `page.goto`).
6. **Isolated customers & exact cents.** Use `customer` / `newCustomer()` / `fund()` from `fixtures.ts`. Never sign in as shared seed users or call `/api/admin/*`.
7. **No secrets in output.** Credentials stay in gitignored `.env`. Never read, print, or commit `.env`.
8. **Respect protected files.** Never edit `PRD.md`, `.cydeo/contract.md`, `fixtures.ts`, `scripts/`, `hooks/`, or `.qwen/`.

## My Rules
(Add dated incident-driven rules you discover in Tier 2 here, one bullet each.)
