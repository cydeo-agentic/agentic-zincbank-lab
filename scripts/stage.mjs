#!/usr/bin/env node
/**
 * Progressive 3-Stage Lab Repo Engine (`tier-1-starter` -> `tier-2-harness` -> `tier-3-enterprise`).
 *
 * Strictly additive and non-destructive: NEVER deletes files and NEVER overwrites student edits
 * to `fixtures.ts`, `hooks/guard.sh`, `AGENTS.md`, `pages/*`, `mcp/evidence/*`, or `.qwen/settings.json`.
 *
 * Usage:
 *   npm run stage -- status [--dir <dir>]
 *   npm run stage -- init tier1 [--dir <destDir>] [--link-node-modules]
 *   npm run stage -- unlock tier2 [--dir <destDir>]
 *   npm run stage -- unlock tier3 [--dir <destDir>]
 *   npm run stage -- add <name> [--dir <destDir>]      (one starter file that a lesson asks for, e.g. prove-a-defect)
 */
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const TEMPLATE_ROOT = resolve(import.meta.dirname, '..');
const MANIFEST_REL = join('.cydeo', 'stages', 'manifest.json');
const STAGE_FILE_REL = join('.cydeo', 'stage.json');
const PAYLOAD_REL = join('.cydeo', 'stages', 'payloads.json');

const readJson = (p) => {
  try { return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; } catch { return null; }
};

function loadManifest(dir) {
  return readJson(join(dir, MANIFEST_REL)) ?? readJson(join(TEMPLATE_ROOT, MANIFEST_REL));
}

/**
 * Non-destructively merge `incoming` `.qwen/settings.json` into `existing`.
 * Matches `scripts/lab-update.mjs`: appends only missing `permissions.allow`/`deny` entries,
 * merges `memory` keys, and NEVER deletes or overwrites student `allow`/`deny`/`hooks`/`mcpServers`.
 */
export function mergeQwenSettings(existing, incoming) {
  const merged = existing && typeof existing === 'object' ? structuredClone(existing) : {};
  merged.permissions = merged.permissions && typeof merged.permissions === 'object' ? merged.permissions : {};
  const added = [];

  for (const kind of ['allow', 'deny']) {
    const incomingList = incoming?.permissions?.[kind] ?? [];
    if (!incomingList.length && !Array.isArray(merged.permissions[kind])) continue;
    merged.permissions[kind] = Array.isArray(merged.permissions[kind]) ? [...merged.permissions[kind]] : [];
    for (const rule of incomingList) {
      if (!merged.permissions[kind].includes(rule)) {
        merged.permissions[kind].push(rule);
        added.push(`${kind}: ${rule}`);
      }
    }
  }

  for (const [key, value] of Object.entries(incoming?.memory ?? {})) {
    merged.memory = merged.memory && typeof merged.memory === 'object' ? merged.memory : {};
    if (merged.memory[key] === undefined) {
      merged.memory[key] = value;
      added.push(`memory.${key}: ${value}`);
    }
  }

  if (merged.$version === undefined && incoming?.$version !== undefined) {
    merged.$version = incoming.$version;
  }

  return { merged, added };
}

