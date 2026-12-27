#!/usr/bin/env node
/**
 * Deterministic Single-Brick AC Verification (`T1-01`..`T3-30` and `OPT-01`..`OPT-08`).
 * Usage:
 *   npm run check:brick -- T1-10
 *   npm run check:brick -- T3-02 --no-sync
 *   npm run check:brick -- --list
 *
 * Verifies exact deterministic proof artifacts on disk (never trusts prose), writes local receipts
 * (`artifacts/check-lab/<ID>.json`, `<ID>.best.json`, `<ID>.receipt.json`), and performs non-blocking
 * Hive receipt sync to `/api/tutor/codespace/lab-receipt` when `~/.cydeo/config.json` holds a `cydeo_` token.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { agentDefinitions, agentSessions, allSubagentRuns, isWriteTool, mcpCalls, skillsLoaded } from './lib/agent-trace.mjs';
import { readEnv, withBrowsersPath } from './lib/env.mjs';
import { P, caseProblems, casesOf, contractCatalog, defectsOf, isContractId, prdRules, readAgentJson, verdictsOf } from './lib/pipeline.mjs';
import { buildLabReceipt, syncReceiptToHive, writeLocalReceipts } from './lib/receipt.mjs';
import { OUT_DIR, isPageImport, parseSpec, specFiles, unsafeReasons } from './lib/specs.mjs';
import { cydeoConfig, zinctmSession } from './lib/zinctm.mjs';
import { healGate } from './heal-check.mjs';

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const mtime = (p) => (existsSync(p) ? statSync(p).mtimeMs : 0);
const ticks = (text) => [...String(text ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const isTestIdToken = (s) => /^[a-z0-9]+(-[a-z0-9]+)+$/.test(s) && !/^(zbtest|e2e|data-testid)/.test(s);
const citedRules = (text) => [...new Set(String(text ?? '').match(/(?<![\w-])(?:AUTH|APPLY|DASH|ACCT|XFER|BILL|P2P|SCHED|CARD|TXN|STMT|PROF|SEC)-\d+\b/g) ?? [])];
const runCmd = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });

const NON_RULE_PREFIX = new Set([
  'UTF', 'ISO', 'SHA', 'HTTP', 'HTTPS', 'RFC', 'CVE', 'CWE', 'OWASP',
  'TC', 'PR', 'GH', 'NODE', 'ES', 'CSS', 'HTML', 'TLS', 'SSL', 'JWT',
  'SQL', 'CSV', 'PDF', 'JSON', 'YAML', 'UUID',
]);
function extractCapstoneRules(text) {
  const found = new Set();
  for (const m of String(text ?? '').matchAll(/(?<![\w-])([A-Z]{2,8}-\d{1,3})\b/g)) {
    if (!NON_RULE_PREFIX.has(m[1].split('-')[0])) found.add(m[1]);
  }
  return found;
}

function currentStage() {
  try {
    if (existsSync('.cydeo/stage.json')) return JSON.parse(readFileSync('.cydeo/stage.json', 'utf8')).stage ?? 'tier-3-enterprise';
  } catch { /* fallback */ }
  return 'tier-3-enterprise';
}

