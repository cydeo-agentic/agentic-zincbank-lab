/**
 * Page Object Model for ZincBank `/login`.
 *
 * Keeps contract `data-testid` locators and login page actions in one place while
 * leaving test assertions (`expect(...)`) inside the spec file.
 * Every selector below comes strictly from `.cydeo/contract.md` (§1).
 */
import { open, type Locator, type Page } from '../fixtures';

export class LoginPage {
  readonly page: Page;
  readonly root: Locator;
  readonly emailInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly errorBanner: Locator;
  readonly applyLink: Locator;

  constructor(page: Page) {
    this.page = page;
    this.root = page.getByTestId('login-page');
    this.emailInput = page.getByTestId('login-email-input');
    this.passwordInput = page.getByTestId('login-password-input');
    this.submitButton = page.getByTestId('login-submit');
    this.errorBanner = page.getByTestId('login-error');
    this.applyLink = page.getByTestId('login-apply-link');
  }

  /** Open `/login` and wait for React hydration (never raw `page.goto`). */
  async goto(): Promise<void> {
    await open(this.page, '/login');
  }

  /** Fill credentials and click Sign in. */
  async signIn(email: string, password: string): Promise<void> {
    await this.emailInput.fill(email);
    await this.passwordInput.fill(password);
    await this.submitButton.click();
  }

  /** Submit the form with empty fields to trigger client-side validation. */
  async submitEmpty(): Promise<void> {
    await this.submitButton.click();
  }

  /** Navigate to the `/apply` onboarding wizard via the contract link. */
  async openApplyWizard(): Promise<void> {
    await this.applyLink.click();
  }
}
