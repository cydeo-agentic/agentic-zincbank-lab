#!/usr/bin/env node
/**
 * Sync or verify `agents.config.ts` -> `.qwen/agents/*.md` YAML frontmatter.
 *
 * Usage:
 *   npm run agents:sync             (syncs model, tools, and maxTurns from agents.config.ts into .qwen/agents/*.md)
 *   npm run agents:sync -- --check  (read-only drift + invariant verification; exits 0 when in sync, 1 on drift)
 *
 * Preserves each agent's `name`, `description`, and full Markdown instructions verbatim.
 * Never deletes any file.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { isWriteTool } from './lib/agent-trace.mjs';

/** Dynamically load `AGENTS_CONFIG` from a TypeScript `agents.config.ts` file via TS transpilation. */
export async function loadAgentsConfig(rootDir = process.cwd()) {
  const file = join(rootDir, 'agents.config.ts');
  if (!existsSync(file)) throw new Error(`Missing ${file}`);
  const source = readFileSync(file, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const url = `data:text/javascript;base64,${Buffer.from(transpiled, 'utf8').toString('base64')}`;
  const mod = await import(url);
  const config = mod.AGENTS_CONFIG ?? mod.default;
  if (!config || typeof config !== 'object') {
    throw new Error(`agents.config.ts must export AGENTS_CONFIG`);
  }
  return config;
}

/** Parse YAML frontmatter (`name`, `description`, `model`, `tools`, `maxTurns`) and body from an agent `.md`. */
export function parseAgentMarkdown(text) {
  const match = text.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (!match) return null;
  const fm = match[1];
  const body = match[2];
  const field = (k) => fm.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1]?.trim() ?? null;
  const tools = [];
  const block = fm.match(/^tools:\s*\n((?:\s+-\s+.+\n?)+)/m)?.[1];
  if (block) {
    for (const line of block.split('\n')) {
      const m = line.match(/^\s+-\s+(.+?)\s*$/);
      if (m) tools.push(m[1].trim().replace(/^['"]|['"]$/g, ''));
    }
  } else {
    const inline = field('tools');
    if (inline) {
      tools.push(
        ...inline.replace(/^\[|\]$/g, '').split(',').map((t) => t.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean),
      );
    }
  }
  const maxTurnsRaw = field('maxTurns');
  const maxTurns = maxTurnsRaw !== null && /^\d+$/.test(maxTurnsRaw) ? Number(maxTurnsRaw) : null;
  return {
    name: field('name')?.replace(/^['"]|['"]$/g, '') ?? null,
    description: field('description') ?? '',
    model: field('model')?.replace(/^['"]|['"]$/g, '') ?? null,
    tools,
    maxTurns,
    body,
  };
}

/** Re-render an agent `.md` with synced `model`, `tools`, and `maxTurns`, preserving `name`, `description`, and body. */
export function renderAgentMarkdown(parsed, cfg) {
  const lines = [
    '---',
    `name: ${parsed.name ?? cfg.name}`,
    `description: ${parsed.description}`,
    `model: ${cfg.model}`,
    'tools:',
    ...cfg.tools.map((t) => `  - ${t}`),
    `maxTurns: ${cfg.maxTurns}`,
    '---',
  ];
  const normalizedBody = parsed.body.replace(/^\n+/, '');
  return `${lines.join('\n')}\n${normalizedBody}${normalizedBody.endsWith('\n') ? '' : '\n'}`;
}

/** Validate harness invariants and sync/check `.qwen/agents/*.md` against `agents.config.ts`. */
export async function syncAgents({ rootDir = process.cwd(), checkOnly = false } = {}) {
  const config = await loadAgentsConfig(rootDir);
  const agentsDir = join(rootDir, '.qwen', 'agents');
  const issues = [];
  const synced = [];
  const unchanged = [];

  // Invariant 1: cross-model maker-checker separation between test-case-creator and case-evaluator.
  const creator = config['test-case-creator'];
  const evaluator = config['case-evaluator'];
  if (creator && evaluator && creator.model === evaluator.model) {
    issues.push(`model invariant: case-evaluator (${evaluator.model}) must differ from test-case-creator (${creator.model})`);
  }

  for (const [key, cfg] of Object.entries(config)) {
    const name = cfg.name ?? key;
    if (!cfg.model || typeof cfg.model !== 'string') issues.push(`${name}: missing model in agents.config.ts`);
    if (!Array.isArray(cfg.tools) || !cfg.tools.length) issues.push(`${name}: tools must be a non-empty array`);
    if (!Number.isInteger(cfg.maxTurns) || cfg.maxTurns < 1) issues.push(`${name}: maxTurns must be a positive integer`);
    if (!(typeof cfg.maxBudgetUsd === 'number' && cfg.maxBudgetUsd > 0)) issues.push(`${name}: maxBudgetUsd must be > 0`);
    if (!(typeof cfg.timeoutMs === 'number' && cfg.timeoutMs > 0)) issues.push(`${name}: timeoutMs must be > 0`);
    if (!cfg.outputSchema || typeof cfg.outputSchema !== 'string') issues.push(`${name}: missing outputSchema`);

    // Invariant 2: read-only agents must never hold write/shell tools.
    if (cfg.readOnly) {
      const badTools = (cfg.tools ?? []).filter(isWriteTool);
      if (badTools.length) issues.push(`${name}: marked readOnly=true but lists write tool(s): ${badTools.join(', ')}`);
    }

    const mdPath = join(agentsDir, `${name}.md`);
    if (!existsSync(mdPath)) {
      issues.push(`${name}: missing .qwen/agents/${name}.md`);
      continue;
    }

    const raw = readFileSync(mdPath, 'utf8');
    const parsed = parseAgentMarkdown(raw);
    if (!parsed) {
      issues.push(`${name}: .qwen/agents/${name}.md is missing valid YAML frontmatter`);
      continue;
    }

    const diffs = [];
    if (parsed.model !== cfg.model) diffs.push(`model (${parsed.model} != ${cfg.model})`);
    if (JSON.stringify(parsed.tools) !== JSON.stringify(cfg.tools)) {
      diffs.push(`tools (${parsed.tools.join(', ')} != ${cfg.tools.join(', ')})`);
    }
    if (parsed.maxTurns !== cfg.maxTurns) diffs.push(`maxTurns (${parsed.maxTurns} != ${cfg.maxTurns})`);

    if (!diffs.length) {
      unchanged.push(name);
      continue;
    }

    if (checkOnly) {
      issues.push(`${name}: frontmatter out of sync with agents.config.ts -> ${diffs.join('; ')}`);
    } else {
      const next = renderAgentMarkdown(parsed, cfg);
      writeFileSync(mdPath, next);
      synced.push({ name, diffs });
    }
  }

  return { ok: issues.length === 0, total: Object.keys(config).length, synced, unchanged, issues };
}

// CLI entrypoint
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const dirIdx = args.indexOf('--dir');
  const rootDir = dirIdx >= 0 && args[dirIdx + 1] ? resolve(args[dirIdx + 1]) : process.cwd();

  try {
    const res = await syncAgents({ rootDir, checkOnly });
    console.log(`\nCYDEO Agentic QA · agents:sync${checkOnly ? ' (--check)' : ''}\n`);
    if (res.synced.length) {
      for (const s of res.synced) console.log(`SYNC  ${s.name.padEnd(28)} ${s.diffs.join('; ')}`);
    }
    for (const u of res.unchanged) console.log(`OK    ${u.padEnd(28)} in sync`);
    for (const i of res.issues) console.log(`FAIL  ${i}`);
    console.log(
      `\n${res.ok ? `All ${res.total} agent(s) synced and verified.` : `${res.issues.length} issue(s) found. Run: npm run agents:sync`}\n`,
    );
    process.exit(res.ok ? 0 : 1);
  } catch (err) {
    console.error(`agents:sync error: ${err.message}`);
    process.exit(1);
  }
}
