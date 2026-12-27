/**
 * Page Object Model for ZincBank internal transfers on `/move-money`.
 *
 * Keeps contract `data-testid` locators and transfer actions in one place while
 * leaving test assertions (`expect(...)`) inside the spec file.
 * Every selector below comes strictly from `.cydeo/contract.md` (§4).
 */
import { open, type Locator, type Page } from '../fixtures';

export interface TransferInput {
  fromAccountId: string;
  toAccountId: string;
  /** Dollar string matching ZincBank UI input rules, e.g. "2.50" or "500.00". */
  amount: string;
  memo?: string;
}

export class TransferPage {
  readonly page: Page;
  readonly form: Locator;
  readonly fromSelect: Locator;
  readonly toSelect: Locator;
  readonly amountInput: Locator;
  readonly memoInput: Locator;
  readonly submitButton: Locator;
  readonly resultBanner: Locator;

  constructor(page: Page) {
    this.page = page;
    this.form = page.getByTestId('transfer-form');
    this.fromSelect = page.getByTestId('transfer-from');
    this.toSelect = page.getByTestId('transfer-to');
    this.amountInput = page.getByTestId('transfer-amount');
    this.memoInput = page.getByTestId('transfer-memo');
    this.submitButton = page.getByTestId('transfer-submit');
    this.resultBanner = page.getByTestId('transfer-result');
  }

  /** Open `/move-money` and wait for React hydration (never raw `page.goto`). */
  async goto(): Promise<void> {
    await open(this.page, '/move-money');
  }

  /** Select accounts, enter amount (and optional memo), and submit the internal transfer. */
  async submitTransfer({ fromAccountId, toAccountId, amount, memo }: TransferInput): Promise<void> {
    await this.fromSelect.selectOption(fromAccountId);
    await this.toSelect.selectOption(toAccountId);
    await this.amountInput.fill(amount);
    if (memo !== undefined) {
      await this.memoInput.fill(memo);
    }
    await this.submitButton.click();
  }
}
