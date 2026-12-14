// Tiny .env helpers: read values, upsert keys, never print secrets. Also: the real home inside the agent.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';

export const ENV_PATH = '.env';

export function readEnv(path = ENV_PATH) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

export function upsertEnv(values, path = ENV_PATH) {
  let text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  for (const [k, v] of Object.entries(values)) {
    const line = `${k}=${v ?? ''}`;
    const re = new RegExp(`^${k}=.*$`, 'm');
    text = re.test(text) ? text.replace(re, line) : `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`;
  }
  writeFileSync(path, text, { mode: 0o600 });
}

export const mask = (secret) => (secret ? `${secret.slice(0, 10)}…${secret.slice(-4)}` : '(none)');

/** zinc.<name>.<code>@zinc.test -> z***.***.**12@zinc.test (first letter, last two characters of the code, domain). */
export function maskEmail(email) {
  const [local = '', domain = ''] = String(email ?? '').split('@');
  if (!local) return '(none)';
  const parts = local.split('.');
  const masked = parts.map((p, i) => (i === 0 ? `${p.slice(0, 1)}***` : i === parts.length - 1 ? `**${p.slice(-2)}` : '***'));
  return `${masked.join('.')}${domain ? `@${domain}` : ''}`;
}

// Inside the agent, @cydeo/cli runs every shell command with HOME=~/.cydeo/qwen-home (0.1.6). The student's real
// home still holds ~/.cydeo/config.json (the AI Lab login), the agent traces and the Playwright browsers.
const AGENT_HOME = /[\\/]\.cydeo[\\/]qwen-home[\\/]?$/;
const trimSlash = (p) => String(p ?? '').replace(/[\\/]+$/, '');

/** The student's real home: CYDEO_REAL_HOME (set by newer CLIs), else the OS account's home (not $HOME). */
export function realHome(env = process.env) {
  if (env.CYDEO_REAL_HOME) return trimSlash(env.CYDEO_REAL_HOME);
  try {
    const home = userInfo().homedir;
    if (home) return home;
  } catch { /* no passwd entry for this uid: fall through */ }
  const home = env.HOME ?? homedir();
  return AGENT_HOME.test(home) ? home.replace(AGENT_HOME, '') : home;
}

/** True when this process runs inside the agent's shell rather than the student's own terminal. */
export function isAgentShell(env = process.env) {
  const home = trimSlash(env.HOME);
  return AGENT_HOME.test(home) || Boolean(env.CYDEO_REAL_HOME && trimSlash(env.CYDEO_REAL_HOME) !== home);
}

/** Where `npx playwright install` puts browsers for this home (Linux and Codespaces: ~/.cache/ms-playwright). */
export function browsersPathFor(home = realHome(), platform = process.platform) {
  return platform === 'darwin' ? join(home, 'Library', 'Caches', 'ms-playwright') : join(home, '.cache', 'ms-playwright');
}

/**
 * A copy of env. Inside the agent it also points PLAYWRIGHT_BROWSERS_PATH at the real home's browsers, unless already set.
 * Outside the agent nothing changes, so Playwright's own rules apply (XDG_CACHE_HOME, LOCALAPPDATA, its macOS default).
 */
export function withBrowsersPath(env = process.env, { home, platform } = {}) {
  if (env.PLAYWRIGHT_BROWSERS_PATH || !isAgentShell(env)) return { ...env };
  return { ...env, PLAYWRIGHT_BROWSERS_PATH: browsersPathFor(home ?? realHome(env), platform) };
}
