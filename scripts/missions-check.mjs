#!/usr/bin/env node
/**
 * Validates labs/missions.json, the Koozy mission rail (contract A1). Run: npm run missions:check [-- <file>]
 * Checks, with plain code and no network:
 *   - the schema (schema 1, family "agentic", missions M00-M08 for L00-L08, step fields and kinds)
 *   - unique step ids (M0n.Sk)
 *   - every Terminal 1 command is on the A1 allowlist: an npm script in package.json, node scripts/<x>.mjs, mkdir -p,
 *     cat of a non-sensitive file, ls, git status, git diff, cydeo login, cydeo mcp list, cydeo mcp approve <name>
 *   - no fileExists path is sensitive (.env*, ~/.cydeo) or outside the workspace
 *   - every receiptPassed lab is one check-lab.mjs grades
 *   - every npm script a body or say line names is in package.json
 *   - every command is copied verbatim, in order, from that mission's labs/L0X-*.md (content never comes from memory)
 * Exit 0 = valid, 1 = problems (one FAIL line each).
 */
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const KINDS = { run: 1, proof: 1, agent_start: 2, agent_prompt: 2, agent_command: 2, predict: null, read: null };
const DONE_KEYS = ['commandOk', 'fileExists', 'receiptPassed', 'agentStarted', 'agentExited', 'manual'];
const MISSION_IDS = ['M00', 'M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08'];

