#!/usr/bin/env node
/**
 * Reset ONLY your own ZincBank practice data (restores starting Checking/Savings balances & rolling 45-day txns).
 * Usage: npm run reset:my-data
 *
 * Reads BASE_URL, ZB_FUNDER_EMAIL, and ZB_FUNDER_PASSWORD from gitignored `.env`,
 * signs in via `POST /api/auth/login` to capture your session cookie, and calls
 * `POST /api/student/reset-my-data`. Never touches any classmate's data and never prints passwords.
 */
import { resolve } from 'node:path';
import { maskEmail, readEnv } from './lib/env.mjs';

const formatCents = (cents) => {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return null;
  const neg = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const dollars = Math.trunc(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}$${dollars}.${(abs % 100).toString().padStart(2, '0')}`;
};

export async function resetMyData({
  baseUrl,
  email,
  password,
  fetchImpl = fetch,
}) {
  if (!email || !password) {
    return {
      ok: false,
      code: 2,
      message: 'No ZincBank login found in .env. Run: npm run setup -- --auto (or npm run setup)',
    };
  }
  const base = baseUrl.replace(/\/+$/, '');

  // Step 1: Authenticate via POST /api/auth/login and capture session cookie.
  let loginRes;
  try {
    loginRes = await fetchImpl(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    return {
      ok: false,
      code: 4,
      message: `Could not reach ${base}: ${err.cause?.code ?? err.message}`,
    };
  }
  if (!loginRes.ok) {
    return {
      ok: false,
      code: 2,
      message: `ZincBank sign-in failed for ${maskEmail(email)} on ${base} (HTTP ${loginRes.status}). Run: npm run setup -- --check`,
    };
  }

  const rawCookies = loginRes.headers.getSetCookie?.() ?? (loginRes.headers.get('set-cookie') ? [loginRes.headers.get('set-cookie')] : []);
  const cookie = rawCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  if (!cookie) {
    return {
      ok: false,
      code: 2,
      message: `ZincBank sign-in succeeded for ${maskEmail(email)} but returned no session cookie.`,
    };
  }

  // Step 2: Call cookie-authenticated per-user reset endpoint.
  let resetRes;
  try {
    resetRes = await fetchImpl(`${base}/api/student/reset-my-data`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    return {
      ok: false,
      code: 4,
      message: `Reset request failed on ${base}: ${err.cause?.code ?? err.message}`,
    };
  }

  let body = null;
  try { body = await resetRes.json(); } catch { /* non-JSON */ }
  if (!resetRes.ok || body?.ok === false) {
    const errDetail = body?.error?.code ?? body?.error?.message ?? body?.error ?? `HTTP ${resetRes.status}`;
    return {
      ok: false,
      code: 1,
      message: `ZincBank reset failed for ${maskEmail(email)} (${errDetail}).`,
    };
  }

  const data = body?.data ?? body ?? {};
  const accounts = Array.isArray(data.accounts) ? data.accounts : [];
  const checkingAcct = accounts.find((a) => a.type === 'checking');
  const savingsAcct = accounts.find((a) => a.type === 'savings');
  const checking = data.checkingBalance ?? checkingAcct?.balance ?? formatCents(data.checking?.balanceCents ?? data.checkingBalanceCents ?? checkingAcct?.balanceCents) ?? '$5,000.00';
  const savings = data.savingsBalance ?? savingsAcct?.balance ?? formatCents(data.savings?.balanceCents ?? data.savingsBalanceCents ?? savingsAcct?.balanceCents) ?? '$15,000.00';
  const txns = data.transactionCount ?? data.transactionsCount ?? data.txnsCount ?? data.seededTransactions ?? (Array.isArray(data.baselineTransactions) ? data.baselineTransactions.length : Array.isArray(data.transactions) ? data.transactions.length : null);
  const payees = data.payeesCount ?? (Array.isArray(data.payees) ? data.payees.length : null);

  const summary = [
    `Checking: ${checking}`,
    `Savings: ${savings}`,
    ...(txns !== null && txns !== undefined ? [`Transactions: ${txns}`] : []),
    ...(payees !== null && payees !== undefined ? [`Payees: ${payees}`] : []),
  ].join(' · ');

  return {
    ok: true,
    code: 0,
    checking,
    savings,
    txns,
    message: `ZincBank practice data reset for ${maskEmail(email)} on ${base}.\n  ${summary}`,
  };
}

// CLI entrypoint
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const env = { ...readEnv(), ...process.env };
  const baseUrl = (env.BASE_URL ?? 'https://zincbank.cydeo.io').replace(/\/+$/, '');
  const out = await resetMyData({
    baseUrl,
    email: env.ZB_FUNDER_EMAIL ?? '',
    password: env.ZB_FUNDER_PASSWORD ?? '',
  });
  console.log(out.message);
  process.exit(out.code);
}