/** Non-destructively update `.vscode/settings.json` preserving `chat.disableAIFeatures` and user settings. */
export function applyVsCodeStageExclude(dir, filesExclude) {
  const path = join(dir, '.vscode', 'settings.json');
  const existing = readJson(path) ?? {};
  const next = {
    ...existing,
    'chat.disableAIFeatures': existing['chat.disableAIFeatures'] ?? true,
    'files.exclude': {
      ...(existing['files.exclude'] ?? {}),
      ...filesExclude,
    },
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n');
  return next;
}

/** Add missing npm scripts to `package.json` without overwriting existing/student scripts. */
export function mergePackageScripts(dir, scriptsToAdd, { replaceAll = false } = {}) {
  const path = join(dir, 'package.json');
  const pkg = readJson(path);
  if (!pkg) throw new Error(`Missing package.json in ${dir}`);
  const added = [];
  if (replaceAll) {
    pkg.scripts = { ...scriptsToAdd };
    added.push(...Object.keys(scriptsToAdd));
  } else {
    pkg.scripts = pkg.scripts ?? {};
    for (const [name, cmd] of Object.entries(scriptsToAdd)) {
      if (pkg.scripts[name] === undefined) {
        pkg.scripts[name] = cmd;
        added.push(name);
      }
    }
  }
  writeFileSync(path, JSON.stringify(pkg, null, 2) + '\n');
  return added;
}

/** Detect current stage from `.cydeo/stage.json` (or infer from repo files when absent). */
export function getStageStatus(dir = process.cwd()) {
  const state = readJson(join(dir, STAGE_FILE_REL));
  if (state?.stage) return state;
  const hasAgents = existsSync(join(dir, 'agents.config.ts'))
    || (existsSync(join(dir, '.qwen', 'agents')) && readdirSync(join(dir, '.qwen', 'agents')).filter((f) => f.endsWith('.md')).length >= 9);
  const hasTier2 = existsSync(join(dir, 'pages', 'TransferPage.ts')) || existsSync(join(dir, 'AGENTS.md'));
  const inferred = hasAgents ? 'tier-3-enterprise' : hasTier2 ? 'tier-2-harness' : 'tier-1-starter';
  return { stage: inferred, inferred: true };
}

function recordStageState(dir, stageName) {
  const path = join(dir, STAGE_FILE_REL);
  const prev = readJson(path) ?? { history: [] };
  const now = new Date().toISOString();
  const next = {
    stage: stageName,
    updatedAt: now,
    history: [...(Array.isArray(prev.history) ? prev.history : []), { stage: stageName, at: now }],
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n');
  return next;
}

/** Snapshot Tier 2 & Tier 3 files from `sourceRoot` so a materialized Tier 1 repo unlocks offline. */
function buildOfflinePayloads(manifest, sourceRoot) {
  const files = {};
  const executables = [];

  const capture = (relPath, isExec = false) => {
    const abs = join(sourceRoot, relPath);
    if (!existsSync(abs)) return;
    files[relPath] = readFileSync(abs, 'utf8');
    if (isExec) executables.push(relPath);
  };

  for (const item of manifest.stages['tier-2-harness'].files ?? []) {
    capture(item.source, Boolean(item.executable));
  }
  capture('.cydeo/stages/tier2/qwen-settings.tier2.json');
  for (const item of Object.values(manifest.stages['tier-2-harness'].addOns ?? {})) capture(item.source);

  for (const item of manifest.stages['tier-3-enterprise'].files ?? []) {
    capture(item.source, Boolean(item.executable));
  }
  for (const relDir of manifest.stages['tier-3-enterprise'].dirs ?? []) {
    const absDir = join(sourceRoot, relDir);
    if (!existsSync(absDir)) continue;
    for (const entry of readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isFile()) capture(join(relDir, entry.name).replace(/\\/g, '/'));
    }
  }
  capture('.qwen/settings.json');

  return { generatedAt: new Date().toISOString(), files, executables: [...new Set(executables)] };
}

/** Read a template file from offline `payloads.json`, target `.cydeo/stages/`, or `sourceRoot`. */
function readTemplateContent(relPath, { dir, payloads, sourceRoot }) {
  const norm = relPath.replace(/\\/g, '/');
  if (payloads?.files && typeof payloads.files[norm] === 'string') return payloads.files[norm];
  const local = join(dir, norm);
  if (existsSync(local)) return readFileSync(local, 'utf8');
  const fromSrc = join(sourceRoot, norm);
  if (existsSync(fromSrc)) return readFileSync(fromSrc, 'utf8');
  return null;
}

/** Write file ONLY if it does not already exist (never overwrites student work). */
function writeIfMissing(destPath, content, { executable = false } = {}) {
  if (existsSync(destPath)) return false;
  mkdirSync(dirname(destPath), { recursive: true });
  writeFileSync(destPath, content);
  if (executable) chmodSync(destPath, 0o755);
  return true;
}

/** Materialize or configure a clean `tier-1-starter` workspace. */
export function initTier1({ dir = process.cwd(), sourceRoot = TEMPLATE_ROOT, linkNodeModules = false } = {}) {
  const targetDir = resolve(dir);
  const srcRoot = resolve(sourceRoot);
  const manifest = loadManifest(srcRoot);
  const t1 = manifest.stages['tier-1-starter'];
  const copyingOut = targetDir !== srcRoot;

  mkdirSync(targetDir, { recursive: true });

  if (copyingOut) {
    // Copy ONLY Tier 1 visible items + hidden disk runtime files (0 agents, 0 cases, 0 .husky traps).
    // `{ dest, source }` gives the student another file than the template's own (a beginner README, a one-page contract).
    // A student repo has no `source`, so a copy made from one falls back to the file at `dest`.
    for (const item of t1.includeFiles) {
      const { dest, source } = typeof item === 'string' ? { dest: item, source: item } : item;
      const from = [source, dest].map((rel) => join(srcRoot, rel)).find((file) => existsSync(file));
      const to = join(targetDir, dest);
      if (!from || existsSync(to)) continue;
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
    for (const relDir of t1.includeDirs) {
      const from = join(srcRoot, relDir);
      const to = join(targetDir, relDir);
      if (!existsSync(from)) continue;
      cpSync(from, to, { recursive: true, force: false });
    }
    // Copy stage manifests + Tier 2 starter templates
    for (const stageAsset of [
      '.cydeo/stages/manifest.json',
      '.cydeo/stages/tier2/AGENTS.starter.md',
      '.cydeo/stages/tier2/qwen-settings.tier2.json',
    ]) {
      const from = join(srcRoot, stageAsset);
      const to = join(targetDir, stageAsset);
      if (existsSync(from) && !existsSync(to)) {
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(from, to);
      }
    }
    // Copy package.json base metadata and set ONLY Tier 1 scripts
    const srcPkg = readJson(join(srcRoot, 'package.json'));
    const t1Pkg = { ...srcPkg, scripts: { ...t1.scripts } };
    writeFileSync(join(targetDir, 'package.json'), JSON.stringify(t1Pkg, null, 2) + '\n');

    // Bundle Tier 2 & Tier 3 payloads inside hidden `.cydeo/stages/payloads.json` for standalone offline unlocks
    const payloads = buildOfflinePayloads(manifest, srcRoot);
    writeFileSync(join(targetDir, PAYLOAD_REL), JSON.stringify(payloads, null, 2) + '\n');

    if (linkNodeModules && existsSync(join(srcRoot, 'node_modules')) && !existsSync(join(targetDir, 'node_modules'))) {
      symlinkSync(join(srcRoot, 'node_modules'), join(targetDir, 'node_modules'), 'dir');
    }
  } else {
    // Configuring in-place: strictly non-destructive (never deletes existing Tier 2/3 files on disk).
    mergePackageScripts(targetDir, t1.scripts, { replaceAll: false });
  }

  applyVsCodeStageExclude(targetDir, t1.filesExclude);
  const state = recordStageState(targetDir, 'tier-1-starter');
  return {
    stage: state.stage,
    dir: targetDir,
    copiedOut: copyingOut,
    visibleExplorerItems: t1.visibleExplorerItems,
    scripts: Object.keys(t1.scripts),
  };
}

/** Non-destructively unlock `tier-2-harness` in `dir`. Never overwrites student edits. */
export function unlockTier2({ dir = process.cwd(), sourceRoot = TEMPLATE_ROOT } = {}) {
  const targetDir = resolve(dir);
  const srcRoot = resolve(sourceRoot);
  const manifest = loadManifest(targetDir);
  const t2 = manifest.stages['tier-2-harness'];
  const payloads = readJson(join(targetDir, PAYLOAD_REL));

  const created = [];
  const preserved = [];

  // 1. Install Tier 2 files ONLY IF MISSING
  for (const item of t2.files ?? []) {
    const destPath = join(targetDir, item.dest);
    if (existsSync(destPath)) {
      preserved.push(item.dest);
      continue;
    }
    const content = readTemplateContent(item.source, { dir: targetDir, payloads, sourceRoot: srcRoot });
    if (content !== null && writeIfMissing(destPath, content, { executable: Boolean(item.executable) })) {
      created.push(item.dest);
    }
  }

  // 2. Ensure QWEN.md -> AGENTS.md symlink ONLY IF MISSING
  for (const link of t2.symlinks ?? []) {
    const destPath = join(targetDir, link.dest);
    let already;
    try { lstatSync(destPath); already = true; } catch { already = false; }
    if (!already && existsSync(join(targetDir, link.target))) {
      symlinkSync(link.target, destPath);
      created.push(link.dest);
    }
  }

  // 3. Non-destructively merge minimal 10-rule Tier 2 `.qwen/settings.json`
  const settingsPath = join(targetDir, '.qwen', 'settings.json');
  const existingSettings = readJson(settingsPath) ?? {};
  const tier2SettingsRaw = readTemplateContent('.cydeo/stages/tier2/qwen-settings.tier2.json', { dir: targetDir, payloads, sourceRoot: srcRoot });
  const tier2Settings = tier2SettingsRaw ? JSON.parse(tier2SettingsRaw) : {};
  const { merged, added: settingsAdded } = mergeQwenSettings(existingSettings, tier2Settings);
  mkdirSync(dirname(settingsPath), { recursive: true });
  writeFileSync(settingsPath, JSON.stringify(merged, null, 2) + '\n');

  // 4. Unhide fixtures.ts & Tier 2 files in `.vscode/settings.json`
  applyVsCodeStageExclude(targetDir, t2.filesExclude);

  // 5. Unlock Tier 2 scripts in `package.json`
  const scriptsAdded = mergePackageScripts(targetDir, t2.scripts, { replaceAll: false });

  // 6. Persist stage state
  const state = recordStageState(targetDir, 'tier-2-harness');
  return { stage: state.stage, dir: targetDir, created, preserved, scriptsAdded, settingsAdded };
}

/**
 * Copy one starter file that a lesson asks for (manifest `addOns`). It stays out of the unlock because the lesson first
 * works without it (T2-16 compares the agent before and after the skill). Never overwrites.
 */
export function addStarter({ name, dir = process.cwd(), sourceRoot = TEMPLATE_ROOT } = {}) {
  const targetDir = resolve(dir);
  const item = loadManifest(targetDir).stages['tier-2-harness'].addOns?.[name];
  if (!item) return null;
  const payloads = readJson(join(targetDir, PAYLOAD_REL));
  const content = readTemplateContent(item.source, { dir: targetDir, payloads, sourceRoot: resolve(sourceRoot) });
  if (content === null) throw new Error(`Missing starter file ${item.source}`);
  return { dest: item.dest, created: writeIfMissing(join(targetDir, item.dest), content) };
}

/** Non-destructively unlock `tier-3-enterprise` in `dir`. Never overwrites student edits. */
export function unlockTier3({ dir = process.cwd(), sourceRoot = TEMPLATE_ROOT } = {}) {
  const targetDir = resolve(dir);
  const srcRoot = resolve(sourceRoot);
  const manifest = loadManifest(targetDir);
  const t3 = manifest.stages['tier-3-enterprise'];
  const payloads = readJson(join(targetDir, PAYLOAD_REL));

  // Ensure Tier 2 prerequisites exist first (still non-destructive!)
  const t2Out = unlockTier2({ dir: targetDir, sourceRoot: srcRoot });

  const created = [...t2Out.created];
  const preserved = [...t2Out.preserved];

  // 1. Install Tier 3 individual files ONLY IF MISSING
  for (const item of t3.files ?? []) {
    const destPath = join(targetDir, item.dest);
    if (existsSync(destPath)) {
      preserved.push(item.dest);
      continue;
    }
    const content = readTemplateContent(item.source, { dir: targetDir, payloads, sourceRoot: srcRoot });
    if (content !== null && writeIfMissing(destPath, content, { executable: Boolean(item.executable) })) {
      created.push(item.dest);
    }
  }

  // 2. Install Tier 3 directories (`.qwen/agents/*.md`, `cases/*.json`) ONLY IF MISSING
  for (const relDir of t3.dirs ?? []) {
    const normPrefix = `${relDir.replace(/\\/g, '/')}/`;
    const entries = new Set();
    if (payloads?.files) {
      for (const k of Object.keys(payloads.files)) {
        if (k.startsWith(normPrefix)) entries.add(k);
      }
    }
    const srcDir = join(srcRoot, relDir);
    if (existsSync(srcDir)) {
      for (const e of readdirSync(srcDir, { withFileTypes: true })) {
        if (e.isFile()) entries.add(`${normPrefix}${e.name}`);
      }
    }
    for (const relPath of [...entries].sort()) {
      const destPath = join(targetDir, relPath);
      if (existsSync(destPath)) {
        preserved.push(relPath);
        continue;
      }
      const content = readTemplateContent(relPath, { dir: targetDir, payloads, sourceRoot: srcRoot });
      if (content !== null && writeIfMissing(destPath, content)) {
        created.push(relPath);
      }
    }
  }

  mkdirSync(join(targetDir, 'pipeline'), { recursive: true });

  // 3. Non-destructively MERGE Tier 3 `.qwen/settings.json` allow/deny into existing settings
  const settingsPath = join(targetDir, '.qwen', 'settings.json');
  const existingSettings = readJson(settingsPath) ?? {};
  const tier3SettingsRaw = readTemplateContent('.qwen/settings.json', { dir: targetDir, payloads, sourceRoot: srcRoot });
  const tier3Settings = tier3SettingsRaw ? JSON.parse(tier3SettingsRaw) : {};
  const { merged, added: settingsAdded } = mergeQwenSettings(existingSettings, tier3Settings);
  mkdirSync(dirname(settingsPath), { recursive: true });
  writeFileSync(settingsPath, JSON.stringify(merged, null, 2) + '\n');

  // 4. Unhide Tier 3 workspace items in `.vscode/settings.json`
  applyVsCodeStageExclude(targetDir, t3.filesExclude);

  // 5. Unlock Tier 3 scripts in `package.json`
  const scriptsAdded = [...t2Out.scriptsAdded, ...mergePackageScripts(targetDir, t3.scripts, { replaceAll: false })];

  // 6. Persist stage state
  const state = recordStageState(targetDir, 'tier-3-enterprise');
  return {
    stage: state.stage,
    dir: targetDir,
    created,
    preserved,
    scriptsAdded,
    settingsAdded: [...t2Out.settingsAdded, ...settingsAdded],
  };
}

// CLI entrypoint
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const args = process.argv.slice(2);
  const flagValue = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] ? args[i + 1] : null;
  };
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dir' || args[i] === '--source') { i++; continue; }
    if (args[i].startsWith('--')) continue;
    positional.push(args[i]);
  }
  const cmd = (positional[0] ?? 'status').toLowerCase();
  const target = (positional[1] ?? '').toLowerCase();
  const dir = resolve(flagValue('dir') ?? process.cwd());
  const sourceRoot = resolve(flagValue('source') ?? TEMPLATE_ROOT);
  const linkNodeModules = args.includes('--link-node-modules');

  if (cmd === 'status') {
    const st = getStageStatus(dir);
    const manifest = loadManifest(dir);
    const info = manifest?.stages?.[st.stage];
    console.log(`\nCYDEO Agentic QA · Repo Stage Status`);
    console.log(`  Directory : ${dir}`);
    console.log(`  Stage     : ${st.stage}${st.inferred ? ' (inferred)' : ''}`);
    if (info?.label) console.log(`  Track     : ${info.label}`);
    if (st.stage === 'tier-1-starter') console.log('  Next      : Pass `npm run check:tier1`, then run `npm run stage -- unlock tier2`');
    else if (st.stage === 'tier-2-harness') console.log('  Next      : Pass `npm run check:tier2`, then run `npm run stage -- unlock tier3`');
    else console.log('  Next      : All 3 progressive stages are unlocked.');
    console.log();
    process.exit(0);
  }

  if (cmd === 'init' && (target === 'tier1' || target === 'tier-1-starter')) {
    const out = initTier1({ dir, sourceRoot, linkNodeModules });
    console.log(`\nInitialized ${out.stage} in ${out.dir}`);
    console.log(`  Visible Explorer items (${out.visibleExplorerItems.length}): ${out.visibleExplorerItems.join(', ')}`);
    console.log(`  Tier 1 scripts (${out.scripts.length}): ${out.scripts.join(', ')}\n`);
    process.exit(0);
  }

  if (cmd === 'unlock' && (target === 'tier2' || target === 'tier-2-harness')) {
    const out = unlockTier2({ dir, sourceRoot });
    const tour = loadManifest(dir).stages[out.stage].tour ?? [];
    console.log(`\nUnlocked ${out.stage}. Nothing you wrote was changed.\n`);
    console.log('New in your file list (30 seconds, nothing to learn yet):');
    for (const [name, what] of tour) console.log(`  ${name.padEnd(18)}${what}`);
    console.log('\nEach lesson uses one of them and tells you which.\n');
    process.exit(0);
  }

  if (cmd === 'add' && target) {
    const out = addStarter({ name: target, dir, sourceRoot });
    if (out) {
      console.log(out.created ? `\nAdded ${out.dest}\n` : `\n${out.dest} is already there, so nothing was changed.\n`);
      process.exit(0);
    }
    console.log(`\nThere is no starter called "${target}".`);
  }

  if (cmd === 'unlock' && (target === 'tier3' || target === 'tier-3-enterprise')) {
    const out = unlockTier3({ dir, sourceRoot });
    const fmt = (arr) => (!arr.length ? 'none' : arr.length > 10 ? `${arr.slice(0, 10).join(', ')} (+${arr.length - 10} more)` : arr.join(', '));
    console.log(`\nUnlocked ${out.stage} in ${out.dir}`);
    console.log(`  Created (${out.created.length})   : ${fmt(out.created)}`);
    console.log(`  Preserved (${out.preserved.length}) : ${fmt(out.preserved)}`);
    console.log(`  Scripts added  : ${out.scriptsAdded.join(', ') || 'none'}`);
    console.log(`  Settings merged: ${out.settingsAdded.length} new rule(s)\n`);
    process.exit(0);
  }

  console.log('Usage:');
  console.log('  npm run stage -- status [--dir <dir>]');
  console.log('  npm run stage -- init tier1 [--dir <destDir>] [--link-node-modules]');
  console.log('  npm run stage -- unlock tier2 [--dir <destDir>]');
  console.log('  npm run stage -- unlock tier3 [--dir <destDir>]');
  console.log('  npm run stage -- add prove-a-defect [--dir <destDir>]');
  process.exit(2);
}
