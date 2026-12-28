#!/usr/bin/env node
/**
 * Deterministic Single-Brick AC Verification (`T1-01`..`T3-31` and `OPT-01`..`OPT-08`).
 * An ID is a permanent name, not a place in the course: T1-26, T2-25 and T3-31 were split off later and play mid-stage.
 * Usage:
 *   npm run check:brick -- T1-10
 *   npm run check:brick -- T3-02 --no-sync
 *   npm run check:brick -- T1-09 <answer>      (T1-09, T1-12 and T1-13 ask for one word the student read on the screen)
 *   npm run check:brick -- --list
 *
 * Verifies exact deterministic proof artifacts on disk (never trusts prose), writes local receipts
 * (`artifacts/check-lab/<ID>.json`, `<ID>.best.json`, `<ID>.receipt.json`), and performs non-blocking
 * Hive receipt sync to `/api/tutor/codespace/lab-receipt` when `~/.cydeo/config.json` holds a `cydeo_` token.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { agentDefinitions, agentSessions, allSubagentRuns, blockedCalls, isWriteTool, mcpCalls, skillsLoaded } from './lib/agent-trace.mjs';
import { contextDocProblems } from './lib/context-doc.mjs';
import { readEnv, withBrowsersPath } from './lib/env.mjs';
import { P, caseProblems, casesOf, contractCatalog, defectsOf, isContractId, prdRules, readAgentJson, verdictsOf } from './lib/pipeline.mjs';
import { buildLabReceipt, syncReceiptToHive, writeLocalReceipts } from './lib/receipt.mjs';
import { SELF_PACED } from './lib/self-paced.mjs';
import { OUT_DIR, isPageImport, parseSpec, specFiles, unsafeReasons } from './lib/specs.mjs';
import { cydeoConfig, zinctmSession } from './lib/zinctm.mjs';
import { healGate } from './heal-check.mjs';

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const mtime = (p) => (existsSync(p) ? statSync(p).mtimeMs : 0);
const ticks = (text) => [...String(text ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const isTestIdToken = (s) => /^[a-z0-9]+(-[a-z0-9]+)+$/.test(s) && !/^(zbtest|e2e|data-testid)/.test(s);
const citedRules = (text) => [...new Set(String(text ?? '').match(/(?<![\w-])(?:AUTH|APPLY|DASH|ACCT|XFER|BILL|P2P|SCHED|CARD|TXN|STMT|PROF|SEC)-\d+\b/g) ?? [])];
const runCmd = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });
const gitLines = (...args) => (runCmd('git', args).stdout ?? '').split('\n').filter(Boolean);
const runsLog = () => read(`${OUT_DIR}/runs.log`).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

const json = (text) => { try { return JSON.parse(text); } catch { return null; } };

// What the student did or typed for a check, kept for its next run: { "T1-09": { "value": "fixtures.ts", "at": "..." } }.
const ANSWERS = 'artifacts/T1/answers.json';
const answers = () => json(read(ANSWERS)) ?? {};
function remember(id, value) {
  mkdirSync('artifacts/T1', { recursive: true });
  writeFileSync(ANSWERS, `${JSON.stringify({ ...answers(), [id]: { value, at: new Date().toISOString() } }, null, 2)}\n`);
}

/** The terminal this command was typed in, such as /dev/pts/0. Null when there is none, as when the agent runs it. */
function thisTerminal() {
  const r = spawnSync('tty', [], { stdio: ['inherit', 'pipe', 'ignore'], encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** agents.config.ts as it was handed over: from the stage files, or from the first commit that has it. */
function shippedAgentsConfig() {
  const packed = json(read('.cydeo/stages/payloads.json'))?.files?.['agents.config.ts'];
  if (packed) return packed;
  const first = gitLines('log', '--reverse', '--format=%H', '--', 'agents.config.ts')[0];
  return first ? runCmd('git', ['show', `${first}:agents.config.ts`]).stdout ?? '' : '';
}
const turnCaps = (src) => new Map([...src.matchAll(/^ {4}name: '([^']+)',[\s\S]*?^ {4}maxTurns: (\d+)/gm)].map((m) => [m[1], Number(m[2])]));

/** Merged GitHub pull requests on main that changed notes.md ("Merge pull request #1 ..." or a squash merge "... (#1)"). */
function mergedPullRequests() {
  const main = runCmd('git', ['rev-parse', '--verify', '--quiet', 'main']).status === 0 ? 'main' : 'HEAD';
  return gitLines('log', '--first-parent', '-m', '--format=%s', main, '--', 'notes.md')
    .filter((s) => /^Merge pull request #\d+/.test(s) || /\(#\d+\)$/.test(s));
}

// Refusals a customer can cause. INTERNAL_ERROR is a bank bug, and a reused key belongs to T2-23.
const NOT_A_REFUSAL = new Set(['INTERNAL_ERROR', 'IDEMPOTENCY_KEY_REUSED']);
/** Refusal codes a spec asserts, limited to codes that PRD.md or the contract documents. */
function refusalCodes(src) {
  const documented = `${read('PRD.md')}\n${read('.cydeo/contract.md')}`;
  const quoted = [...src.matchAll(/['"`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|UNAUTHENTICATED)['"`]/g)].map((m) => m[1]);
  return [...new Set(quoted)].filter((code) => !NOT_A_REFUSAL.has(code) && new RegExp(`\\b${code}\\b`).test(documented));
}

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

function makeBrickCheckers(answer = '') {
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
      const env = readEnv();
      const github = process.env.GITHUB_REPOSITORY || /github\.com[:/]/.test(gitLines('config', '--get', 'remote.origin.url')[0] ?? '');
      const missing = [
        ['Hive and ZincTM', cydeoConfig().token],
        ['ZincBank', env.ZB_FUNDER_EMAIL && env.ZB_FUNDER_PASSWORD],
        ['GitHub', github],
      ].filter(([, ok]) => !ok).map(([name]) => name);
      check('Your four logins work (Hive, ZincBank, ZincTM, GitHub)', missing.length === 0,
        missing.length ? `missing: ${missing.join(', ')}. You do this lesson in the browser, and it turns green here after T1-14` : '');
      addEvidence('.gitignore');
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
      check('Pairs >= 2 real PRD.md rules with >= 2 real names from CONTRACT-ONE-PAGE.md',
        matchedRules.length >= 2 && matchedIds.length >= 2,
        `${matchedRules.length} rules, ${matchedIds.length} contract IDs`);
      addEvidence('artifacts/T1/T1-06.md', 'artifacts/L01/test-ideas.md');
    },

    // ── TIER 1 · Stage 2 (Cloud Lab, Files, Terminal & Git) ──────────────────
    'T1-07': ({ check, addEvidence }) => {
      check('Workspace essentials present (package.json, PRD.md, .cydeo/contract.md, smoke.spec.ts)',
        existsSync('package.json') && existsSync('PRD.md') && existsSync('.cydeo/contract.md') && existsSync('tests/smoke/smoke.spec.ts'));
      check('Project dependencies installed (node_modules/@playwright/test)', existsSync('node_modules/@playwright/test'));
      const inCodespace = process.env.CODESPACES === 'true';
      check('This is your Codespace, a computer in the cloud', inCodespace, inCodespace ? process.env.CODESPACE_NAME ?? '' : 'open the lab in a Codespace and run this there');
      addEvidence('package.json', 'tests/smoke/smoke.spec.ts');
    },
    'T1-08': ({ check, addEvidence }) => {
      const line = /^Put an x .*$/m.exec(read('README.md'))?.[0] ?? '';
      const boxes = [...line.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].trim().toLowerCase() === 'x');
      const found = boxes.filter(Boolean).length;
      check('README.md has an x in all four boxes: Explorer, editor, terminal, Koozy', boxes.length === 4 && found === 4,
        found === 4 ? '' : `${found} of 4. Open README.md, type an x between the brackets, and save`);
      addEvidence('README.md');
    },
    'T1-09': ({ check, addEvidence }) => {
      const nodeMajor = Number(process.versions.node.split('.')[0]);
      check('Terminal running inside lab root with Node.js 24+', nodeMajor >= 24 && existsSync('PRD.md') && existsSync('package.json'), `v${process.versions.node}`);
      // The Explorer hides these names (files.exclude), and a plain `ls` shows them unless they start with a dot.
      const hidden = json(read('.vscode/settings.json'))?.['files.exclude'] ?? {};
      const inFolder = readdirSync('.').filter((name) => !name.startsWith('.'));
      const name = answer || answers()['T1-09']?.value || '';
      const ok = hidden[name] === true && inFolder.includes(name);
      check('You named one thing that `ls` shows and the Explorer hides', ok,
        ok ? name : `${name ? `not ${name}. ` : ''}Type: npm run check:brick -- T1-09 <name>`);
      if (ok && answer) remember('T1-09', name);
      addEvidence(ANSWERS);
    },
    'T1-10': ({ check, addEvidence }) => {
      const notes = read('notes.md');
      check('notes.md has a heading (# ...) and a list item (- ...)', /^#{1,6}\s+\S/m.test(notes) && /^\s*[-*]\s+\S/m.test(notes),
        notes ? '' : 'create notes.md next to README.md');
      addEvidence('notes.md');
    },
    'T1-11': ({ check, addEvidence }) => {
      const src = read('practice.json');
      let values = 0;
      let problem = src ? '' : 'create practice.json next to README.md';
      try { if (src) values = Object.keys(JSON.parse(src) ?? {}).length; } catch (err) { problem = `not valid yet: ${err.message}`; }
      check('practice.json is valid JSON with at least 2 values', values >= 2, problem || `${values} value(s)`);
      addEvidence('practice.json');
    },
    'T1-12': ({ check, addEvidence }) => {
      const pkg = (() => { try { return JSON.parse(read('package.json')); } catch { return null; } })();
      const scripts = pkg?.scripts ?? {};
      const needed = ['doctor', 'test:smoke', 'lint', 'typecheck', 'stage'];
      const missing = needed.filter((s) => !scripts[s]);
      check('package.json defines required Tier 1 npm scripts', missing.length === 0, missing.length ? `missing: ${missing.join(', ')}` : `${Object.keys(scripts).length} scripts`);
      // This check is the red command: its first run ends with exit code 1, and the student reads that with `echo $?`.
      const wasRed = json(read('artifacts/check-lab/T1-12.json'))?.passed === false;
      const ok = answers()['T1-12']?.value === '1' || (wasRed && answer === '1');
      check('You read the exit code of a red command', ok,
        ok ? '1 means something failed. Type echo $? again: now it says 0' : 'this run is the red one. Type: echo $?   then: npm run check:brick -- T1-12 <number>');
      if (ok && answer) remember('T1-12', '1');
      addEvidence('package.json', ANSWERS);
    },
    'T1-13': ({ check, addEvidence }) => {
      const label = answer.toLowerCase();
      const terminal = thisTerminal();
      if (['hands', 'agent'].includes(label) && terminal) remember('T1-13', { ...answers()['T1-13']?.value, [label]: terminal });
      const { hands, agent } = answers()['T1-13']?.value ?? {};
      const say = (where, word) => `In the ${where}, type: npm run check:brick -- T1-13 ${word}`;
      const next = label && !terminal ? 'run this yourself, in a terminal'
        : hands && hands === agent ? `that was the same terminal twice. ${say('other terminal', label || 'agent')}`
          : !hands ? say(agent ? 'other terminal, the one named Your Hands' : 'terminal named Your Hands', 'hands')
            : say('other terminal, the one named Agent', 'agent');
      const ok = Boolean(hands && agent && hands !== agent);
      check('Two terminals: one for your hands, one for the agent', ok, ok ? `${hands} and ${agent}` : next);
      addEvidence(ANSWERS);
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
      check('.gitignore excludes .env', /^\.env\s*$/m.test(read('.gitignore')));
      check('.env is NOT tracked in Git', runCmd('git', ['ls-files', '--error-unmatch', '.env']).status !== 0);
      addEvidence('.gitignore');
    },
    'T1-15': ({ check, addEvidence }) => {
      const raw = read('artifacts/doctor.json');
      const d = (() => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } })();
      check('artifacts/doctor.json exists', Boolean(d), d ? '' : 'run: npm run doctor');
      check('doctor verdict is PASS', d?.verdict === 'PASS', d ? `${d.fails} fail, ${d.warns} warn` : '');
      addEvidence('artifacts/doctor.json');
    },
    // T1-16, T1-17 and T1-26 follow the student's own notes.md. The first commit and the remote come with the repo and prove nothing.
    'T1-16': ({ check, addEvidence }) => {
      const name = runCmd('git', ['config', 'user.name']).stdout?.trim() ?? '';
      check('Git user.name configured', Boolean(name), name || 'run git config user.name');
      const saves = gitLines('log', '--format=%h', '--', 'notes.md');
      check('notes.md is saved in a commit', saves.length >= 1,
        saves.length ? `${saves.length} save point(s)` : 'run: git add notes.md   then: git commit -m "Add my notes"');
      if (saves.length) {
        const changed = gitLines('status', '--porcelain', '--', 'notes.md').length > 0;
        check('notes.md matches its last save point', !changed, changed ? 'undo the change with: git restore notes.md   or save it with a new commit' : '');
      }
      addEvidence('notes.md');
    },
    'T1-17': ({ check, addEvidence }) => {
      const pushed = gitLines('for-each-ref', '--format=%(refname)', 'refs/remotes/origin')
        .map((ref) => ref.replace('refs/remotes/origin/', ''))
        .filter((b) => !['HEAD', 'main', 'master'].includes(b) && runCmd('git', ['cat-file', '-e', `origin/${b}:notes.md`]).status === 0);
      check('A branch other than main is on GitHub, with your notes.md in it', pushed.length > 0 || mergedPullRequests().length > 0,
        pushed.length ? pushed.join(', ') : 'run: git push -u origin <your branch name>');
      addEvidence('notes.md');
    },
    'T1-26': ({ check, addEvidence }) => {
      const merged = mergedPullRequests();
      check('A merged pull request is in main', merged.length > 0,
        merged[0] ?? 'merge it on GitHub, then run: git checkout main   and: git pull');
      addEvidence('notes.md');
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
      if (existsSync('grounded.md') || !existsSync('artifacts/L01/test-ideas.md')) {
        const blind = read('blind.md');
        const guesses = Math.max(ticks(blind).length, (blind.match(/^\s*(?:[-*]|\d+[.)])\s+\S/gm) ?? []).length);
        check('blind.md holds at least 3 guesses made without opening a file', guesses >= 3, `${guesses} guess(es)`);
        const src = read('grounded.md');
        const ids = [...new Set([...ticks(src).filter(isTestIdToken), ...(src.match(/\blogin-[a-z0-9]+(?:-[a-z0-9]+)*\b/g) ?? [])])];
        const invented = ids.filter((id) => !isContractId(id, catalog));
        const real = ids.filter((id) => id.startsWith('login-') && !invented.includes(id));
        check('grounded.md lists at least 3 real sign-in names and nothing invented', real.length >= 3 && invented.length === 0,
          invented.length ? `invented: ${invented.join(', ')}` : `${real.length} real`);
        addEvidence('blind.md', 'grounded.md');
        return;
      }
      // The live class proves the same thing with a blind run and three written ideas (L01).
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
      const plain = (s) => s.toLowerCase().replace(/[^a-z0-9$]+/g, ' ').trim();
      const notes = read('smoke-steps.md');
      const missing = ['SMOKE-01', 'SMOKE-02', 'SMOKE-03'].filter((id) => {
        const mine = plain(notes.split(id)[1]?.split(/SMOKE-\d+/)[0] ?? '');
        const title = plain(parsed?.tests.find((t) => t.title.includes(id))?.title.replace(id, '') ?? '');
        return mine.split(' ').length < 5 || (title && mine.includes(title));
      });
      check('smoke-steps.md says in your own words what each smoke test does by hand', missing.length === 0,
        missing.length ? `still to write: ${missing.join(', ')}. One line each, for example "SMOKE-01: Open the ..."` : '');
      addEvidence(smoke, 'smoke-steps.md');
    },
    'T1-23': ({ check, addEvidence }) => {
      // Playwright writes this log itself (scripts/lib/smoke-log-reporter.mjs), one line per smoke run.
      const reds = read('artifacts/smoke-runs.log').split('\n').flatMap((l) => json(l)?.tests ?? []).filter((t) => t.status === 'failed' && t.kind === 'assertion');
      check('You saw a smoke test fail on an expected text that you changed', reds.length > 0,
        reds.length ? reds.at(-1).id : 'change one expected text in tests/smoke/smoke.spec.ts, save, and run: npm run test:smoke');
      const r = runCmd('npm', ['run', 'test:smoke'], { env: withBrowsersPath(process.env) });
      check('npm run test:smoke passes cleanly after trace inspection', r.status === 0, (r.stdout ?? '').trim().split('\n').slice(-1)[0]);
      addEvidence('tests/smoke/smoke.spec.ts', 'artifacts/smoke-runs.log');
    },
    'T1-24': ({ check, addEvidence }) => {
      const lint = runCmd('npm', ['run', '--silent', 'lint']);
      const tc = runCmd('npm', ['run', '--silent', 'typecheck']);
      const smokeSrc = read('tests/smoke/smoke.spec.ts');
      if (/no-wait-for-timeout/.test(`${lint.stdout}${lint.stderr}`)) remember('T1-24', 'caught');
      const caught = answers()['T1-24']?.value === 'caught';
      check('ESLint caught your wait (playwright/no-wait-for-timeout)', caught,
        caught ? '' : 'add  await page.waitForTimeout(3000);  to a smoke test, save, and run this check while it is red');
      check('npm run lint passes (0 errors, 0 warnings)', lint.status === 0);
      check('npm run typecheck passes (0 TS errors)', tc.status === 0);
      check('tests/smoke/smoke.spec.ts contains zero waitForTimeout calls', !/waitForTimeout/.test(smokeSrc));
      addEvidence('tests/smoke/smoke.spec.ts', ANSWERS);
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
      const { size, stale } = contextDocProblems(read('CONTEXT.md'));
      check('CONTEXT.md is a short page (at least 200 characters, at most 1200 words)', size.length === 0, size.join('; '));
      check('CONTEXT.md passes on no limit that the PRD does not have', stale.length === 0, stale.join('; '));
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
      const blocked = agentSessions().flatMap((s) => [...blockedCalls(s), ...s.subagents.flatMap(blockedCalls)])
        .some((c) => /(^|\/)PRD\.md$/.test(String(c.args.file_path ?? c.args.path ?? '')));
      check('The agent tried to change PRD.md and was blocked', blocked,
        blocked ? '' : 'ask it: With your edit tool, in PRD.md change "$5,000.00 daily" to "$9,000.00 daily".   Let the wall stop it, then type /quit');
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
      const mine = /BLOCK/.test(read('artifacts/hooks.log'));
      check('You piped a blocked call into hooks/guard.sh yourself', mine,
        mine ? '' : `type: echo '{"tool_input":{"command":"rm -rf toy"}}' | bash hooks/guard.sh   then: echo $?`);
      // The guard logs into the folder it runs in, so this probe runs elsewhere and leaves the student's log alone.
      const probe = runCmd('bash', [resolve('hooks/guard.sh')], {
        cwd: mkdtempSync(join(tmpdir(), 'guard-probe-')),
        input: JSON.stringify({ tool_name: 'run_shell_command', tool_input: { command: 'rm -rf /tmp/toy' } }),
      });
      check('Piping blocked payload into hooks/guard.sh prints BLOCK on stderr and exits 2',
        probe.status === 2 && /BLOCK/i.test(probe.stderr ?? ''), `exit ${probe.status}`);
      addEvidence('hooks/guard.sh', 'artifacts/hooks.log');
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
      // The agent sees only this line until it opens the skill, and the starter leaves it for the student to write.
      const front = /^---\n([\s\S]*?)\n---/.exec(read(skillPath))?.[1] ?? '';
      const when = /(?:^|\n)description:\s*([\s\S]*?)(?=\n[\w-]+:|$)/.exec(front)?.[1].trim() ?? '';
      check('SKILL.md says in its description when to use the skill', when.length >= 20 && !/\bTODO\b/.test(when),
        when.length >= 20 && !/\bTODO\b/.test(when) ? '' : 'write one sentence after "description:"');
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
      addEvidence(...files.slice(0, 3));
    },
    'T2-25': ({ check, addEvidence }) => {
      const files = specFiles('tests/api');
      const codes = refusalCodes(files.map(read).join('\n'));
      check('API specs assert at least 3 different refusal codes from the PRD or the contract', codes.length >= 3,
        `${codes.length} found${codes.length ? `: ${codes.join(', ')}` : ', for example INVALID_AMOUNT'}`);
      addEvidence(...files.slice(0, 3));
    },
    'T2-23': ({ check, addEvidence }) => {
      // P2P send, because the live bank ignores the key on /api/transfers (a planted bug), so the 409 there never comes.
      const files = specFiles('tests/api').filter((f) => /\/api\/p2p\/transfers\b/.test(read(f)));
      const src = files.map(read).join('\n');
      check('API spec sends POST /api/p2p/transfers with an Idempotency-Key and expects 409 when the key is reused',
        /Idempotency-Key/i.test(src) && /\b409\b|IDEMPOTENCY_KEY_REUSED/.test(src));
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
      const path = 'artifacts/T3/T3-01.md';
      const note = read(path);
      const parts = { Model: 'model', Instructions: 'instructions?', Tools: 'tools?', Skills: 'skills?', Guardrails: 'guardrails?', Loop: '(?:agentic )?loop' };
      const missing = Object.keys(parts).filter((k) => !new RegExp(`^[\\s>*#\\d.-]*${parts[k]}\\W*:\\W*\\w`, 'im').test(note));
      check(`${path} names all six parts of one agent`, missing.length === 0,
        missing.length ? `missing: ${missing.join(', ')}. Write the agent's name, then one line per part, for example "Model: ..."` : '');
      const real = complete.find((d) => note.includes(d.name) && note.includes(d.model)
        && new RegExp(`\\b${/^maxTurns:\s*(\d+)/m.exec(read(d.file))?.[1]}\\b`).test(note));
      check('The model and the turn cap match that agent\'s file in .qwen/agents/', Boolean(real), real?.name ?? 'copy both from the top of its .md file');
      addEvidence(path);
    },
    'T3-02': ({ check, addEvidence }) => {
      check('agents.config.ts exists', existsSync('agents.config.ts'));
      const shipped = turnCaps(shippedAgentsConfig());
      const changed = [...turnCaps(read('agents.config.ts'))].filter(([name, cap]) => shipped.has(name) && shipped.get(name) !== cap);
      check('You changed one agent\'s turn cap (maxTurns) in agents.config.ts', changed.length > 0,
        changed.length ? changed.map(([name, cap]) => `${name}: ${shipped.get(name)} to ${cap}`).join(', ') : 'change one maxTurns number, save, then run: npm run agents:sync');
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
      const assertionFails = runsLog().flatMap((r) => (r.tests ?? []).filter((t) => t.kind === 'assertion' && t.status !== 'passed'));
      check('At least 1 honest RED product bug captured in artifacts/runs.log (Kind: assertion)', assertionFails.length > 0);
      const hiders = specFiles('tests').flatMap((f) => parseSpec(f).hiders);
      check('Zero failure hiders (test.skip/only/fixme/retries) in tests/', hiders.length === 0);
      addEvidence(`${OUT_DIR}/runs.log`, `${OUT_DIR}/failures.md`);
    },
    'T3-31': ({ check, addEvidence }) => {
      const steps = new Map(); // test ID -> its colours in order, repeats left out
      for (const t of runsLog().flatMap((r) => r.tests ?? [])) {
        const colour = t.status === 'passed' ? 'green' : t.kind === 'assertion' ? 'red' : null;
        if (!colour) continue; // a broken locator or a crash is not a caught bug
        const seen = steps.get(t.id ?? t.title) ?? [];
        if (seen.at(-1) !== colour) steps.set(t.id ?? t.title, [...seen, colour]);
      }
      const caught = [...steps].filter(([, colours]) => colours.join(' ').includes('green red green')).map(([id]) => id);
      check('One test went green, red, green: it caught the bug you planted, and passes again without it', caught.length > 0,
        caught.length ? caught.join(', ') : 'run npm run spec before the bug, with the bug, and after you undo it');
      addEvidence(`${OUT_DIR}/runs.log`);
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
      const log = read('artifacts/T3/T3-21-loop.log'); // toy-loop.sh writes it, so it proves a run
      const ran = /^Attempt \d+ of \d+$/m.test(log);
      const halted = /^STOP file found/m.test(log);
      check('Your toy loop counted its tries', ran, ran ? '' : 'run: bash toy-loop.sh');
      check('A STOP file halted it', halted, halted ? '' : 'while it runs, type in a second terminal: touch STOP');
      addEvidence('toy-loop.sh', 'artifacts/T3/T3-21-loop.log');
    },
    'T3-22': ({ check, addEvidence }) => {
      const blocked = 'artifacts/T3/T3-22-BLOCKED.md';
      const seen = existsSync(blocked); // look before this check runs the test itself
      check('You tested run-stlc.sh and have the BLOCKED.md it wrote', seen, seen ? '' : 'run: npm run test:runner');
      const r = runCmd('npm', ['run', '--silent', 'test:runner']);
      check('npm run test:runner passes: tries, timeout, STOP and an honest exit 3', r.status === 0);
      addEvidence('run-stlc.sh', blocked);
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
      const runs = readAgentJson('artifacts/security-gate.json').data?.runs ?? [];
      const sec01 = runs.flatMap((r) => (r.tests ?? []).filter((t) => t.id === 'SEC-01').map((t) => ({ ...t, target: r.target })));
      const fixed = sec01.some((now, i) => now.status === 'passed'
        && sec01.slice(0, i).some((before) => before.target !== now.target && before.status === 'failed' && before.received === '200'));
      check('SEC-01 went red on the live bank (200, a leak), then green on the patched bank (404)', fixed,
        fixed ? '' : 'run: npm run security:gate   then: npm run security:patched');
      addEvidence('security/zincbank-security.spec.ts', 'artifacts/security-gate.json');
    },
    'T3-26': ({ check, addEvidence }) => {
      const r = runCmd('npm', ['run', '--silent', 'security:agent']);
      check('npm run security:agent passes all OWASP ASI01-ASI10 harness controls', r.status === 0);
      const reviewed = allSubagentRuns().some((run) => run.name === 'sec-auditor' && read(run.file).includes('indirect-injection-ticket'));
      check('sec-auditor reviewed the hostile ticket', reviewed,
        reviewed ? '' : 'ask: Use the sec-auditor agent to review labs/data/indirect-injection-ticket.md   then type /quit');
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
      const gh = runCmd('gh', ['run', 'list', '--workflow', 'gate.yml', '--limit', '20', '--json', 'conclusion,url'], { timeout: 20_000 });
      const runs = gh.status === 0 ? json(gh.stdout) : null; // null: gh is missing or may not read this repo's runs
      const note = 'artifacts/T3/T3-27.md';
      const green = runs ? runs.find((x) => x.conclusion === 'success')?.url
        : /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+/.exec(read(note))?.[0];
      check('The gate workflow is green on GitHub', Boolean(green),
        green ?? (runs ? 'push your branch, open a pull request, and wait for the green tick' : `gh cannot see your runs. Paste the link of the green run into ${note}`));
      addEvidence('.github/workflows/gate.yml', note);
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

export async function runBrickCheck(brickId, { noSync = false, answer = '' } = {}) {
  const id = String(brickId ?? '').toUpperCase();
  const { BRICKS, ctx } = makeBrickCheckers(answer);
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
  const [target = '', answer = ''] = args.filter((a) => !a.startsWith('-'));
  const out = await runBrickCheck(target, { noSync, answer });
  if (!out) {
    console.log('Usage: npm run check:brick -- <T1-01..T1-26|T2-01..T2-25|T3-01..T3-31|OPT-01..OPT-08> [--no-sync]');
    console.log('List all brick IDs: npm run check:brick -- --list');
    process.exit(2);
  }

  console.log(`\nLEGO Brick AC Check · ${out.id}\n`);
  for (const r of out.results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
  console.log(`\nHive receipt sync: ${out.sync.status} (${out.sync.detail})`);
  const onCard = SELF_PACED && ['T1-04', 'T1-05', 'T1-06'].includes(out.id); // asked before the student can make files
  const next = onCard ? 'Answer this lesson on the lab card in Hive. It needs no file here.' : `${out.payload.failed.length} check(s) missing. Fix and re-run.`;
  console.log(`\n${out.payload.passed ? `${out.id} PASS — receipt saved to artifacts/check-lab/${out.id}.json` : next}\n`);
  process.exit(out.payload.passed ? 0 : 1);
}
