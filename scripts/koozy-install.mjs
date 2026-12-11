#!/usr/bin/env node
/**
 * Install Koozy, your CYDEO lab mentor, into this Codespace's right side bar, and hide GitHub Copilot Chat here.
 * Run: npm run koozy            (once; safe to run again)
 *      npm run koozy -- --quiet (used by the Codespace on attach; prints one line)
 * What it does:
 *   1. downloads the Koozy extension from the lab's GitHub release and checks its SHA-256
 *   2. installs it with VS Code's own `code` command (or the Codespace server's CLI)
 *   3. sets "chat.disableAIFeatures": true in .vscode/settings.json (this workspace only)
 * It never deletes anything and never touches your .env or your login.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const VERSION = '0.1.3';
const SHA256 = '04806b71c062e68b88941157e1872fa0043f4176ca2c77c7ad22a3c3820c8527';
const URL = `https://github.com/cydeo-agentic/agentic-zincbank-lab/releases/download/koozy-v${VERSION}/koozy-mentor-${VERSION}.vsix`;
const EXT_ID = 'cydeo.koozy-mentor';
const QUIET = process.argv.includes('--quiet');
const say = (msg) => { if (!QUIET) console.log(msg); };
// Students typed "Koozy: Open" and "Developer: Reload Window" into bash (exit 127) and into the chat: say where
// these commands go. `start` capitalizes the sentence.
const palette = (command, start = false) =>
  `${start ? 'Press' : 'press'} Ctrl+Shift+P (Cmd+Shift+P on Mac), type ${command}, press Enter. Do this in VS Code, not in the terminal.`;
const FIND_KOOZY = `Koozy is in the right side bar. If you don't see it, ${palette('Koozy: Open')}`;

const cacheDir = join(homedir(), '.cydeo', 'koozy');
const vsix = join(cacheDir, `koozy-mentor-${VERSION}.vsix`);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

// 1. Hide Copilot Chat in this workspace (merge, never overwrite other settings).
function hideCopilot() {
  const file = join('.vscode', 'settings.json');
  let settings = {};
  if (existsSync(file)) {
    try {
      settings = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      say('Skipped .vscode/settings.json (it is not plain JSON). Add "chat.disableAIFeatures": true yourself.');
      return;
    }
  }
  if (settings['chat.disableAIFeatures'] === true) return;
  settings['chat.disableAIFeatures'] = true;
  mkdirSync('.vscode', { recursive: true });
  writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  say('Copilot Chat hidden in this workspace (.vscode/settings.json).');
}

// 2. Get the extension file, verified.
async function download() {
  if (existsSync(vsix) && sha(readFileSync(vsix)) === SHA256) return true;
  mkdirSync(cacheDir, { recursive: true });
  try {
    const res = await fetch(URL, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (sha(buf) !== SHA256) throw new Error('checksum mismatch');
    writeFileSync(vsix, buf);
    return true;
  } catch (err) {
    console.log(`Koozy: could not download the extension (${err.message}). Check your connection and run: npm run koozy`);
    return false;
  }
}

// 3. Install with whatever VS Code CLI this Codespace has.
function serverClis() {
  const found = [];
  const roots = ['/vscode/bin', join(homedir(), '.vscode-server', 'bin'), join(homedir(), '.vscode-remote', 'bin')];
  const walk = (dir, depth) => {
    if (depth > 3 || !existsSync(dir)) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (e.name === 'code-server' && p.endsWith(join('bin', 'code-server'))) found.push(p);
    }
  };
  for (const r of roots) walk(r, 0);
  return found;
}

// A Codespace's running VS Code server loads extensions from ~/.vscode-remote/extensions. The server's own CLI
// (used when `code` is not available, e.g. over ssh) defaults to ~/.vscode-server/extensions, so point it there.
const REMOTE_EXT_DIR = join(homedir(), '.vscode-remote', 'extensions');
const dirArgs = (cli) => (cli !== 'code' && existsSync(REMOTE_EXT_DIR) ? ['--extensions-dir', REMOTE_EXT_DIR] : []);

function installed(cli) {
  const r = spawnSync(cli, [...dirArgs(cli), '--list-extensions', '--show-versions'], { encoding: 'utf8', timeout: 60_000 });
  return r.status === 0 && r.stdout.toLowerCase().includes(`${EXT_ID}@${VERSION}`);
}

function install() {
  for (const cli of ['code', ...serverClis()]) {
    if (installed(cli)) return { ok: true, already: true, cli };
    const r = spawnSync(cli, [...dirArgs(cli), '--install-extension', vsix, '--force'], { encoding: 'utf8', timeout: 120_000 });
    if (r.status === 0) return { ok: true, already: false, cli };
  }
  return { ok: false };
}

hideCopilot();
if (await download()) {
  const result = install();
  if (result.ok && result.already) {
    say(`Koozy ${VERSION} is already installed. ${FIND_KOOZY}`);
    if (QUIET) console.log('Koozy: ready in the right side bar.');
  } else if (result.ok) {
    console.log(`Koozy ${VERSION} installed. ${FIND_KOOZY}`);
    if (result.cli !== 'code') console.log(`If Koozy: Open finds nothing yet, ${palette('Developer: Reload Window')}`);
  } else {
    console.log('Koozy: VS Code\'s installer is not reachable from here. Install it by hand once:');
    console.log(`  ${palette('Extensions: Install from VSIX', true)}`);
    console.log(`  Then choose this file: ${vsix}`);
  }
}
