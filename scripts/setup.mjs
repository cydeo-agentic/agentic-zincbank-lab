#!/usr/bin/env node
/**
 * One-time ZincBank lab setup.
 *   npm run setup             Interactive prompt (password echo off from start to finish)
 *   npm run setup -- --check  Re-check a saved login (prints only masked email)
 *   npm run setup -- --auto   Auto-populate gitignored .env from Hive if .env is missing/invalid
 *
 * Saves your personal ZincBank login (zinc.<name>.<code>@zinc.test) to gitignored .env (mode 0600)
 * after verifying sign-in and account funding on https://zincbank.cydeo.io.
 * Never logs passwords.
 * Exit codes: 0 saved or check ok · 2 login rejected or not a lab email · 3 signed in but unfunded · 4 network or other error.
 */
import { chmodSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { maskEmail, readEnv, upsertEnv } from './lib/env.mjs';
import { cydeoConfig } from './lib/zinctm.mjs';

export const EXIT = { ok: 0, rejected: 2, unfunded: 3, error: 4 };
const EMAIL_RE = /^zinc\.[^@\s]+@zinc\.test$/i;

/** Sign in and find a funded deposit account. Returns { code, why } or { code: 0, best }. Never logs the password. */
export async function verifyLogin(email, password, baseUrl, fetchImpl = fetch) {
  const base = baseUrl.replace(/\/+$/, '');
  let login;
  try {
    login = await fetchImpl(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    return { code: EXIT.error, why: `could not reach ${base} (${err.cause?.code ?? err.message})` };
  }
  if (login.status === 400 || login.status === 401) return { code: EXIT.rejected, why: `ZincBank rejected the login (HTTP ${login.status})` };
  if (!login.ok) return { code: EXIT.error, why: `ZincBank answered HTTP ${login.status}` };
  const rawCookies = login.headers.getSetCookie?.() ?? (login.headers.get('set-cookie') ? [login.headers.get('set-cookie')] : []);
  const cookie = rawCookies.map((c) => c.split(';')[0]).join('; ');
  let accounts;
  try {
    const res = await fetchImpl(`${base}/api/accounts`, { headers: { cookie }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return { code: EXIT.error, why: `could not read your accounts (HTTP ${res.status})` };
    accounts = (await res.json()).data?.accounts ?? [];
  } catch (err) {
    return { code: EXIT.error, why: `could not read your accounts (${err.cause?.code ?? err.message})` };
  }
  const best = accounts.filter((a) => a.type !== 'credit_card').sort((a, b) => b.balanceCents - a.balanceCents)[0];
  if (!best || !(best.balanceCents >= 10_000)) return { code: EXIT.unfunded, why: 'signed in, but no deposit account has at least $100.00' };
  return { code: EXIT.ok, best };
}

/**
 * Auto-populate `.env` from Hive (`POST /api/tutor/codespace/zincbank-login`) using the student's `cydeo login` token.
 * Skips the Hive reveal call completely if `.env` already passes `verifyLogin()`. Never logs passwords.
 */
export async function runAutoSetup({
  envPath = '.env',
  defaultBase = 'https://zincbank.cydeo.io',
  env = process.env,
  cfg = cydeoConfig(),
  fetchImpl = fetch,
} = {}) {
  const fileEnv = readEnv(envPath);
  const existingBase = (env.BASE_URL ?? fileEnv.BASE_URL ?? defaultBase).replace(/\/+$/, '');
  const existingEmail = fileEnv.ZB_FUNDER_EMAIL ?? '';
  const existingPassword = fileEnv.ZB_FUNDER_PASSWORD ?? '';

  // Step 1: If `.env` already holds a valid, funded login, exit 0 WITHOUT spending a Hive reveal.
  if (existingEmail && existingPassword && EMAIL_RE.test(existingEmail)) {
    const check = await verifyLogin(existingEmail, existingPassword, existingBase, fetchImpl);
    if (check.code === EXIT.ok) {
      return {
        code: EXIT.ok,
        skippedHive: true,
        message: `ZincBank login already OK in .env: ${maskEmail(existingEmail)} on ${existingBase} (${check.best.type} ${check.best.balance}; skipped Hive reveal).`,
      };
    }
  }

  // Step 2: Require `cydeo login` token in ~/.cydeo/config.json.
  if (!cfg.token) {
    return {
      code: EXIT.rejected,
      skippedHive: false,
      message: 'Not signed in to CYDEO AI Lab yet. Run: cydeo login',
    };
  }

  // Step 3: Fetch vaulted ZincBank login from Hive.
  const hiveUrl = (env.HIVE_URL ?? cfg.hiveUrl ?? 'https://hive.cydeo.com').replace(/\/+$/, '');
  let res;
  try {
    res = await fetchImpl(`${hiveUrl}/api/tutor/codespace/zincbank-login`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'content-type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    return {
      code: EXIT.error,
      skippedHive: false,
      message: `Could not reach Hive (${hiveUrl}): ${err.cause?.code ?? err.message}. Run npm run setup manually.`,
    };
  }

  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (res.status === 401 || res.status === 403) {
    return {
      code: EXIT.rejected,
      skippedHive: false,
      message: `Hive rejected credentials (HTTP ${res.status}${data?.reason ? `: ${data.reason}` : ''}). Run: cydeo login`,
    };
  }
  if (res.status === 404) {
    return {
      code: EXIT.error,
      skippedHive: false,
      message: 'No provisioned ZincBank login found in Hive yet. Open your Hive Sandbox Card first, or run: npm run setup',
    };
  }
  if (res.status === 429) {
    return {
      code: EXIT.error,
      skippedHive: false,
      message: 'Hive daily login reveal limit reached. Try again later or run: npm run setup',
    };
  }
  if (!res.ok || !data?.email || !data?.password) {
    return {
      code: EXIT.error,
      skippedHive: false,
      message: `Hive login lookup failed (HTTP ${res.status}). Run: npm run setup`,
    };
  }

  const email = String(data.email).trim();
  const password = String(data.password);
  const targetBase = (env.BASE_URL ?? data.baseUrl ?? existingBase).replace(/\/+$/, '');
  if (!EMAIL_RE.test(email)) {
    return {
      code: EXIT.rejected,
      skippedHive: false,
      message: `Hive returned non-lab email ${maskEmail(email)}. Run: npm run setup`,
    };
  }

  // Step 4: Verify credentials live against ZincBank before saving `.env` (chmod 600).
  const verified = await verifyLogin(email, password, targetBase, fetchImpl);
  if (verified.code !== EXIT.ok) {
    return {
      code: verified.code,
      skippedHive: false,
      message: `ZincBank verification failed for ${maskEmail(email)} on ${targetBase}: ${verified.why}.`,
    };
  }

  upsertEnv({ BASE_URL: targetBase, ZB_FUNDER_EMAIL: email, ZB_FUNDER_PASSWORD: password }, envPath);
  if (existsSync(envPath)) chmodSync(envPath, 0o600);
  return {
    code: EXIT.ok,
    skippedHive: false,
    message: `Saved to gitignored .env (mode 600) for ${maskEmail(email)} on ${targetBase}. Funder account: ${verified.best.type} (${verified.best.balance}).`,
  };
}

const NEXT = {
  [EXIT.rejected]: 'Check your email and password, then run npm run setup again.',
  [EXIT.unfunded]: 'Post in #setup-help for a funded student login.',
  [EXIT.error]: 'Check your network and try again; if it keeps failing, post this line in #setup-help.',
};

// CLI entrypoint
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const CHECK = process.argv.includes('--check');
  const AUTO = process.argv.includes('--auto');
  const fileEnv = readEnv();
  const BASE = (process.env.BASE_URL ?? fileEnv.BASE_URL ?? 'https://zincbank.cydeo.io').replace(/\/+$/, '');

  if (AUTO) {
    const out = await runAutoSetup({ defaultBase: BASE });
    console.log(out.message);
    process.exit(out.code);
  }

  if (CHECK) {
    const email = fileEnv.ZB_FUNDER_EMAIL ?? '';
    const password = fileEnv.ZB_FUNDER_PASSWORD ?? '';
    if (!email || !password) {
      console.log('No ZincBank login saved in .env yet. Run: npm run setup');
      process.exit(EXIT.error);
    }
    if (!EMAIL_RE.test(email)) {
      console.log(`.env holds ${maskEmail(email)}, which is not a ZincBank lab login (zinc.<name>.<code>@zinc.test). Run: npm run setup`);
      process.exit(EXIT.rejected);
    }
    const r = await verifyLogin(email, password, BASE);
    console.log(r.code === EXIT.ok
      ? `ZincBank login OK: ${maskEmail(email)} signs in on ${BASE}. Funder account: ${r.best.type} (${r.best.balance}).`
      : `ZincBank check failed for ${maskEmail(email)} on ${BASE}: ${r.why}. ${NEXT[r.code]}`);
    process.exit(r.code);
  }

  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    console.log('npm run setup needs a terminal you can type in, so it can hide your password. Run it in Terminal 1 ($ bash).');
    console.log('To auto-populate from your Hive login: npm run setup -- --auto');
    console.log('To re-check a login that is already saved: npm run setup -- --check');
    process.exit(EXIT.error);
  }

  /** One raw-mode reader for every prompt: the terminal never echoes; we echo the email ourselves and never the password. */
  const openTerminal = () => {
    const input = process.stdin;
    let pending = '';
    let wake = null;
    let skipLF = false;
    const onData = (chunk) => { pending += chunk; const w = wake; wake = null; w?.(); };
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.on('data', onData);
    input.resume();
    const close = () => { input.off('data', onData); input.setRawMode(false); input.pause(); };
    const next = async () => {
      while (!pending) await new Promise((r) => { wake = r; });
      const ch = pending[0];
      pending = pending.slice(1);
      return ch;
    };
    async function readLine(prompt, { hidden = false } = {}) {
      process.stdout.write(prompt);
      let line = '';
      for (;;) {
        const ch = await next();
        if (skipLF) { skipLF = false; if (ch === '\n') continue; }
        if (ch === '\r' || ch === '\n') { skipLF = ch === '\r'; process.stdout.write('\n'); return line; }
        if (ch === '\u0003') { process.stdout.write('^C\n'); close(); process.exit(130); }
        if (ch === '\u0004' && !line) { process.stdout.write('\n'); close(); process.exit(EXIT.error); }
        if (ch === '\u007f' || ch === '\b') {
          if (line) { line = line.slice(0, -1); if (!hidden) process.stdout.write('\b \b'); }
          continue;
        }
        if (ch === '\u001b') { // arrow keys and the like: drop the escape sequence already buffered
          if (pending[0] === '[' || pending[0] === 'O') {
            let i = 1;
            while (i < pending.length && !(pending[i] >= '@' && pending[i] <= '~')) i++;
            pending = pending.slice(i + 1);
          }
          continue;
        }
        if (ch < ' ') continue;
        line += ch;
        if (!hidden) process.stdout.write(ch);
      }
    }
    return { readLine, close };
  };

  console.log(`\nCYDEO Agentic QA · ZincBank setup (${BASE})\n`);
  const term = openTerminal();
  let email;
  for (let attempt = 1; ; attempt++) {
    email = (await term.readLine('Your ZincBank login email (zinc.<name>.<code>@zinc.test): ')).trim();
    if (EMAIL_RE.test(email)) break;
    console.log('That is not a ZincBank lab login. It looks like zinc.<name>.<code>@zinc.test, with your own name and code.');
    if (attempt === 3) { term.close(); process.exit(EXIT.rejected); }
  }
  let password = '';
  for (let attempt = 1; !password; attempt++) {
    password = (await term.readLine('Your ZincBank password (hidden): ', { hidden: true })).trim();
    if (password) break;
    console.log('No password typed.');
    if (attempt === 3) { term.close(); process.exit(EXIT.rejected); }
  }
  term.close();

  const r = await verifyLogin(email, password, BASE);
  if (r.code !== EXIT.ok) {
    console.log(`\nSetup stopped: ${r.why}. ${NEXT[r.code]}`);
    process.exit(r.code);
  }
  upsertEnv({ BASE_URL: BASE, ZB_FUNDER_EMAIL: email, ZB_FUNDER_PASSWORD: password });
  if (existsSync('.env')) chmodSync('.env', 0o600);
  console.log(`\nSaved to gitignored .env (mode 600). Funder account: ${r.best.type} (${r.best.balance}).`);
  console.log('Next: npm run doctor\n');
}