/** .env and its variants (not .env.example), anything under a .cydeo folder except the workspace contract, home dirs. */
export function sensitivePath(p) {
  const s = String(p ?? '').trim();
  if (/(^|\/)\.env(\.[^/]*)?$/.test(s) && !/(^|\/)\.env\.example$/.test(s)) return true;
  if (/(^|\/)\.cydeo(\/|$)/.test(s) && !/^(\.\/)?\.cydeo\/contract\.md$/.test(s)) return true;
  if (/^~|^\$HOME|^\/(home|root|Users)\//.test(s) || /\/proc\/[^/]+\/environ/.test(s)) return true;
  return false;
}
/** A workspace-relative path: no leading / or ~, no .. segment. */
export const workspacePath = (p) => typeof p === 'string' && p.trim() !== '' && !/^[/~$]/.test(p) && !p.split('/').includes('..');

/** null when a Terminal 1 command is on the A1 allowlist, else the reason. */
export function terminal1Problem(cmd, { scripts = {}, exists = existsSync } = {}) {
  if (typeof cmd !== 'string' || !cmd.trim()) return 'empty command';
  if (/[;&|<>`$\\\n(){}]/.test(cmd)) return 'shell operators are not allowed in a Terminal 1 command (one simple command only)';
  const t = cmd.trim().split(/\s+/);
  const args = t.slice(1);
  const sensitive = args.filter((a) => !a.startsWith('-') && sensitivePath(a));
  if (sensitive.length) return `touches a sensitive path (${sensitive.join(', ')})`;
  switch (t[0]) {
    case 'npm':
      if (t[1] === 'run' && t[2]) {
        if (!Object.hasOwn(scripts, t[2])) return `npm script "${t[2]}" is not in package.json`;
        if (t.length > 3 && t[3] !== '--') return 'arguments after npm run <script> must come after --';
        return null;
      }
      if (t[1] === 'test' && t.length === 2 && scripts.test) return null;
      return 'only npm run <script> is on the Terminal 1 allowlist';
    case 'node':
      if (!/^scripts\/[\w.-]+\.mjs$/.test(t[1] ?? '')) return 'node may run only scripts/<x>.mjs';
      return exists(t[1]) ? null : `${t[1]} does not exist`;
    case 'mkdir':
      if (t[1] !== '-p' || t.length < 3) return 'mkdir must be mkdir -p <folder>...';
      return t.slice(2).every((d) => workspacePath(d) || /^\/tmp\/[\w./-]+$/.test(d)) ? null : 'mkdir -p may create workspace or /tmp folders only';
    case 'cat':
      if (!args.length || args.some((a) => a.startsWith('-'))) return 'cat needs file arguments and no options';
      return args.every(workspacePath) ? null : 'cat may read workspace files only';
    case 'ls':
      return null;
    case 'git':
      return ['status', 'diff'].includes(t[1]) ? null : 'only git status and git diff are on the Terminal 1 allowlist';
    case 'cydeo': {
      const rest = args.join(' ');
      return rest === 'login' || rest === 'mcp list' || /^mcp approve [\w.-]+$/.test(rest) ? null : `cydeo ${rest} is not on the Terminal 1 allowlist`;
    }
    default:
      return `${t[0]} is not on the Terminal 1 allowlist`;
  }
}

const norm = (s) => String(s).replace(/\r/g, '').split('\n').map((l) => l.trim()).join('\n');
/** Sentence ends: . ! ? followed by space or the end, not in e.g. / i.e. / vs. */
const sentences = (s) => (String(s).replace(/\b(e\.g|i\.e|vs)\./gi, '$1').match(/[.!?](\s|$)/g) ?? []).length || 1;
const plain = (s) => typeof s === 'string' && s.trim() !== '' && !/`|\*\*/.test(s);

/** Every problem in a parsed missions file: ["<where>: <message>"]. */
export function missionProblems(data, ctx) {
  const out = [];
  const bad = (where, msg) => out.push(`${where}: ${msg}`);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['file: the top level must be an object'];
  if (data.schema !== 1) bad('schema', 'must be 1');
  if (data.family !== 'agentic') bad('family', 'must be "agentic"');
  if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(data.contentVersion ?? '')) bad('contentVersion', 'must look like 2026-12-13.1');
  const missions = Array.isArray(data.missions) ? data.missions : [];
  if (missions.map((m) => m?.id).join() !== MISSION_IDS.join()) bad('missions', `must be ${MISSION_IDS.join(', ')} in order`);
  const ids = new Set();
  for (const m of missions) {
    const where = m?.id ?? '(mission)';
    const lab = `L${String(m?.id ?? '').slice(1)}`;
    if (m?.lab !== lab) bad(where, `lab must be ${lab}`);
    if (!plain(m?.title) || m.title.length > 60) bad(where, 'title must be plain text, at most 60 characters');
    if (!Number.isInteger(m?.minutes) || m.minutes <= 0) bad(where, 'minutes must be a positive whole number');
    const d = m?.defense;
    if (!Array.isArray(d?.files) || !d.files.length) bad(`${where}.defense`, 'files must list the proof files');
    for (const f of d?.files ?? []) if (!workspacePath(f) || sensitivePath(f)) bad(`${where}.defense`, `file ${f} must be a non-sensitive workspace path`);
    if (!Array.isArray(d?.mutationIdeas) || !d.mutationIdeas.length || d.mutationIdeas.some((x) => !plain(x))) bad(`${where}.defense`, 'mutationIdeas must be plain-text lines');
    const sheet = ctx.sheets.get(m?.lab);
    if (sheet === undefined) bad(where, `no lab sheet labs/${m?.lab}-*.md`);
    let pos = 0;
    const steps = Array.isArray(m?.steps) ? m.steps : [];
    if (!steps.length) bad(where, 'needs steps');
    for (const s of steps) {
      const sw = s?.id ?? `${where}.(step)`;
      if (!/^M0[0-8]\.S\d{1,2}$/.test(s?.id ?? '') || !s.id.startsWith(`${m.id}.`)) bad(sw, `id must look like ${m?.id}.S1`);
      if (ids.has(s?.id)) bad(sw, 'duplicate id');
      ids.add(s?.id);
      if (!Object.hasOwn(KINDS, s?.kind)) { bad(sw, `unknown kind ${s?.kind}`); continue; }
      if (s.terminal !== KINDS[s.kind]) bad(sw, `kind ${s.kind} must be on terminal ${KINDS[s.kind] ?? 'null'}`);
      if (!plain(s.title) || s.title.length > 60) bad(sw, 'title must be plain text, at most 60 characters');
      if (!plain(s.body) || s.body.length > 320 || sentences(s.body) > 2) bad(sw, 'body must be 1-2 plain-text sentences');
      if (s.say !== undefined && (!plain(s.say) || s.say.length > 240)) bad(sw, 'say must be a short plain-text line');
      if (!plain(s.doneLabel)) bad(sw, 'doneLabel is required');
      for (const field of ['body', 'say']) {
        for (const [, script] of String(s[field] ?? '').matchAll(/\bnpm run ([\w-]+(?::[\w-]+)*)/g)) {
          if (!Object.hasOwn(ctx.scripts, script)) bad(sw, `${field} names npm run ${script}, which is not in package.json`);
        }
      }
      if (s.command !== undefined) {
        if (typeof s.command !== 'string' || !s.command.trim()) bad(sw, 'command must be text');
        else {
          if (s.terminal === 1) { const p = terminal1Problem(s.command, ctx); if (p) bad(sw, p); }
          if (s.kind === 'agent_start' && (!/^cydeo(\s+--[a-z-]+(\s+[a-z-]+)?)*$/.test(s.command) || /--yolo|\s-y\b/.test(s.command))) bad(sw, 'agent_start must be cydeo with flags (never --yolo)');
          if (s.kind === 'agent_command' && !/^\/[a-z]+$/.test(s.command)) bad(sw, 'agent_command must be a slash command such as /quit');
          if (sheet !== undefined) {
            const at = sheet.indexOf(norm(s.command), pos);
            if (at === -1) bad(sw, sheet.includes(norm(s.command)) ? `command is out of order with labs/${m.lab} (sheet order)` : `command not found in labs/${m.lab}-*.md (copy it verbatim)`);
            else pos = at + 1;
          }
        }
      }
      if (s.kind === 'proof' && !new RegExp(`^npm run check:lab -- ${m.lab}( --core)?$`).test(s.command ?? '')) bad(sw, `a proof step runs npm run check:lab -- ${m.lab}`);
      const done = s.done && typeof s.done === 'object' ? s.done : {};
      const keys = Object.keys(done).filter((k) => k !== 'core');
      if (keys.length !== 1 || !DONE_KEYS.includes(keys[0])) { bad(sw, `done must be exactly one of ${DONE_KEYS.join(', ')}`); continue; }
      const [k] = keys;
      if (k === 'commandOk' && (s.terminal !== 1 || done.commandOk !== s.command)) bad(sw, 'commandOk must equal this Terminal 1 step\'s command');
      if (k === 'fileExists' && (!workspacePath(done.fileExists) || sensitivePath(done.fileExists))) bad(sw, `fileExists ${done.fileExists} must be a non-sensitive workspace path (never .env*, never ~/.cydeo)`);
      if (k === 'receiptPassed') {
        if (!ctx.graded.has(done.receiptPassed)) bad(sw, `receiptPassed ${done.receiptPassed} is not a lab check-lab.mjs grades`);
        else if (done.receiptPassed !== m.lab) bad(sw, `receiptPassed must be this mission's lab ${m.lab}`);
        if (done.core !== undefined && typeof done.core !== 'boolean') bad(sw, 'core must be true or false');
      }
      if (['agentStarted', 'agentExited', 'manual'].includes(k) && done[k] !== true) bad(sw, `${k} must be true`);
      if (done.core !== undefined && k !== 'receiptPassed') bad(sw, 'core belongs to receiptPassed only');
    }
  }
  return out;
}

/** Repository facts the rules need, read from the current folder. */
export function repoContext(root = '.') {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const checkLab = readFileSync(join(root, 'scripts', 'check-lab.mjs'), 'utf8');
  const labsObj = checkLab.match(/const LABS = \{([^}]*)\}/)?.[1] ?? '';
  const graded = new Set([...labsObj.matchAll(/\b(L\d\d):/g)].map((x) => x[1]));
  const sheets = new Map();
  const labsDir = join(root, 'labs');
  for (const f of existsSync(labsDir) ? readdirSync(labsDir) : []) {
    const m = f.match(/^(L\d\d)-.*\.md$/);
    if (!m) continue;
    // A student's own notes in a sheet are kept by npm run update; the lab's newest version is then beside it.
    const newest = join(labsDir, `${f}.update`);
    sheets.set(m[1], norm(readFileSync(existsSync(newest) ? newest : join(labsDir, f), 'utf8')));
  }
  return { scripts: pkg.scripts ?? {}, graded, sheets, exists: (p) => existsSync(join(root, p)) };
}

// realpathSync: a lab folder reached through a link (macOS temp folders) must not skip the check and look like a pass.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const file = process.argv.slice(2).find((a) => !a.startsWith('-')) ?? 'labs/missions.json';
  const fail = (lines) => { for (const l of lines) console.log(`FAIL  ${l}`); console.log(`\nmissions:check: ${lines.length} problem(s) in ${file}\n`); process.exit(1); };
  if (!existsSync(file)) fail([`${file}: not found`]);
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch (err) { fail([`${file}: not valid JSON (${err.message})`]); }
  const problems = missionProblems(data, repoContext('.'));
  if (problems.length) fail(problems);
  const count = data.missions.reduce((n, m) => n + m.steps.length, 0);
  console.log(`missions:check OK: ${data.missions.length} missions, ${count} steps (${file})`);
}
