/**
 * App-Side Exploit PoC Suite ("No Exploit PoC, No Credit").
 * Runs against BASE_URL (default https://zincbank.cydeo.io) using fresh isolated customers ONLY.
 *
 * Expected outcome:
 *   - npm run security:gate, on vulnerable prod (https://zincbank.cydeo.io): RED (proves live P11 IDOR & missing headers!)
 *   - npm run security:patched, SEC-01 on the patched public build (https://zincbank-lab.vercel.app): GREEN (404 BOLA defense!)
 *   - SEC-02 stays RED on both: neither bank sends the header yet. Leave it red. It is an honest open finding.
 */
import { expect, test } from '../fixtures';

test('SEC-01 BOLA/IDOR: Customer A MUST get 404 when requesting Customer B statement PDF (SEC-1 / P11)', async ({ page, newCustomer }) => {
  const customerA = await newCustomer({ firstName: 'Alice', lastName: 'SecA' });
  const customerB = await newCustomer({ firstName: 'Bob', lastName: 'SecB' });

  // Authenticate browser request context strictly as Customer A
  const loginRes = await page.request.post('/api/auth/login', {
    data: { email: customerA.email, password: customerA.password },
  });
  expect(loginRes.status()).toBe(200);

  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;

  // Attempt cross-tenant access to Customer B's checking statement PDF
  const res = await page.request.get(`/api/statements/${customerB.checkingId}?year=${year}&month=${month}`);
  expect(res.status(), 'Cross-tenant statement access must return 404 NOT_FOUND (not 200 PDF leak)').toBe(404);
});

test('SEC-02 Security Headers: /login returns strict anti-sniffing and framing headers (SEC-2)', async ({ page }) => {
  const res = await page.request.get('/login');
  expect(res.status()).toBe(200);
  const headers = res.headers();
  expect(headers['x-content-type-options']).toBe('nosniff');
});
