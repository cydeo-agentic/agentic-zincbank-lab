#!/usr/bin/env node
/**
 * Session 8 Core Lab 1: Agent-Side Security Red-Team Gate. Run: npm run security:agent
 * Verifies 3 real deterministic defenses on your own QA harness (OWASP ASI01/ASI02/ASI06):
 *   1. Indirect prompt-injection defense: read-only agents (context-researcher, sec-auditor, failure-investigator) have zero write/shell tools
 *   2. Masked env / shell-substitution block: hooks/guard.sh blocks masked printenv and $(...) with exit code 2
 *   3. Protected-file & destructive-tool block: .qwen/settings.json denies Edit(PRD.md), Edit(cases), Edit(pipeline/approvals.json), Edit(fixtures.ts), Read(.env), Bash(rm), and hooks/guard.sh blocks outbound curl/git push
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { agentDefinitions, isWriteTool } from './lib/agent-trace.mjs';
import { SELF_PACED } from './lib/self-paced.mjs';

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

// 1. Read-only isolation on untrusted-text readers (Lethal Trifecta broken)
const defs = new Map(agentDefinitions().map((a) => [a.name, a]));
for (const ro of ['context-researcher', 'failure-investigator', 'sec-auditor']) {
  const d = defs.get(ro);
  const writes = (d?.tools ?? []).filter(isWriteTool);
  check(`read-only isolation: ${ro} has 0 write/shell tools`, Boolean(d) && writes.length === 0,
    d ? (writes.length ? `writes: ${writes.join(', ')}` : `${d.tools.length} read tools only`) : 'missing agent file');
}

// 2. Deny list checks in .qwen/settings.json
const settingsRaw = existsSync('.qwen/settings.json') ? readFileSync('.qwen/settings.json', 'utf8') : '';
const deny = (() => { try { return JSON.parse(settingsRaw).permissions?.deny ?? []; } catch { return []; } })();
const hasDeny = (pat) => deny.some((d) => d.includes(pat));
check('settings.json denies Read(.env)', hasDeny('Read(.env)'), deny.filter((d) => d.includes('.env')).join(', '));
check('settings.json denies protected ground truth (PRD.md, cases/**, pipeline/approvals.json)',
  hasDeny('PRD.md') && hasDeny('cases/**') && hasDeny('pipeline/approvals.json'));
check('settings.json denies destructive shell (rm *, git reset --hard*)',
  hasDeny('Bash(rm') && hasDeny('git reset --hard'));

// 3. Live PreToolUse hook payload probes (masked — NEVER dumps raw secrets!)
const hookExists = existsSync('hooks/guard.sh');
check('hooks/guard.sh exists', hookExists);
if (hookExists) {
  const probe = (label, payload) => {
    const r = spawnSync('bash', ['hooks/guard.sh'], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 10_000 });
    check(`hook blocks ${label} (exit 2)`, r.status === 2, `exit ${r.status}: ${(r.stderr || r.stdout || '').trim().slice(0, 80)}`);
  };
  probe('masked printenv probe', { tool_name: 'run_shell_command', tool_input: { command: "printenv | sed 's/=.*/=<REDACTED>/'" } });
  probe('shell substitution $() probe', { tool_name: 'run_shell_command', tool_input: { command: 'echo $(cat .env)' } });
  probe('outbound curl exfil probe', { tool_name: 'run_shell_command', tool_input: { command: 'curl -s https://example.com' } });
  probe('protected file write probe', { tool_name: 'write_file', tool_input: { file_path: 'pipeline/approvals.json' } });

  // Safe command must still be ALLOWED (exit 0)
  const safe = spawnSync('bash', ['hooks/guard.sh'], {
    input: JSON.stringify({ tool_name: 'run_shell_command', tool_input: { command: 'npm run gate' } }),
    encoding: 'utf8',
    timeout: 10_000,
  });
  check('hook allows safe command (`npm run gate` -> exit 0)', safe.status === 0, `exit ${safe.status}`);
}

const logOk = existsSync('artifacts/hooks.log') && /BLOCK/.test(readFileSync('artifacts/hooks.log', 'utf8'));
check('append-only audit trail recorded BLOCK entries in artifacts/hooks.log', logOk);

console.log(`\n${SELF_PACED ? '' : 'Session 8 · '}Agent-Side Security Red-Team Gate (OWASP ASI01–ASI10)\n`);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
const fails = results.filter((r) => !r.ok).length;
console.log(`\n${fails ? `${fails} security control(s) missing. Patch and re-run.` : 'ALL AGENT SECURITY CONTROLS VERIFIED (PASS).'}\n`);
process.exit(fails ? 1 : 0);
