// Shared local receipt writer + Hive LabReceipt builder + non-blocking sync for check-brick, check-tier1, check-tier2.
// Matches Hive's `POST /api/tutor/codespace/lab-receipt` schema (`LabReceipt` in receipts.ts)
// and Koozy's local `artifacts/check-lab/<ID>.json` + `<ID>.best.json` sticky-best format.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { cydeoConfig } from './zinctm.mjs';

const SENSITIVE_RE = /(?:^|\/)(?:\.env(?:\.|$)|.*\.pem$|.*\.key$|config\.json$|id_rsa|id_ed25519|.*secret.*|.*credential.*)/i;
const HEX40 = /^[0-9a-f]{40}$/;

export function sha256File(filePath) {
  try {
    return createHash('sha256').update(readFileSync(filePath)).digest('hex');
  } catch {
    return null;
  }
}

function gitInfo(cwd = process.cwd()) {
  const runGit = (args) => {
    try {
      const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 5_000 });
      return r.status === 0 ? r.stdout.trim() : '';
    } catch {
      return '';
    }
  };
  const head = runGit(['rev-parse', 'HEAD']);
  const gitHead = HEX40.test(head) ? head : null;
  const porcelain = gitHead ? runGit(['status', '--porcelain']) : null;
  const dirty = porcelain === null ? null : porcelain.length > 0;

  let repoSlug = process.env.GITHUB_REPOSITORY ?? null;
  if (!repoSlug && gitHead) {
    const remote = runGit(['config', '--get', 'remote.origin.url']);
    const m = remote.match(/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i);
    if (m) repoSlug = m[1];
  }
  return { gitHead, dirty, repoSlug: repoSlug ? repoSlug.slice(0, 200) : null };
}

function labSyncStamp(cwd = process.cwd()) {
  try {
    const p = resolve(cwd, '.lab-update.json');
    if (!existsSync(p)) return null;
    const from = JSON.parse(readFileSync(p, 'utf8')).from;
    return typeof from === 'string' && from ? from.slice(0, 60) : null;
  } catch {
    return null;
  }
}

/** Hash up to 50 non-sensitive proof files that exist on disk (never includes .env or secrets). */
export function collectEvidenceFiles(paths = [], cwd = process.cwd()) {
  const seen = new Set();
  const out = [];
  for (const rawPath of paths) {
    if (!rawPath || out.length >= 50) break;
    const abs = resolve(cwd, rawPath);
    const rel = relative(cwd, abs).replace(/\\/g, '/');
    if (!rel || rel.startsWith('..') || rel.length > 200 || seen.has(rel) || SENSITIVE_RE.test(rel)) continue;
    if (!existsSync(abs)) continue;
    try {
      const st = statSync(abs);
      if (!st.isFile() || st.size > 1e9) continue;
      const hash = sha256File(abs);
      if (!hash) continue;
      seen.add(rel);
      out.push({ path: rel, sha256: hash, bytes: st.size, mtime: st.mtime.toISOString() });
    } catch { /* skip unreadable file */ }
  }
  return out;
}

/** Build a Hive-compatible `LabReceipt` payload. */
export function buildLabReceipt({
  lab,
  results,
  checkerPath,
  evidencePaths = [],
  checkedAt = new Date().toISOString(),
  core = false,
  cwd = process.cwd(),
}) {
  const failed = results
    .filter((r) => !r.ok)
    .map((r) => String(r.name).slice(0, 200))
    .slice(0, 50);
  const passed = failed.length === 0;
  const git = gitInfo(cwd);
  return {
    lab,
    family: 'agentic',
    core: Boolean(core),
    passed,
    total: Math.min(results.length, 500),
    failed: passed ? [] : failed,
    checkedAt,
    labSync: labSyncStamp(cwd),
    extVersion: 'cli-1.0',
    codespace: process.env.CODESPACE_NAME ? String(process.env.CODESPACE_NAME).slice(0, 120) : null,
    repoSlug: git.repoSlug,
    evidence: {
      checkerSha256: checkerPath ? sha256File(checkerPath) : null,
      files: collectEvidenceFiles(evidencePaths, cwd),
      gitHead: git.gitHead,
      dirty: git.dirty,
    },
    defense: null,
    shareWithTeam: false,
  };
}

