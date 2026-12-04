/**
 * House-style reference spec for ZincBank (read this before writing new specs).
 * Rules shown: import ONLY from '../../fixtures', navigate with open(), select ONLY with
 * getByTestId('<contract id>'), web-first expect() assertions, zero sleeps.
 */
import { expect, open, test } from '../../fixtures';

test('SMOKE-01 Sign-in page renders heading and rejects empty submit (AUTH-1)', async ({ page }) => {
  await open(page, '/login');
  await expect(page.getByTestId('login-page')).toContainText('Sign in to ZincBank');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-error')).toHaveText('Enter your email and password.');
});

test('SMOKE-02 Fresh isolated customer signs in and sees $0.00 dashboard (DASH-1)', async ({ page, customer }) => {
  await open(page, '/dashboard');
  await expect(page.getByTestId('dashboard-total-deposit')).toHaveText('$0.00');
  await expect(page.getByTestId(`dashboard-account-card-${customer.checkingId}`)).toBeVisible();
  await expect(page.getByTestId(`dashboard-account-card-${customer.savingsId}`)).toBeVisible();
});

test('SMOKE-03 Overdraft transfer is refused with INSUFFICIENT_FUNDS (XFER-2)', async ({ page, customer }) => {
  await open(page, '/move-money');
  await page.getByTestId('transfer-from').selectOption(customer.checkingId);
  await page.getByTestId('transfer-to').selectOption(customer.savingsId);
  await page.getByTestId('transfer-amount').fill('500.00');
  await page.getByTestId('transfer-submit').click();
  await expect(page.getByTestId('transfer-result')).toHaveText('INSUFFICIENT_FUNDS');
});
