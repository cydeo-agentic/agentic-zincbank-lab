#!/usr/bin/env node
/**
 * One-time ZincBank lab setup. Run: npm run setup
 * Saves your personal ZincBank login (zinc.<name>.<code>@zinc.test) to gitignored .env
 * after verifying sign-in and account funding on https://zincbank.cydeo.io.
 */
import { createInterface } from 'node:readline';
import { chmodSync, existsSync } from 'node:fs';
import { readEnv, upsertEnv } from './lib/env.mjs';

const BASE = process.env.BASE_URL ?? readEnv().BASE_URL ?? 'https://zincbank.cydeo.io';

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => rl.output.write(s.includes(question) ? s : '');
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

console.log(`\nCYDEO Agentic QA · ZincBank setup (${BASE})\n`);
const email = await ask('Your ZincBank login email (zinc.<name>.<code>@zinc.test): ');
const password = await ask('Your ZincBank password (hidden): ', true);

const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
if (!login.ok) {
  console.log(`\nSign-in failed on ${BASE} (HTTP ${login.status}). Check your credentials and run \`npm run setup\` again.`);
  process.exit(1);
}
const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
const accounts = (await (await fetch(`${BASE}/api/accounts`, { headers: { cookie } })).json()).data?.accounts ?? [];
const best = accounts.filter((a) => a.type !== 'credit_card').sort((a, b) => b.balanceCents - a.balanceCents)[0];
if (!best || best.balanceCents < 10_000) {
  console.log('\nSigned in, but no deposit account has at least $100.00. Post in #setup-help for a funded student login.');
  process.exit(1);
}

upsertEnv({ BASE_URL: BASE, ZB_FUNDER_EMAIL: email, ZB_FUNDER_PASSWORD: password });
if (existsSync('.env')) chmodSync('.env', 0o600);
console.log(`\nSaved to gitignored .env (mode 600). Funder account: ${best.type} (${best.balance}).`);
console.log('Next: npm run doctor\n');