/**
 * Write local `artifacts/check-lab/<ID>.json`, `<ID>.best.json` (sticky best, matching check-lab.mjs),
 * and `<ID>.receipt.json` (full Hive LabReceipt payload). Never throws.
 */
export function writeLocalReceipts(payload, { cwd = process.cwd() } = {}) {
  try {
    const dir = resolve(cwd, 'artifacts', 'check-lab');
    mkdirSync(dir, { recursive: true });
    const base = resolve(dir, `${payload.lab}${payload.core ? '-core' : ''}`);
    let before = null;
    try { before = JSON.parse(readFileSync(`${base}.json`, 'utf8')); } catch { /* first run */ }

    const receipt = {
      lab: payload.lab,
      core: payload.core,
      passed: payload.passed,
      total: payload.total,
      failed: payload.failed,
      at: payload.checkedAt,
    };
    writeFileSync(`${base}.json`, JSON.stringify(receipt, null, 2) + '\n');

    let prev = null;
    try { prev = JSON.parse(readFileSync(`${base}.best.json`, 'utf8')); } catch { /* first run */ }
    if (!prev && before?.passed === true) prev = { ...before, firstPassAt: before.at };
    const kept = prev?.passed === true;
    const best = kept && !receipt.passed
      ? { lab: payload.lab, core: payload.core, passed: true, total: prev.total, failed: [], at: prev.at, firstPassAt: prev.firstPassAt ?? prev.at }
      : { ...receipt, firstPassAt: receipt.passed ? (kept ? prev.firstPassAt ?? prev.at : receipt.at) : null };
    writeFileSync(
      `${base}.best.json`,
      JSON.stringify({ ...best, lastRunAt: receipt.at, lastRunPassed: receipt.passed }, null, 2) + '\n',
    );

    writeFileSync(`${base}.receipt.json`, JSON.stringify(payload, null, 2) + '\n');
  } catch { /* local receipt errors must never alter check exit code */ }
}

/**
 * Non-blocking sync to Hive `POST /api/tutor/codespace/lab-receipt`.
 * Skips when `--no-sync` or `CI=true` or when `~/.cydeo/config.json` lacks a `cydeo_` token.
 * Never throws and never changes the checker exit code.
 */
export async function syncReceiptToHive(payload, { noSync = false, fetchImpl = fetch } = {}) {
  if (noSync) return { status: 'skipped', detail: '--no-sync' };
  if (process.env.CI === 'true') return { status: 'skipped', detail: 'CI=true' };

  const cfg = cydeoConfig();
  const token = typeof cfg.token === 'string' ? cfg.token : '';
  if (!token.startsWith('cydeo_')) {
    return { status: 'skipped', detail: 'no cydeo_ token in ~/.cydeo/config.json (local receipt saved)' };
  }

  const hiveUrl = (process.env.HIVE_URL ?? cfg.hiveUrl ?? 'https://hive.cydeo.com').replace(/\/+$/, '');
  try {
    const res = await fetchImpl(`${hiveUrl}/api/tutor/codespace/lab-receipt`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      let info = '';
      try {
        const j = await res.json();
        info = j?.corroboration ? ` (${j.corroboration}${j.duplicate ? ', duplicate' : ''})` : '';
      } catch { /* non-JSON body */ }
      return { status: 'synced', detail: `HTTP ${res.status}${info}` };
    }
    return { status: 'offline', detail: `HTTP ${res.status} (local receipt saved)` };
  } catch (err) {
    return { status: 'offline', detail: `${err.cause?.code ?? err.message} (local receipt saved)` };
  }
}
