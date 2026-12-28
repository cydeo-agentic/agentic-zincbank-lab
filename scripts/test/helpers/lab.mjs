// Shared helpers for the lab's script tests (run: npm run test:scripts).
// - No network: every URL a script could call points at 127.0.0.1 (a local mock or a closed port).
// - No real HOME: every child process gets a fake HOME and a fake CYDEO_REAL_HOME.
// - Nothing is ever deleted: temp folders come from mkdtemp and are left in place.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const REPO = join(import.meta.dirname, '..', '..', '..');
export const DEAD_URL = 'http://127.0.0.1:9'; // nothing listens here: connection refused, never a live host
const PTY_HELPER = join(import.meta.dirname, 'pty_run.py');

export const tempDir = (tag = 'tmp') => mkdtempSync(join(tmpdir(), `aqlab-${tag}-`));

/** True in a self-paced student repo (`npm run stage` writes .cydeo/stage.json). It has no live-class lab sheets. */
export const STUDENT_COPY = existsSync(join(REPO, '.cydeo', 'stage.json'));
/** node:test options for a test that reads files only the template repo has. */
export const templateOnly = { skip: STUDENT_COPY ? 'template repo only: this is a student repo' : false };

const LAB_PARTS = ['scripts', 'cases', '.cydeo', '.qwen', 'labs', 'pages', 'tests', 'PRD.md', 'package.json', 'AGENTS.md', 'fixtures.ts',
  'agents.config.ts', 'playwright.config.ts', 'tsconfig.json', 'eslint.config.js', 'hooks', 'docs', 'evals', 'mcp'];

/** A throwaway copy of the lab (what the scripts read) with node_modules linked to the repo's. */
export function labCopy(tag = 'lab') {
  const dir = tempDir(tag);
  for (const part of LAB_PARTS) if (existsSync(join(REPO, part))) cpSync(join(REPO, part), join(dir, part), { recursive: true });
  symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'), 'dir');
  mkdirSync(join(dir, 'artifacts'), { recursive: true });
  return dir;
}

/** A fake "real" home and the agent's home inside it (<real>/.cydeo/qwen-home), as @cydeo/cli 0.1.6 sets HOME. */
export function fakeHomes(tag = 'home') {
  const real = join(tempDir(tag), 'home');
  const agent = join(real, '.cydeo', 'qwen-home');
  mkdirSync(agent, { recursive: true });
  return { real, agent };
}

/** Minimal child env: PATH plus fake homes and local-only URLs. Pass a key as undefined to leave it out. */
export function cleanEnv(extra = {}) {
  const home = extra.HOME ?? fakeHomes('env').real;
  const env = {
    PATH: process.env.PATH,
    TMPDIR: process.env.TMPDIR ?? tmpdir(),
    TERM: 'xterm-256color',
    NO_COLOR: '1',
    npm_config_update_notifier: 'false',
    HOME: home,
    CYDEO_REAL_HOME: home,
    BASE_URL: DEAD_URL,
    ZINCTM_URL: DEAD_URL,
    ...extra,
  };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  return env;
}

/** Run a command without blocking the event loop (so in-process mock servers can answer). */
export function run(cmd, args = [], { cwd = REPO, env = cleanEnv(), input, timeout = 60_000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr, out: `${stdout}${stderr}` });
    });
    child.stdin.end(input ?? '');
  });
}

export const runNode = (script, args = [], opts = {}) => run(process.execPath, [script, ...args], opts);

/** Run `check:brick <id> [answer]` in <dir> and return the lines that failed (an empty list means the brick passed). */
export async function brick(dir, id, env = cleanEnv(), answer = []) {
  const r = await runNode('scripts/check-brick.mjs', [id, ...answer, '--no-sync'], { cwd: dir, env });
  assert.match(r.stdout, new RegExp(`LEGO Brick AC Check · ${id}`), r.out);
  const fails = r.stdout.split('\n').filter((l) => l.startsWith('FAIL  ')).map((l) => l.slice(6));
  assert.equal(r.code, fails.length ? 1 : 0, r.out);
  return fails;
}

/** An executable stub (a Node script) in <dir>; put <dir> first on PATH to shadow a real command. */
export function fakeBin(dir, name, body) {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, `#!${process.execPath}\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

/**
 * Stub `npx` and `npm` so scripts never start a real Playwright run.
 * npx playwright test ...  -> copies the report in FAKE_PW_REPORT to PLAYWRIGHT_JSON_OUTPUT_NAME, exits FAKE_PW_EXIT (0)
 * npm run <anything>       -> prints "1 passed", exits 0
 * Both append {argv, PLAYWRIGHT_BROWSERS_PATH, HOME} as one JSON line to FAKE_LOG.
 */
export function fakePlaywright(dir) {
  const bin = join(dir, 'fake-bin');
  const log = `const fs = process.getBuiltinModule('node:fs'); // works whether the folder is CommonJS or ESM
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ argv: process.argv.slice(2), PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? null, HOME: process.env.HOME }) + '\\n');`;
  fakeBin(bin, 'npx', `${log}
const out = process.env.PLAYWRIGHT_JSON_OUTPUT_NAME;
if (out && process.env.FAKE_PW_REPORT) fs.copyFileSync(process.env.FAKE_PW_REPORT, out);
process.exit(Number(process.env.FAKE_PW_EXIT ?? 0));`);
  fakeBin(bin, 'npm', `${log}
console.log('  1 passed (0.1s)');
process.exit(0);`);
  return bin;
}

/** A Playwright JSON report with one spec per test: [{ title, file, line, status, error }]. */
export function pwReport(tests) {
  return {
    suites: [{
      specs: tests.map((t) => ({
        title: t.title, file: t.file, line: t.line ?? 1,
        tests: [{ results: [{ status: t.status, duration: 1200, errors: t.error ? [{ message: t.error }] : [], attachments: [] }] }],
      })),
    }],
  };
}

/** A local HTTP mock. handler(req) -> { status, json?, body?, headers? }. Records every request. */
export async function mockServer(handler) {
  const requests = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const r = { method: req.method, url: req.url, headers: req.headers, body };
      requests.push(r);
      const out = handler(r) ?? { status: 404, json: { ok: false } };
      res.writeHead(out.status ?? 200, { 'content-type': 'application/json', ...(out.headers ?? {}) });
      res.end(out.json !== undefined ? JSON.stringify(out.json) : (out.body ?? ''));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

/**
 * Drive a command in a pseudo-terminal (python3 pty), like a person at a keyboard.
 * steps: [{ wait: '<regex>', timeout?: s } | { send: '<text>' } | { sleep: s }]
 * Returns { exit, timedOut, output } where output is everything the terminal showed.
 */
export async function ptyRun(steps, cmd, args = [], { cwd = REPO, env = cleanEnv(), timeout = 30 } = {}) {
  const r = await run('python3', [PTY_HELPER, JSON.stringify(steps), '--', cmd, ...args], {
    cwd, env: { ...env, PTY_TIMEOUT: String(timeout) }, timeout: (timeout + 15) * 1000,
  });
  const line = r.stdout.trim().split('\n').pop() ?? '';
  try {
    const j = JSON.parse(line);
    return { exit: j.exit, timedOut: j.timedOut, output: Buffer.from(j.output, 'base64').toString('utf8') };
  } catch {
    return { exit: null, timedOut: true, output: '', helperError: r.out };
  }
}