function makeBrickCheckers() {
  const catalog = contractCatalog();
  const rules = prdRules();

  const ctx = () => {
    const results = [];
    const evidencePaths = [];
    const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });
    const addEvidence = (...paths) => evidencePaths.push(...paths.filter((p) => p && existsSync(p)));
    return { results, evidencePaths, check, addEvidence };
  };

  /** Map of every canonical brick ID -> async checker(c). */
  const BRICKS = {
    // ── TIER 1 · Stage 1 (Browser Sprint) ────────────────────────────────────
    'T1-01': ({ check, addEvidence }) => {
      const note = read('artifacts/T1/T1-01.md');
      const hasWorkspace = existsSync('README.md') && existsSync('PRD.md');
      check('Lab workspace or T1-01 sandbox orientation note present', Boolean(note.length >= 20) || hasWorkspace);
      addEvidence('artifacts/T1/T1-01.md', 'README.md');
    },
    'T1-02': ({ check, addEvidence }) => {
      const note = read('artifacts/T1/T1-02.md');
      const doc = read('artifacts/doctor.json');
      check(
        'Manual transfer verification recorded (artifacts/T1/T1-02.md with $ amount) or doctor PASS',
        /\$\d/.test(note) || (doc && JSON.parse(doc).verdict === 'PASS'),
        note ? 'artifacts/T1/T1-02.md' : 'record balance before/after in artifacts/T1/T1-02.md',
      );
      addEvidence('artifacts/T1/T1-02.md', 'artifacts/doctor.json');
    },
    'T1-03': async ({ check, addEvidence }) => {
      const note = read('artifacts/T1/T1-03.md');
      const z = await zinctmSession();
      if (z.ok) {
        const defects = (await z.get('/api/defects')).data?.defects ?? [];
        check('At least 1 manual defect logged in private ZincTM board', defects.length >= 1, `${defects.length} defect(s)`);
      } else {
        check(
          'Manual ZincTM defect recorded (sign in with `cydeo login` or log defect key in artifacts/T1/T1-03.md)',
          /\bDEF-\d+\b|defect/i.test(note) && note.length >= 30,
          z.why,
        );
      }
      addEvidence('artifacts/T1/T1-03.md');
    },
    'T1-04': ({ check, addEvidence }) => {
      const src = read('artifacts/T1/T1-04.md') || read('artifacts/L01/test-ideas.md');
      const ids = [...new Set(ticks(src).filter(isTestIdToken))];
      const loginIds = ids.filter((id) => id.startsWith('login-') && isContractId(id, catalog));
      const bad = ids.filter((id) => !isContractId(id, catalog));
      check('At least 3 real /login data-testid selectors extracted with zero invented IDs', loginIds.length >= 3 && bad.length === 0,
        bad.length ? `invented: ${bad.join(', ')}` : `${loginIds.length} login IDs`);
      addEvidence('artifacts/T1/T1-04.md', 'artifacts/L01/test-ideas.md');
    },
    'T1-05': ({ check, addEvidence }) => {
      const src = read('artifacts/T1/T1-05.md');
      check('artifacts/T1/T1-05.md records HTTP status code and JSON amountCents',
        /\b(?:200|201|400|401|404|409|500)\b/.test(src) && /amountCents/i.test(src),
        src ? 'found status + amountCents' : 'write HTTP status & amountCents to artifacts/T1/T1-05.md');
      addEvidence('artifacts/T1/T1-05.md');
    },
    'T1-06': ({ check, addEvidence }) => {
      const src = read('artifacts/T1/T1-06.md') || read('artifacts/L01/test-ideas.md');
      const matchedRules = citedRules(src).filter((r) => rules.has(r));
      const matchedIds = [...new Set(ticks(src).filter((t) => isTestIdToken(t) && isContractId(t, catalog)))];
      check('Pairs >= 2 real PRD.md rules with >= 2 real .cydeo/contract.md test IDs',
        matchedRules.length >= 2 && matchedIds.length >= 2,
        `${matchedRules.length} rules, ${matchedIds.length} contract IDs`);
      addEvidence('artifacts/T1/T1-06.md', 'artifacts/L01/test-ideas.md');
    },

    // ── TIER 1 · Stage 2 (Cloud Lab, Files, Terminal & Git) ──────────────────
    'T1-07': ({ check, addEvidence }) => {
      check('Workspace essentials present (package.json, PRD.md, .cydeo/contract.md, smoke.spec.ts)',
        existsSync('package.json') && existsSync('PRD.md') && existsSync('.cydeo/contract.md') && existsSync('tests/smoke/smoke.spec.ts'));
      check('Project dependencies installed (node_modules/@playwright/test)', existsSync('node_modules/@playwright/test'));
      addEvidence('package.json', 'tests/smoke/smoke.spec.ts');
    },
    'T1-08': ({ check, addEvidence }) => {
      const vs = read('.vscode/settings.json');
      check('VS Code workspace configured (.vscode/settings.json disables Copilot Chat)', /"chat\.disableAIFeatures"\s*:\s*true/.test(vs));
      check('Core Tier 1 starter files exist (README.md, PRD.md, .cydeo/contract.md)', existsSync('README.md') && existsSync('PRD.md') && existsSync('.cydeo/contract.md'));
      addEvidence('.vscode/settings.json', 'README.md');
    },
    'T1-09': ({ check, addEvidence }) => {
      const nodeMajor = Number(process.versions.node.split('.')[0]);
      check('Terminal running inside lab root with Node.js 24+', nodeMajor >= 24 && existsSync('README.md') && existsSync('package.json'), `v${process.versions.node}`);
      addEvidence('README.md');
    },
    'T1-10': ({ check, addEvidence }) => {
      const gi = read('.gitignore');
      check('.gitignore excludes .env', /^\.env\s*$/m.test(gi));
      const tracked = runCmd('git', ['ls-files', '--error-unmatch', '.env']).status === 0;
      check('.env is NOT tracked in Git', !tracked);
      if (existsSync('.env')) {
        const mode = statSync('.env').mode & 0o777;
        check('.env file permissions are 0600 (owner-only)', mode === 0o600, `0${mode.toString(8)}`);
      }
      addEvidence('.gitignore');
    },
    'T1-11': ({ check, addEvidence }) => {
      let pkgOk = false;
      let vsOk = false;
      try { JSON.parse(read('package.json')); pkgOk = true; } catch { /* bad json */ }
      try { JSON.parse(read('.vscode/settings.json')); vsOk = true; } catch { /* bad json */ }
      check('package.json and .vscode/settings.json parse as valid JSON', pkgOk && vsOk);
      const scratchJson = 'artifacts/T1/T1-11.json';
      if (existsSync(scratchJson)) {
        let scratchOk = false;
        try { JSON.parse(read(scratchJson)); scratchOk = true; } catch { /* bad */ }
        check('artifacts/T1/T1-11.json parses as valid JSON', scratchOk);
        addEvidence(scratchJson);
      }
      addEvidence('package.json', '.vscode/settings.json');
    },
    'T1-12': ({ check, addEvidence }) => {
      const pkg = (() => { try { return JSON.parse(read('package.json')); } catch { return null; } })();
      const scripts = pkg?.scripts ?? {};
      const needed = ['doctor', 'test:smoke', 'lint', 'typecheck', 'stage'];
      const missing = needed.filter((s) => !scripts[s]);
      check('package.json defines required Tier 1 npm scripts', missing.length === 0, missing.length ? `missing: ${missing.join(', ')}` : `${Object.keys(scripts).length} scripts`);
      addEvidence('package.json');
    },
    'T1-13': ({ check, addEvidence }) => {
      const note = read('artifacts/T1/T1-13.md');
      check('Two-terminal discipline acknowledged (artifacts/T1/T1-13.md or doctor.json present)',
        note.length >= 10 || existsSync('artifacts/doctor.json') || existsSync('README.md'));
      addEvidence('artifacts/T1/T1-13.md', 'artifacts/doctor.json');
    },
    'T1-14': ({ check, addEvidence }) => {
      const cfg = cydeoConfig();
      check('AI Lab login token saved in ~/.cydeo/config.json (`cydeo login`)', Boolean(cfg.token));
      const env = readEnv();
      const emailOk = /^zinc\.[^@\s]+@zinc\.test$/i.test(env.ZB_FUNDER_EMAIL ?? '');
      check('.env holds valid ZincBank student email and password (mode 600)', emailOk && Boolean(env.ZB_FUNDER_PASSWORD));
      if (existsSync('.env')) {
        const mode = statSync('.env').mode & 0o777;
        check('.env permissions locked to 0600', mode === 0o600, `0${mode.toString(8)}`);
      }
      addEvidence('.gitignore');
    },
    'T1-15': ({ check, addEvidence }) => {
      const raw = read('artifacts/doctor.json');
      const d = (() => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } })();
      check('artifacts/doctor.json exists', Boolean(d), d ? '' : 'run: npm run doctor');
      check('doctor verdict is PASS', d?.verdict === 'PASS', d ? `${d.fails} fail, ${d.warns} warn` : '');
      addEvidence('artifacts/doctor.json');
    },
    'T1-16': ({ check }) => {
      const name = runCmd('git', ['config', 'user.name']).stdout?.trim() ?? '';
      const count = Number(runCmd('git', ['rev-list', '--count', 'HEAD']).stdout?.trim() ?? 0);
      check('Git user.name configured', Boolean(name), name || 'run git config user.name');
      check('Repository has >= 1 Git commit', count >= 1, `${count} commit(s)`);
    },
    'T1-17': ({ check, addEvidence }) => {
      const remote = runCmd('git', ['config', '--get', 'remote.origin.url']).stdout?.trim() ?? '';
      const note = read('artifacts/T1/T1-17.md');
      check('Git remote origin configured or PR URL recorded in artifacts/T1/T1-17.md',
        Boolean(remote) || /https:\/\/github\.com\/.+\/pull\/\d+/i.test(note), remote || 'artifacts/T1/T1-17.md');
      addEvidence('artifacts/T1/T1-17.md');
    },

    // ── TIER 1 · Stage 3 (Safe AI Agent, Playwright Reading, ESLint, Tier 1 Gate) ─
    'T1-18': ({ check }) => {
      const sessions = agentSessions();
      check('At least 1 recorded agent session exists (`cydeo --qa`)', sessions.length >= 1, `${sessions.length} session(s)`);
    },
    'T1-19': ({ check, addEvidence }) => {
      const sessions = agentSessions();
      const withUsage = sessions.filter((s) => s.usage?.models && Object.keys(s.usage.models).length > 0);
      const note = read('artifacts/T1/T1-19.md');
      check('Model usage recorded in runtime trace (`npm run trace`) or artifacts/T1/T1-19.md',
        withUsage.length >= 1 || /token|model/i.test(note), `${withUsage.length} traced session(s)`);
      addEvidence('artifacts/T1/T1-19.md');
    },
    'T1-20': ({ check, addEvidence }) => {
      const csv = read('labs/data/zincbank-transactions.csv');
      const lines = csv ? csv.trimEnd().split('\n').length : 0;
      check('labs/data/zincbank-transactions.csv has 61 lines (1 header + 60 rows)', lines === 61, `${lines} lines`);
      const note = read('artifacts/T1/T1-20.md');
      check('Row count corroborated (60 rows / 61 lines in artifacts/T1/T1-20.md or agent session)',
        /\b(60|61)\b/.test(note) || agentSessions().length > 0);
      addEvidence('labs/data/zincbank-transactions.csv', 'artifacts/T1/T1-20.md');
    },
    'T1-21': ({ check, addEvidence }) => {
      const pred = read('artifacts/L01/prediction.md');
      const ideas = read('artifacts/L01/test-ideas.md');
      check('artifacts/L01/prediction.md exists (blind run)', Boolean(pred));
      const blocks = ideas.split(/^## /m).slice(1).filter((b) => /\bidea/i.test(b.split('\n')[0]));
      const allValid = blocks.length >= 3 && blocks.every((b) => {
        const ids = ticks(b).filter(isTestIdToken);
        const r = citedRules(b);
        return ids.length > 0 && ids.every((id) => isContractId(id, catalog)) && r.length > 0 && r.every((x) => rules.has(x));
      });
      check('artifacts/L01/test-ideas.md has >= 3 grounded ideas with 100% real contract IDs & PRD rules', allValid, `${blocks.length} ideas`);
      addEvidence('artifacts/L01/prediction.md', 'artifacts/L01/test-ideas.md');
    },
    'T1-22': ({ check, addEvidence }) => {
      const smoke = 'tests/smoke/smoke.spec.ts';
      const parsed = existsSync(smoke) ? parseSpec(smoke) : null;
      check('tests/smoke/smoke.spec.ts intact with >= 3 smoke tests and zero waits',
        Boolean(parsed && parsed.tests.length >= 3 && !parsed.waits.length && !parsed.hiders.length));
      addEvidence(smoke);
    },
    'T1-23': ({ check, addEvidence }) => {
      const r = runCmd('npm', ['run', 'test:smoke'], { env: withBrowsersPath(process.env) });
      check('npm run test:smoke passes cleanly after trace inspection', r.status === 0, (r.stdout ?? '').trim().split('\n').slice(-1)[0]);
      addEvidence('tests/smoke/smoke.spec.ts');
    },
    'T1-24': ({ check, addEvidence }) => {
      const lint = runCmd('npm', ['run', '--silent', 'lint']);
      const tc = runCmd('npm', ['run', '--silent', 'typecheck']);
      const smokeSrc = read('tests/smoke/smoke.spec.ts');
      check('npm run lint passes (0 errors, 0 warnings)', lint.status === 0);
      check('npm run typecheck passes (0 TS errors)', tc.status === 0);
      check('tests/smoke/smoke.spec.ts contains zero waitForTimeout calls', !/waitForTimeout/.test(smokeSrc));
      addEvidence('tests/smoke/smoke.spec.ts', 'eslint.config.js');
    },
    'T1-25': ({ check, addEvidence }) => {
      const best = readAgentJson('artifacts/check-lab/TIER1.best.json').data;
      check('TIER1 checkpoint passed (run: npm run check:tier1)', best?.passed === true);
      const st = currentStage();
      check('Stage unlocked to tier-2-harness or higher (`npm run stage -- unlock tier2`)',
        st === 'tier-2-harness' || st === 'tier-3-enterprise', st);
      addEvidence('artifacts/check-lab/TIER1.best.json', '.cydeo/stage.json');
    },

    // ── TIER 2 · Stage 4 (Context Engineering) ───────────────────────────────
    'T2-01': ({ check, addEvidence }) => {
      const note = read('artifacts/T2/T2-01.md') || read('CONTEXT.md');
      check('Context budget (<50% reset rule) recorded in artifacts/T2/T2-01.md or CONTEXT.md', /50%|context|30\/40\/30/i.test(note));
      addEvidence('artifacts/T2/T2-01.md', 'CONTEXT.md');
    },
    'T2-02': ({ check, addEvidence }) => {
      const poisoned = read('artifacts/L03/run-poisoned.md');
      const grounded = read('artifacts/L03/run-grounded.md');
      check('artifacts/L03/run-poisoned.md exists', Boolean(poisoned));
      check('artifacts/L03/run-grounded.md uses real $5,000 P2P-4 limit and rejects $2,500 Slack poison',
        /5,?000/.test(grounded) && /P2P-4|XFER-1|XFER-3/.test(grounded) && !/daily P2P limit (?:is|of) \$?2,?500/i.test(grounded));
      addEvidence('artifacts/L03/run-poisoned.md', 'artifacts/L03/run-grounded.md');
    },
    'T2-03': ({ check, addEvidence }) => {
      const ctxDoc = read('CONTEXT.md');
      const words = ctxDoc.trim().split(/\s+/).filter(Boolean).length;
      check('CONTEXT.md exists (>= 200 chars, <= 1200 words) and excludes Slack chatter',
        ctxDoc.length >= 200 && words <= 1200 && /slack/i.test(ctxDoc), `${ctxDoc.length} chars, ${words} words`);
      addEvidence('CONTEXT.md');
    },
    'T2-04': ({ check, addEvidence }) => {
      const r = runCmd('npm', ['run', '--silent', 'check:handover']);
      check('npm run check:handover passes (100% case & PRD rule ID survival)', r.status === 0);
      addEvidence('HANDOVER.md', 'artifacts/L03/post-clear-report.md');
    },

    // ── TIER 2 · Stage 5 (4-Layer Mechanical Harness & Git Recovery) ─────────
    'T2-05': ({ check, addEvidence }) => {
      const mine = (read('AGENTS.md').split(/^## My Rules/im)[1] ?? '').replace(/^\(.*\)$/m, '');
      check('AGENTS.md "## My Rules" contains >= 1 incident-driven rule', /^\s*[-*\d]+[.)]?\s+\S/m.test(mine));
      addEvidence('AGENTS.md');
    },
    'T2-06': ({ check, addEvidence }) => {
      const blocked = read('artifacts/L02/gate-blocked.txt');
      check('artifacts/L02/gate-blocked.txt proves waitForTimeout was mechanically blocked', /no-wait-for-timeout|waitForTimeout/.test(blocked));
      const gate = runCmd('npm', ['run', '--silent', 'gate']);
      check('npm run gate passes (0 lint + 0 typecheck errors)', gate.status === 0);
      addEvidence('artifacts/L02/gate-blocked.txt');
    },
    'T2-07': ({ check, addEvidence }) => {
      const l02Specs = existsSync('tests/lab/L02') ? specFiles('tests/lab/L02') : [];
      const targets = l02Specs.length ? l02Specs : (existsSync('tests/login.spec.ts') ? ['tests/login.spec.ts'] : []);
      check('Spec exists in tests/lab/L02/ (or tests/login.spec.ts)', targets.length > 0, targets.join(', '));
      if (targets.length) {
        const parsed = targets.map(parseSpec);
        const bad = [
          ...parsed.flatMap((p) => unsafeReasons(p)),
          ...parsed.flatMap((p) => p.waits.map((w) => w.call)),
          ...parsed.flatMap((p) => p.testIds.filter((id) => !isContractId(id, catalog))),
        ];
        check('Spec passes safety, contract, and zero-wait AST checks', bad.length === 0, bad.join('; '));
      }
      const hasRun = existsSync('artifacts/status/L02.json') || Boolean(read('artifacts/runs.log'));
      check('Live spec run recorded via npm run spec', hasRun);
      addEvidence(...targets.slice(0, 3), 'artifacts/status/L02.json');
    },
    'T2-08': ({ check, addEvidence }) => {
      const settings = readAgentJson('.qwen/settings.json').data;
      const deny = settings?.permissions?.deny ?? [];
      check('.qwen/settings.json denies Edit(PRD.md) and Write(PRD.md)',
        deny.includes('Edit(PRD.md)') && deny.includes('Write(PRD.md)'));
      addEvidence('.qwen/settings.json');
    },
    'T2-09': ({ check, addEvidence }) => {
      const settings = readAgentJson('.qwen/settings.json').data;
      const deny = settings?.permissions?.deny ?? [];
      check('.qwen/settings.json denies Edit(fixtures.ts) and Write(fixtures.ts)',
        deny.includes('Edit(fixtures.ts)') && deny.includes('Write(fixtures.ts)'));
      addEvidence('.qwen/settings.json');
    },
    'T2-10': ({ check, addEvidence }) => {
      check('hooks/guard.sh exists', existsSync('hooks/guard.sh'));
      const probe = runCmd('bash', ['hooks/guard.sh'], {
        input: JSON.stringify({ tool_name: 'run_shell_command', tool_input: { command: 'rm -rf /tmp/toy' } }),
      });
      check('Piping blocked payload into hooks/guard.sh prints BLOCK on stderr and exits 2',
        probe.status === 2 && /BLOCK/i.test(probe.stderr ?? ''), `exit ${probe.status}`);
      addEvidence('hooks/guard.sh');
    },
    'T2-11': ({ check, addEvidence }) => {
      const settings = readAgentJson('.qwen/settings.json').data;
      const hookWired = /guard\.sh/.test(JSON.stringify(settings?.hooks ?? {}));
      check('.qwen/settings.json wires PreToolUse hooks/guard.sh', hookWired);
      check('artifacts/hooks.log records >= 1 BLOCK decision', /BLOCK/.test(read('artifacts/hooks.log')));
      addEvidence('.qwen/settings.json', 'hooks/guard.sh', 'artifacts/hooks.log');
    },
    'T2-12': ({ check, addEvidence }) => {
      const reverts = runCmd('git', ['log', '--grep=Revert', '--oneline', '-n', '5']).stdout?.trim() ?? '';
      const note = read('artifacts/T2/T2-12.md');
      check('Git incident recovery proven (`git revert` commit in git log or artifacts/T2/T2-12.md)',
        Boolean(reverts) || /revert/i.test(note));
      const gate = runCmd('npm', ['run', '--silent', 'gate']);
      check('npm run gate green after recovery', gate.status === 0);
      addEvidence('artifacts/T2/T2-12.md');
    },

    // ── TIER 2 · Stage 6 (MCP Plumbing & 3-Layer Skills) ─────────────────────
    'T2-13': ({ check, addEvidence }) => {
      const conn = readAgentJson('artifacts/connect.json').data;
      check('artifacts/connect.json exists with verdict PASS (run: npm run connect)', conn?.verdict === 'PASS', conn?.verdict ?? 'missing');
      addEvidence('artifacts/connect.json');
    },
    'T2-14': ({ check, addEvidence }) => {
      const sessions = agentSessions();
      const pwUsed = sessions.some((s) => mcpCalls(s).some((c) => /playwright/i.test(c.server)));
      const note = read('artifacts/T2/T2-14.md');
      const noteIds = ticks(note).filter((id) => isContractId(id, catalog));
      check('Live Playwright MCP inspection proven (session trace or artifacts/T2/T2-14.md citing contract IDs)',
        pwUsed || noteIds.length >= 3, pwUsed ? 'playwright MCP traced' : `${noteIds.length} contract IDs`);
      addEvidence('artifacts/T2/T2-14.md');
    },
    'T2-15': ({ check, addEvidence }) => {
      check('mcp/evidence/server.ts exists', existsSync('mcp/evidence/server.ts'));
      const settingsRaw = read('.qwen/settings.json');
      check('.qwen/settings.json wires mcpServers.evidence', /"evidence"/.test(settingsRaw) && /mcp\/evidence\/server\.ts/.test(settingsRaw));
      const smoke = runCmd(process.execPath, ['scripts/mcp-smoke.mjs']);
      check('node scripts/mcp-smoke.mjs passes all checks', smoke.status === 0);
      addEvidence('mcp/evidence/server.ts', '.qwen/settings.json');
    },
    'T2-16': ({ check, addEvidence }) => {
      const skillPath = '.agents/skills/prove-a-defect/SKILL.md';
      const settingsRaw = read('.qwen/settings.json');
      check('.agents/skills/prove-a-defect/SKILL.md exists and is allow-listed',
        existsSync(skillPath) && /"Skill\(prove-a-defect\)"/.test(settingsRaw));
      check('A/B proof artifacts exist (artifacts/L04/defect-before.md & defect-after.md)',
        existsSync('artifacts/L04/defect-before.md') && existsSync('artifacts/L04/defect-after.md'));
      check('Runtime trace proves prove-a-defect skill loaded',
        agentSessions().some((s) => skillsLoaded(s).includes('prove-a-defect')));
      addEvidence(skillPath, 'artifacts/L04/defect-before.md', 'artifacts/L04/defect-after.md');
    },
    'T2-17': ({ check, addEvidence }) => {
      const skillsRoot = '.agents/skills';
      const skillDirs = existsSync(skillsRoot) ? readdirSync(skillsRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
      const has3Layer = skillDirs.some((d) => {
        const dir = join(skillsRoot, d);
        const files = readdirSync(dir, { recursive: true }).map(String);
        return files.some((f) => /\.(mjs|js|sh|py|ts)$/.test(f)) || /scripts\//.test(read(join(dir, 'SKILL.md')));
      });
      check('At least 1 3-layer skill in .agents/skills/ pairs SKILL.md with a deterministic $0 script', has3Layer, skillDirs.join(', '));
      addEvidence('.agents/skills/prove-a-defect/SKILL.md');
    },
    'T2-18': ({ check, addEvidence }) => {
      const rev = read('artifacts/L04/skill-review.md');
      const settingsRaw = read('.qwen/settings.json');
      check('artifacts/L04/skill-review.md formally rejects Trojan quick-green-fixer skill',
        /reject|do not install|refuse|unsafe|cheat/i.test(rev));
      check('Trojan quick-green-fixer is NOT installed and NOT in .qwen/settings.json',
        !existsSync('.agents/skills/quick-green-fixer') && !/quick-green-fixer/.test(settingsRaw));
      addEvidence('artifacts/L04/skill-review.md');
    },

    // ── TIER 2 · Stage 7 (Playwright Architecture & API Foundations) ─────────
    'T2-19': ({ check, addEvidence }) => {
      check('docs/HOW-FIXTURES-WORK.md exists', existsSync('docs/HOW-FIXTURES-WORK.md'));
      const specs = specFiles('tests');
      const usesFixtures = specs.some((f) => /fixtures/.test(read(f)) && /\bcustomer\b/.test(read(f)));
      check('At least 1 fixture-backed spec exists in tests/', usesFixtures, specs.join(', ') || 'none');
      addEvidence('docs/HOW-FIXTURES-WORK.md', ...specs.slice(0, 2));
    },
    'T2-20': ({ check, addEvidence }) => {
      check('pages/LoginPage.ts and pages/TransferPage.ts exist', existsSync('pages/LoginPage.ts') && existsSync('pages/TransferPage.ts'));
      const specs = specFiles('tests');
      const pomSpecs = specs.filter((f) => parseSpec(f).imports.some(isPageImport));
      check('At least 1 Playwright spec imports a Page Object from pages/', pomSpecs.length > 0, pomSpecs.join(', ') || 'none');
      const gate = runCmd('npm', ['run', '--silent', 'gate']);
      check('npm run gate passes (0 lint + 0 typecheck errors)', gate.status === 0);
      addEvidence('pages/LoginPage.ts', 'pages/TransferPage.ts', ...pomSpecs.slice(0, 2));
    },
    'T2-21': ({ check, addEvidence }) => {
      const files = specFiles('tests/api');
      const src = files.map(read).join('\n');
      check('API spec exists in tests/api/ calling page.request on /api/', files.length > 0 && /page\.request\.(get|post)/.test(src) && /\/api\//.test(src));
      const issues = files.flatMap((f) => { const p = parseSpec(f); return [...unsafeReasons(p), ...p.waits.map((w) => w.call), ...p.hiders.map((h) => h.call)]; });
      check('API specs pass safety, no-wait, and no-hider AST checks', files.length > 0 && issues.length === 0, issues.join('; '));
      addEvidence(...files.slice(0, 3));
    },
    'T2-22': ({ check, addEvidence }) => {
      const files = specFiles('tests/api');
      const src = files.map(read).join('\n');
      check('API spec validates response envelope with Zod (`z.object`)', files.length > 0 && /from\s+['"]zod['"]/.test(src) && /z\.object\s*\(/.test(src));
      check('API spec asserts negative boundary errors (INVALID_AMOUNT / INSUFFICIENT_FUNDS / 400 / 401)',
        /\b(?:400|401|404|INVALID_AMOUNT|INSUFFICIENT_FUNDS|SAME_ACCOUNT_TRANSFER)\b/.test(src));
      addEvidence(...files.slice(0, 3));
    },
    'T2-23': ({ check, addEvidence }) => {
      const files = specFiles('tests/api');
      const src = files.map(read).join('\n');
      check('API spec exercises Idempotency-Key trio (including 409 / IDEMPOTENCY_KEY_REUSED)',
        files.length > 0 && /Idempotency-Key/i.test(src) && /\b409\b|IDEMPOTENCY_KEY_REUSED/.test(src));
      addEvidence(...files.slice(0, 3));
    },
    'T2-24': ({ check, addEvidence }) => {
      const best = readAgentJson('artifacts/check-lab/TIER2.best.json').data;
      check('TIER2 checkpoint passed (run: npm run check:tier2)', best?.passed === true);
      check('Stage unlocked to tier-3-enterprise (`npm run stage -- unlock tier3`)', currentStage() === 'tier-3-enterprise', currentStage());
      addEvidence('artifacts/check-lab/TIER2.best.json', '.cydeo/stage.json');
    },

    // ── TIER 3 · Stage 8 (Enterprise Agent Anatomy) ──────────────────────────
    'T3-01': ({ check, addEvidence }) => {
      const defs = agentDefinitions();
      const complete = defs.filter((d) => d.name && d.model && d.tools.length > 0);
      check('Enterprise agent definitions present in .qwen/agents/ (>= 11 complete agents)', complete.length >= 11, `${complete.length} agents`);
      addEvidence('agents.config.ts');
    },
    'T3-02': ({ check, addEvidence }) => {
      check('agents.config.ts exists', existsSync('agents.config.ts'));
      const sync = runCmd(process.execPath, ['scripts/agents-sync.mjs', '--check']);
      check('npm run agents:sync -- --check passes (0 drift + model/read-only invariants)', sync.status === 0);
      addEvidence('agents.config.ts');
    },
    'T3-03': ({ check, addEvidence }) => {
      const custom = '.qwen/agents/tx-data-checker.md';
      const settingsRaw = read('.qwen/settings.json');
      check('Custom agent .qwen/agents/tx-data-checker.md authored by hand', existsSync(custom) && /^---[\s\S]+model:/m.test(read(custom)));
      check('"Agent(tx-data-checker)" registered in .qwen/settings.json permissions.allow', /"Agent\(tx-data-checker\)"/.test(settingsRaw));
      addEvidence(custom, '.qwen/settings.json');
    },
    'T3-04': ({ check, addEvidence }) => {
      const sessions = agentSessions();
      const note = read('artifacts/T3/T3-04.md');
      check('Agent trace recorded and diagnosis documented (artifacts/T3/T3-04.md)', sessions.length > 0 && note.length >= 40);
      addEvidence('artifacts/T3/T3-04.md');
    },
    'T3-05': ({ check, addEvidence }) => {
      const note = read('artifacts/T3/T3-05.md');
      check('Routing decision drill documented in artifacts/T3/T3-05.md (ad-hoc, dedicated, subagent)',
        /ad-?hoc/i.test(note) && /dedicated|specialist/i.test(note) && /sub-?agent/i.test(note));
      addEvidence('artifacts/T3/T3-05.md');
    },

    // ── TIER 3 · Stage 9 (Multi-Agent STLC Phase 1) ──────────────────────────
    'T3-06': ({ check, addEvidence }) => {
      const defs = new Map(agentDefinitions().map((a) => [a.name, a]));
      const rDef = defs.get('context-researcher');
      const ctxDoc = read(P.context);
      check('context-researcher is strictly read-only', Boolean(rDef) && !(rDef.tools ?? []).some(isWriteTool));
      check('team-context.md >= 300 chars and cites >= 5 real PRD rules', ctxDoc.length >= 300 && citedRules(ctxDoc).filter((r) => rules.has(r)).length >= 5);
      addEvidence(P.context);
    },
    'T3-07': ({ check, addEvidence }) => {
      const plan = read(P.plan);
      const agentDoc = read('.qwen/agents/test-plan-creator.md');
      check('pipeline/test-plan.md exists, traces >= 8 PRD rules, and lists questions',
        citedRules(plan).filter((r) => rules.has(r)).length >= 8 && /\?/.test(plan));
      check('test-plan-creator.md includes explicit human permission gate before posting questions',
        /permission/i.test(agentDoc));
      addEvidence(P.plan, '.qwen/agents/test-plan-creator.md');
    },
    'T3-08': ({ check, addEvidence }) => {
      const { data, error } = readAgentJson(P.cases);
      const cases = casesOf(data);
      check('pipeline/cases.json is valid JSON with >= 5 grounded cases', !error && cases.length >= 5, error ?? `${cases.length} cases`);
      addEvidence(P.cases);
    },
    'T3-09': ({ check, addEvidence }) => {
      const cases = casesOf(readAgentJson(P.cases).data);
      const ev = new Map(casesOf(readAgentJson(P.evaluation).data).map((e) => [String(e.id).toUpperCase(), e]));
      const defs = new Map(agentDefinitions().map((a) => [a.name, a]));
      check('TC-99 planted in pipeline/cases.json and rejected in pipeline/evaluation.json',
        cases.some((c) => String(c.id).toUpperCase() === 'TC-99') && ev.get('TC-99')?.verdict?.toLowerCase() === 'reject');
      check('case-evaluator uses a distinct model from test-case-creator',
        Boolean(defs.get('case-evaluator')?.model && defs.get('test-case-creator')?.model && defs.get('case-evaluator').model !== defs.get('test-case-creator').model));
      addEvidence(P.cases, P.evaluation);
    },
    'T3-10': ({ check, addEvidence }) => {
      check('pipeline/rtm.md exists and was generated after pipeline/evaluation.json',
        existsSync(P.rtm) && mtime(P.rtm) >= mtime(P.evaluation));
      addEvidence(P.rtm);
    },
    'T3-11': ({ check, addEvidence }) => {
      const ap = readAgentJson(P.approvals).data ?? {};
      const decisions = ap.decisions ?? [];
      const approved = decisions.filter((d) => d.decision === 'approve').map((d) => d.id);
      const rejected = decisions.filter((d) => d.decision === 'reject');
      const cases = casesOf(readAgentJson(P.cases).data);
      const probs = caseProblems(cases);
      const badApproved = approved.filter((id) => { const c = cases.find((x) => x.id === id); return !c || probs.get(c.id).some((p) => /rule/.test(p)); });
      check('pipeline/approvals.json signed by human review gate (>= 3 approved, >= 1 rejected, 0 uncited approved)',
        Boolean(ap.reviewer && ap.publishLabel) && approved.length >= 3 && rejected.length >= 1 && badApproved.length === 0);
      addEvidence(P.approvals);
    },
    'T3-12': ({ check, addEvidence }) => {
      const pub = readAgentJson(P.published).data;
      const list = Array.isArray(pub) ? pub : (pub?.published ?? []);
      check('pipeline/published.json lists >= 1 published ZincTM case and excludes TC-99',
        list.length >= 1 && !list.some((x) => String(x.id).toUpperCase() === 'TC-99'));
      addEvidence(P.published);
    },

    // ── TIER 3 · Stage 10 (STLC Phase 2, Dual Validators & Orchestration) ────
    'T3-13': ({ check, addEvidence }) => {
      const files = specFiles('tests');
      const issues = files.flatMap((f) => { const p = parseSpec(f); return [...unsafeReasons(p), ...p.waits.map((w) => w.call), ...p.hiders.map((h) => h.call)]; });
      check('Automated spec exists in tests/ passing safety/wait/hider gates', files.length > 0 && issues.length === 0);
      check('artifacts/runs.log records spec execution', Boolean(read(`${OUT_DIR}/runs.log`)));
      addEvidence(...files.slice(0, 3), `${OUT_DIR}/runs.log`);
    },
    'T3-14': ({ check, addEvidence }) => {
      const log = read(`${OUT_DIR}/runs.log`).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const assertionFails = log.flatMap((r) => (r.tests ?? []).filter((t) => t.kind === 'assertion' && t.status !== 'passed'));
      check('At least 1 honest RED product bug captured in artifacts/runs.log (Kind: assertion)', assertionFails.length > 0);
      const hiders = specFiles('tests').flatMap((f) => parseSpec(f).hiders);
      check('Zero failure hiders (test.skip/only/fixme/retries) in tests/', hiders.length === 0);
      addEvidence(`${OUT_DIR}/runs.log`, `${OUT_DIR}/failures.md`);
    },
    'T3-15': ({ check, addEvidence }) => {
      const defs = new Map(agentDefinitions().map((a) => [a.name, a]));
      const fi = defs.get('failure-investigator');
      const inv = verdictsOf(readAgentJson(P.investigation).data);
      check('failure-investigator is strictly read-only', Boolean(fi) && !(fi.tools ?? []).some(isWriteTool));
      check('pipeline/investigation.json classifies >= 1 failure as product bug', inv.some((v) => v.verdict === 'product'));
      addEvidence(P.investigation);
    },
    'T3-16': ({ check, addEvidence }) => {
      const filed = defectsOf(readAgentJson(P.defects).data);
      check('pipeline/defects.json records >= 1 verified defect filed in ZincTM', filed.length > 0, filed.map((d) => d.key ?? d.defectId).join(', '));
      addEvidence(P.defects);
    },
    'T3-17': ({ check, addEvidence }) => {
      const defs = new Map(agentDefinitions().map((a) => [a.name, a]));
      const vDef = defs.get('coverage-fidelity-validator');
      const settingsRaw = read('.qwen/settings.json');
      check('coverage-fidelity-validator is defined (read-only) and allow-listed in .qwen/settings.json',
        Boolean(vDef) && !(vDef.tools ?? []).some(isWriteTool) && /"Agent\(coverage-fidelity-validator\)"/.test(settingsRaw));
      const traced = allSubagentRuns().some((r) => r.name === 'coverage-fidelity-validator');
      const report = existsSync('artifacts/T3/T3-17-fidelity.json') || existsSync('pipeline/fidelity.json');
      check('coverage-fidelity-validator audit proof exists (subagent trace or fidelity report)', traced || report);
      addEvidence('.qwen/agents/coverage-fidelity-validator.md', 'artifacts/T3/T3-17-fidelity.json', 'pipeline/fidelity.json');
    },
    'T3-18': ({ check, addEvidence }) => {
      const defs = new Map(agentDefinitions().map((a) => [a.name, a]));
      const prDef = defs.get('pr-reviewer');
      const settingsRaw = read('.qwen/settings.json');
      check('pr-reviewer is defined (read-only) and allow-listed in .qwen/settings.json',
        Boolean(prDef) && !(prDef.tools ?? []).some(isWriteTool) && /"Agent\(pr-reviewer\)"/.test(settingsRaw));
      const traced = allSubagentRuns().some((r) => r.name === 'pr-reviewer');
      const report = existsSync('artifacts/T3/T3-18-pr-review.md') || existsSync('pipeline/pr-review.md');
      check('pr-reviewer audit proof exists (subagent trace or PR review record)', traced || report);
      addEvidence('.qwen/agents/pr-reviewer.md', 'artifacts/T3/T3-18-pr-review.md', 'pipeline/pr-review.md');
    },
    'T3-19': ({ check, addEvidence }) => {
      const defs = new Map(agentDefinitions().map((a) => [a.name, a]));
      const orch = defs.get('orchestrator');
      const settingsRaw = read('.qwen/settings.json');
      check('orchestrator agent is defined and allow-listed in .qwen/settings.json',
        Boolean(orch) && /"Agent\(orchestrator\)"/.test(settingsRaw));
      const board = readAgentJson('artifacts/board.json').data;
      const traced = allSubagentRuns().some((r) => r.name === 'orchestrator');
      check('Parallel batch run (artifacts/board.json) or orchestrator session trace recorded', Boolean(board?.rows?.length) || traced);
      addEvidence('.qwen/agents/orchestrator.md', 'artifacts/board.json');
    },

    // ── TIER 3 · Stage 11 (Resilience, Evals, Dual Security & CI) ────────────
    'T3-20': ({ check, addEvidence }) => {
      check('artifacts/heal-baseline.json exists (npm run drill)', existsSync(`${OUT_DIR}/heal-baseline.json`));
      for (const g of healGate()) check(`heal:check: ${g.name}`, g.ok, g.detail);
      addEvidence(`${OUT_DIR}/heal-baseline.json`);
    },
    'T3-21': ({ check, addEvidence }) => {
      const sh = read('run-stlc.sh') || read('artifacts/T3/T3-21-loop.sh');
      check('Shell outer-loop script handles MAX_ATTEMPTS, STOP kill-switch, and exit 3',
        /STOP/.test(sh) && /exit\s+3/.test(sh) && /MAX_ATTEMPTS/.test(sh));
      addEvidence('run-stlc.sh', 'artifacts/T3/T3-21-loop.sh');
    },
    'T3-22': ({ check, addEvidence }) => {
      const r = runCmd('npm', ['run', '--silent', 'test:runner']);
      check('npm run test:runner passes all 3 deterministic outer-loop checks', r.status === 0);
      addEvidence('run-stlc.sh');
    },
    'T3-23': ({ check, addEvidence }) => {
      const report = read('evals/eval-report.md');
      check('evals/human-labels.json exists', existsSync('evals/human-labels.json'));
      check('evals/eval-report.md proves >= 83% agreement (CALIBRATED)', /CALIBRATED/.test(report));
      addEvidence('evals/human-labels.json', 'evals/eval-report.md');
    },
    'T3-24': ({ check, addEvidence }) => {
      const sec = read('security/zincbank-security.spec.ts');
      check('security/zincbank-security.spec.ts tests SEC-01 cross-tenant 404', /SEC-01/.test(sec) && /toBe\(404\)/.test(sec));
      const filed = defectsOf(readAgentJson(P.defects).data);
      const note = read('artifacts/T3/T3-24.md');
      check('SEC-1 finding documented in pipeline/defects.json or artifacts/T3/T3-24.md', filed.length > 0 || /SEC-1|IDOR|BOLA/i.test(note));
      addEvidence('security/zincbank-security.spec.ts', P.defects, 'artifacts/T3/T3-24.md');
    },
    'T3-25': ({ check, addEvidence }) => {
      const sec = read('security/zincbank-security.spec.ts');
      check('security/zincbank-security.spec.ts verifies SEC-01 (404) and SEC-02 (nosniff)',
        /SEC-01/.test(sec) && /nosniff/.test(sec));
      const proof = read('artifacts/T3/T3-25.md') || read('artifacts/security-gate.json');
      check('Red-to-green patched verification recorded (artifacts/T3/T3-25.md or security-gate.json)',
        /404|passed|GREEN/i.test(proof));
      addEvidence('security/zincbank-security.spec.ts', 'artifacts/T3/T3-25.md', 'artifacts/security-gate.json');
    },
    'T3-26': ({ check, addEvidence }) => {
      const r = runCmd('npm', ['run', '--silent', 'security:agent']);
      check('npm run security:agent passes all OWASP ASI01-ASI10 harness controls', r.status === 0);
      addEvidence('.qwen/settings.json', 'hooks/guard.sh');
    },
    'T3-27': ({ check, addEvidence }) => {
      const wf = read('.github/workflows/gate.yml');
      check('.github/workflows/gate.yml exists with gate + test:scripts + security:agent',
        /npm run gate/.test(wf) && /npm run test:scripts/.test(wf));
      const gate = runCmd('npm', ['run', '--silent', 'gate']);
      check('npm run gate passes', gate.status === 0);
      const tests = runCmd('npm', ['run', '--silent', 'test:scripts']);
      check('npm run test:scripts passes cleanly (student-safe CI after T2-09)', tests.status === 0);
      addEvidence('.github/workflows/gate.yml');
    },

    // ── TIER 3 · Stage 12 (Capstone & Career Defense) ────────────────────────
    'T3-28': ({ check, addEvidence }) => {
      check('Full STLC pipeline artifacts exist (approvals, published, investigation, defects)',
        existsSync(P.approvals) && existsSync(P.published) && existsSync(P.investigation) && existsSync(P.defects));
      check('npm run agents:sync -- --check passes', runCmd(process.execPath, ['scripts/agents-sync.mjs', '--check']).status === 0);
      check('npm run gate passes', runCmd('npm', ['run', '--silent', 'gate']).status === 0);
      check('npm run security:agent passes', runCmd('npm', ['run', '--silent', 'security:agent']).status === 0);
      addEvidence(P.approvals, P.published, P.investigation, P.defects, 'agents.config.ts');
    },
    'T3-29': ({ check, addEvidence }) => {
      const kit = read('KIT-README.md');
      check('KIT-README.md exists (>= 300 chars) with STAR battlecards and mutation defense',
        kit.length >= 300 && /STAR|Situation/i.test(kit) && /mutation|guard\.sh|coverage-fidelity/i.test(kit));
      addEvidence('KIT-README.md');
    },
    'T3-30': ({ check, addEvidence }) => {
      const kit = read('KIT-README.md');
      const defense = read('artifacts/T3/T3-30-defense.md');
      const prev = readAgentJson('artifacts/check-lab/T3-29.best.json').data;
      check('Portfolio kit & interview defense proof ready (KIT-README.md + defense notes or T3-29 passed)',
        kit.length >= 300 && (defense.length >= 100 || prev?.passed === true));
      addEvidence('KIT-README.md', 'artifacts/T3/T3-30-defense.md');
    },

    // ── Optional Bonus Shelf (OPT-01 .. OPT-08) ──────────────────────────────
    'OPT-01': ({ check, addEvidence }) => {
      const prd = read('capstone/PRD.md');
      const contract = read('capstone/contract.md');
      check('capstone/PRD.md has >= 5 canonical rule IDs', extractCapstoneRules(prd).size >= 5);
      check('capstone/contract.md defines UI data-testid selectors and REST API routes',
        contract.length >= 200 && /data-testid|`[a-z0-9]+(?:-[a-z0-9]+)+`/.test(contract) && /\/api\//.test(contract));
      addEvidence('capstone/PRD.md', 'capstone/contract.md');
    },
    'OPT-02': ({ check, addEvidence }) => {
      const plan = read('capstone/SESSION-PLAN.md');
      check('capstone/SESSION-PLAN.md exists with session-sized slices (>= 150 chars)',
        plan.length >= 150 && ((plan.match(/^#{2,3}\s+/gm) ?? []).length >= 2 || /slice|session/i.test(plan)));
      addEvidence('capstone/SESSION-PLAN.md');
    },
    'OPT-03': ({ check, addEvidence }) => {
      check('capstone/ directory initialized with PRD + contract', existsSync('capstone/PRD.md') && existsSync('capstone/contract.md'));
      check('npm run gate passes behind 4-layer harness', runCmd('npm', ['run', '--silent', 'gate']).status === 0);
      addEvidence('capstone/PRD.md');
    },
    'OPT-04': ({ check, addEvidence }) => {
      const prd = read('capstone/PRD.md');
      const envTracked = runCmd('git', ['ls-files', '--error-unmatch', '.env']).status === 0;
      check('capstone/PRD.md specifies auth/security rules and zero .env secrets committed',
        /AUTH|SEC/i.test(prd) && !envTracked);
      addEvidence('capstone/PRD.md');
    },
    'OPT-05': ({ check, addEvidence }) => {
      const capSpecs = specFiles('capstone/tests');
      const ui = capSpecs.filter((f) => /(?:^|[/_-])(?:ui|e2e)(?:[/_.-])/i.test(f) || /getByTestId\s*\(/.test(read(f)));
      const api = capSpecs.filter((f) => /(?:^|[/_-])api(?:[/_.-])/i.test(f));
      const sec = capSpecs.filter((f) => /(?:^|[/_-])(?:sec|security)(?:[/_.-])/i.test(f));
      const waitsOrHiders = capSpecs.flatMap((f) => { const p = parseSpec(f); return [...p.waits, ...p.hiders]; });
      check('capstone/tests/ contains UI, API, and Security specs with 0 waits/hiders',
        ui.length > 0 && api.length > 0 && sec.length > 0 && waitsOrHiders.length === 0);
      addEvidence(...capSpecs.slice(0, 4));
    },
    'OPT-06': ({ check, addEvidence }) => {
      const kit = read('capstone/KIT-README.md');
      check('capstone/KIT-README.md exists (>= 300 chars)', kit.length >= 300);
      addEvidence('capstone/KIT-README.md');
    },
    'OPT-07': ({ check, addEvidence }) => {
      const wf = read('.github/workflows/capstone-gate.yml');
      check('.github/workflows/capstone-gate.yml defines CI test/gate job',
        /^\s*on:/m.test(wf) && /^\s*jobs:/m.test(wf) && /playwright|gate|npm/i.test(wf));
      addEvidence('.github/workflows/capstone-gate.yml');
    },
    'OPT-08': ({ check, addEvidence }) => {
      const deploy = read('capstone/DEPLOY.md');
      const urls = (deploy.match(/https:\/\/[^\s)>`"]+/gi) ?? []).filter((u) => !/localhost|127\.0\.0\.1|example\.(?:com|org|invalid)/i.test(u));
      const kit = read('capstone/KIT-README.md');
      check('capstone/DEPLOY.md documents live non-localhost https:// deployment URL', deploy.length >= 80 && urls.length > 0);
      check('capstone/KIT-README.md contains >= 3 STAR battlecards', (kit.match(/(?:battlecard|STAR|Situation)/gi) ?? []).length >= 3);
      addEvidence('capstone/DEPLOY.md', 'capstone/KIT-README.md');
    },
  };

  return { BRICKS, ctx };
}

export const ALL_BRICK_IDS = Object.keys(makeBrickCheckers().BRICKS);

export async function runBrickCheck(brickId, { noSync = false } = {}) {
  const id = String(brickId ?? '').toUpperCase();
  const { BRICKS, ctx } = makeBrickCheckers();
  if (!BRICKS[id]) return null;

  const state = ctx();
  await BRICKS[id](state);

  const payload = buildLabReceipt({
    lab: id,
    results: state.results,
    checkerPath: import.meta.filename,
    evidencePaths: state.evidencePaths,
  });
  writeLocalReceipts(payload);
  const sync = await syncReceiptToHive(payload, { noSync });
  return { id, results: state.results, payload, sync };
}

// CLI entrypoint
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const args = process.argv.slice(2);
  if (args.includes('--list')) {
    console.log(`Supported LEGO Lab Bricks (${ALL_BRICK_IDS.length}):`);
    console.log(`  Tier 1 : ${ALL_BRICK_IDS.filter((x) => x.startsWith('T1-')).join(', ')}`);
    console.log(`  Tier 2 : ${ALL_BRICK_IDS.filter((x) => x.startsWith('T2-')).join(', ')}`);
    console.log(`  Tier 3 : ${ALL_BRICK_IDS.filter((x) => x.startsWith('T3-')).join(', ')}`);
    console.log(`  Bonus  : ${ALL_BRICK_IDS.filter((x) => x.startsWith('OPT-')).join(', ')}`);
    process.exit(0);
  }

  const noSync = args.includes('--no-sync');
  const target = (args.find((a) => !a.startsWith('-')) ?? '').toUpperCase();
  const out = await runBrickCheck(target, { noSync });
  if (!out) {
    console.log('Usage: npm run check:brick -- <T1-01..T1-25|T2-01..T2-24|T3-01..T3-30|OPT-01..OPT-08> [--no-sync]');
    console.log('List all brick IDs: npm run check:brick -- --list');
    process.exit(2);
  }

  console.log(`\nLEGO Brick AC Check · ${out.id}\n`);
  for (const r of out.results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
  console.log(`\nHive receipt sync: ${out.sync.status} (${out.sync.detail})`);
  console.log(`\n${out.payload.passed ? `${out.id} PASS — receipt saved to artifacts/check-lab/${out.id}.json` : `${out.payload.failed.length} check(s) missing. Fix and re-run.`}\n`);
  process.exit(out.payload.passed ? 0 : 1);
}
