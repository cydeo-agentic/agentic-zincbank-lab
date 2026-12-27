#!/usr/bin/env node
/**
 * Gate + Run ZincBank Playwright specs.
 * Usage:
 *   npm run spec -- login              (gate + run tests/login.spec.ts against cases/login.json)
 *   npm run spec -- transfers          (gate + run tests/transfers.spec.ts against cases/transfers.json)
 *   npm run spec -- L06                (gate + run tests/lab/L06/*.spec.ts against pipeline/approvals.json)
 *   npm run spec                       (gate + run all specs in tests/ except smoke)
 *
 * Checks BEFORE Playwright executes a single line:
 *   1. Safety     imports ONLY '../fixtures', '../pages/*', '@playwright/test', or 'zod'; zero machine access (specs + imported POMs)
 *   2. Contract   every getByTestId / [data-testid^="..."] in specs and imported POMs exists in .cydeo/contract.md
 *   3. Locators   zero CSS/XPath/getByRole/getByText/getByLabel; zero waitForTimeout, networkidle, page.goto, test.only, blanket skip
 *   4. Integrity  every approved case has one test with its exact expected values unchanged and every required test ID touched (directly or via POM)
 *
 * Outputs (never overwritten for failures):
 *   artifacts/status/<target>.json       gate verdict, pass/fail list, NEEDS REVIEW flags
 *   artifacts/evidence/<runId>/<slug>/   permanent trace.zip, screenshot.png, error-context.md
 *   artifacts/failures.md                human & agent-readable triage report (Kind: assertion | locator); when the gate
 *                                        stops a run on a test ID missing from the contract, one Kind: locator entry per test
 *   artifacts/failures.prev.md           the last failure triage, kept when a green run rewrites failures.md
 *   artifacts/runs.log                   append-only JSONL run history
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { withBrowsersPath } from './lib/env.mjs';
import { P, casesOf, contractCatalog, readAgentJson } from './lib/pipeline.mjs';
import { OUT_DIR, failureKind, parsePomStructure, parseSpec, pomCoverageForBlock, reportTests, resolvePomImports, specFiles, unsafeReasons } from './lib/specs.mjs';

const ROOT = join(import.meta.dirname, '..');
const targetArg = process.argv[2] ?? '';
const areas = existsSync('cases') ? readdirSync('cases').filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() : [];

if (targetArg && !/^[a-zA-Z0-9._-]+$/.test(targetArg)) {
  console.log(`Refused target "${targetArg}". Pass an area (${areas.join(', ')}), a lab folder (e.g. L06), or omit for all specs.`);
  process.exit(1);
}

const isArea = areas.includes(targetArg);
const label = targetArg || 'all';

let targets;
if (isArea) {
  targets = [join('tests', `${targetArg}.spec.ts`)];
} else if (targetArg && existsSync(join('tests', 'lab', targetArg))) {
  targets = specFiles(join('tests', 'lab', targetArg));
} else if (targetArg) {
  targets = specFiles('tests').filter((f) => f.toLowerCase().includes(targetArg.toLowerCase()));
} else {
  targets = specFiles('tests');
}

mkdirSync(join(OUT_DIR, 'status'), { recursive: true });
mkdirSync(join(OUT_DIR, 'results'), { recursive: true });
mkdirSync(join(OUT_DIR, 'history'), { recursive: true });

const FAILURES = join(OUT_DIR, 'failures.md');
const PREV_FAILURES = join(OUT_DIR, 'failures.prev.md');
/**
 * Only a green run calls this: before failures.md loses a real run's failure triage, keep it in failures.prev.md.
 * A gate-stop file (nothing ran) is never copied, and gate stops never touch failures.prev.md, so an earlier
 * assertion triage survives any number of gate stops.
 */
function keepTriage() {
  if (!existsSync(FAILURES)) return;
  const text = readFileSync(FAILURES, 'utf8');
  if (/^- Kind: /m.test(text) && !/^GATE STOPPED:/m.test(text)) copyFileSync(FAILURES, PREV_FAILURES);
}

const runId = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const statusPath = join(OUT_DIR, 'status', `${label}.json`);
const status = { area: label, ranAt: new Date().toISOString(), gate: 'fail', problems: [], tests: [], cases: 0, review: [] };
const save = () => writeFileSync(statusPath, JSON.stringify(status, null, 2) + '\n');

if (!targets.length || (isArea && !existsSync(targets[0]))) {
  status.problems.push(isArea ? `tests/${targetArg}.spec.ts does not exist yet` : `No specs matched "${label}" in tests/`);
  save();
  console.log(`GATE FAIL: ${status.problems[0]}`);
  process.exit(1);
}

const catalog = contractCatalog();
const problems = status.problems;
const blockHash = {};
const locatorStops = []; // gate problems caused by a test ID that is not in .cydeo/contract.md

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}
/** Up to 3 contract IDs nearest to a stale one, preferring the same area (login-..., transfer-...). */
function closestIds(id) {
  const pool = [...catalog.staticIds, ...[...catalog.prefixes].map((p) => `${p}-{...}`)].filter((c) => c.includes('-'));
  const area = pool.filter((c) => c.split('-')[0] === id.split('-')[0]);
  return (area.length ? area : pool).map((c) => [c, editDistance(id, c)]).sort((x, y) => x[1] - y[1] || x[0].localeCompare(y[0])).slice(0, 3).map(([c]) => c);
}

function braceBlock(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}

const pomCache = new Map();
const checkedPoms = new Set();

function checkSourceRules(file, parsed, { isPom = false } = {}) {
  const src = readFileSync(file, 'utf8');

  // 1. Safety
  for (const reason of unsafeReasons(parsed, { allowSiblingPages: isPom })) problems.push(`${file}: ${reason}`);

  // 2. Contract
  const stale = (index, id) => {
    const line = src.slice(0, index).split('\n').length;
    const owner = isPom ? null : parsed.tests.find((t) => t.line <= line && line <= t.endLine); // the test(...) block that contains it
    locatorStops.push({ file, line, id, test: owner?.title ?? null, problem: problems.at(-1) });
  };
  for (const m of src.matchAll(/getByTestId\(\s*(['"`])([^'"`]*?)\1?\s*\)/g)) {
    const raw = m[2];
    if (raw.includes('${')) {
      const prefix = raw.split('${')[0].replace(/-$/, '');
      if (!catalog.prefixes.has(prefix)) {
        problems.push(`${file}: getByTestId(\`${raw}\`) prefix "${prefix}-{...}" is not in .cydeo/contract.md`);
        stale(m.index, `${prefix}-{...}`);
      }
    } else if (!catalog.staticIds.has(raw) && ![...catalog.prefixes].some((p) => raw.startsWith(`${p}-`))) {
      problems.push(`${file}: getByTestId('${raw}') is not in .cydeo/contract.md`);
      stale(m.index, raw);
    }
  }
  if (/getByTestId\(\s*[^'"`\s]/.test(src)) problems.push(`${file}: getByTestId(<variable>): write test IDs as literals so the gate can verify them`);
  for (const m of src.matchAll(/data-testid\^=\\?["']([a-z0-9-]+?)-?\\?["']/g)) {
    if (!catalog.prefixes.has(m[1])) problems.push(`${file}: [data-testid^="${m[1]}-"] is not a templated prefix in .cydeo/contract.md`);
  }

  // 3. Locators, waits, hiders
  for (const m of src.matchAll(/\.locator\(\s*(['"`])(.*?)\1/g)) {
    if (!/^\[data-testid\^=/.test(m[2])) problems.push(`${file}: .locator('${m[2]}'): only [data-testid^="prefix-"] row locators are allowed`);
  }
  for (const [re, why] of [
    [/getBy(Role|Text|Label|Placeholder|AltText|Title)\(/, 'getByRole/Text/Label...: select by contract data-testid only'],
    [/xpath=|css=|page\.\$\$?\(/, 'CSS or XPath selector'],
    [/waitForTimeout\s*\(/, 'waitForTimeout: use web-first expect() assertions instead'],
    [/networkidle/, 'networkidle'],
    [/page\.goto\(/, 'page.goto: navigate with open(page, path) from fixtures so React finishes hydrating'],
    [/\btest\.only\b|\bdescribe\.only\b/, 'test.only'],
    [/\btest\.skip\(\s*['"`]/, 'blanket test.skip'],
  ]) if (re.test(src)) problems.push(`${file}: uses ${why}`);
  for (const h of parsed.hiders) problems.push(`${file}:${h.line}: ${h.call} hides failures`);
  for (const w of parsed.waits) problems.push(`${file}:${w.line}: ${w.call} fixed wait`);

  return src;
}

function checkSpecFile(file, expectedCases = null) {
  const parsed = parseSpec(file);
  const src = checkSourceRules(file, parsed, { isPom: false });

  // Scan every imported Page Object (`pages/*.ts`) under the exact same safety, contract, locator, and wait gates.
  const pomResolved = resolvePomImports(file, process.cwd());
  for (const miss of pomResolved.missing) {
    problems.push(`${miss.from}: imported Page Object "${miss.specifier}" does not exist under pages/`);
  }
  for (const pomFile of pomResolved.files) {
    if (!checkedPoms.has(pomFile)) {
      checkedPoms.add(pomFile);
      checkSourceRules(pomFile, parseSpec(pomFile), { isPom: true });
    }
    if (!pomCache.has(pomFile)) pomCache.set(pomFile, parsePomStructure(pomFile));
  }

  // 4. Case coverage & expected-value immutability (for area backlog runs)
  if (expectedCases) {
    status.cases += expectedCases.length;
    const helpers = {};
    for (const m of src.matchAll(/(?:async\s+)?function\s+(\w+)\s*\([^)]*\)[^{]*\{/g)) helpers[m[1]] = braceBlock(src, m.index + m[0].length - 1);
    for (const m of src.matchAll(/const\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>\s*/g)) {
      const after = m.index + m[0].length;
      helpers[m[1]] = src[after] === '{' ? braceBlock(src, after) : src.slice(after, src.indexOf('\n', after));
    }
    const hooks = [...src.matchAll(/test\.beforeEach\(/g)].map((m) => braceBlock(src, src.indexOf('{', m.index))).join('\n');
    const withHelpers = (body) => {
      let out = `${body}\n${hooks}`;
      for (let pass = 0; pass < 3; pass++) {
        for (const [name, code] of Object.entries(helpers)) if (new RegExp(`\\b${name}\\(`).test(out) && !out.includes(code)) out += `\n${code}`;
      }
      return out;
    };

    const titles = [...src.matchAll(/\btest\(\s*(['"`])(ZB-[A-Z0-9]+-\d+)\b/g)].map((m) => ({ id: m[2], at: m.index }));
    for (const c of expectedCases) {
      const hits = titles.filter((t) => t.id === c.id);
      if (hits.length !== 1) {
        problems.push(`${c.id}: expected exactly one test whose title starts with "${c.id}", found ${hits.length}`);
        continue;
      }
      const start = hits[0].at;
      const next = titles.filter((t) => t.at > start).map((t) => t.at).sort((a, b) => a - b)[0] ?? src.length;
      const whole = src.slice(start, next);
      const titleEnd = whole.search(/,\s*async\s*\(/);
      const block = withHelpers(titleEnd > 0 ? whole.slice(titleEnd) : whole);
      const pomCov = pomCoverageForBlock(block, pomResolved.bindings, pomCache);
      const hashInput = pomCov.touchedPomFiles.size
        ? `${block}\n${[...pomCov.touchedPomFiles].sort().map((f) => pomCache.get(f)?.text ?? '').join('\n')}`
        : block;
      blockHash[c.id] = createHash('sha256').update(hashInput).digest('hex').slice(0, 12);
      for (const id of c.testIds ?? []) {
        const prefix = id.includes('{') ? id.split('{')[0].replace(/-$/, '') : null;
        const usedDirect = prefix ? block.includes(`${prefix}-`) : block.includes(`'${id}'`) || block.includes(`"${id}"`) || block.includes(`\`${id}\``);
        const usedViaPom = prefix
          ? pomCov.prefixes.has(prefix) || [...pomCov.testIds].some((tid) => tid.startsWith(`${prefix}-`))
          : pomCov.testIds.has(id);
        if (!usedDirect && !usedViaPom) problems.push(`${c.id}: case requires test id "${id}" but the test never touches it (complete every step)`);
      }
      for (const e of c.expected ?? []) {
        if (e.value === null || e.value === undefined) continue;
        if (!['toHaveText', 'toContainText', 'toHaveValue', 'toHaveCount', 'toContain'].includes(e.assert)) continue;
        const v = String(e.value);
        const variants = [v, v.replace(/'/g, "\\'"), v.replace(/"/g, '\\"'), typeof e.value === 'number' ? e.value.toLocaleString('en-US').replace(/,/g, '_') : v];
        if (!variants.some((x) => block.includes(x))) problems.push(`${c.id}: expected value ${JSON.stringify(v)} missing from test body (never weaken or alter an expected value)`);
      }
    }
    for (const t of titles) if (!expectedCases.some((c) => c.id === t.id)) problems.push(`${t.id}: no such case in cases/${label}.json`);
  } else {
    // Pipeline specs: verify test names cite approved cases if pipeline/approvals.json exists
    const approvals = readAgentJson(P.approvals).data?.decisions ?? [];
    const approvedIds = new Set(approvals.filter((d) => d.decision === 'approve').map((d) => String(d.id).toUpperCase()));
    const pCases = new Map(casesOf(readAgentJson(P.cases).data).map((c) => [String(c.id).toUpperCase(), c]));
    for (const t of parsed.tests) {
      status.cases++;
      if (t.caseId && t.caseId.startsWith('TC-') && approvedIds.size && !approvedIds.has(t.caseId)) {
        problems.push(`${file}: test "${t.title}" cites ${t.caseId} which is not approved in pipeline/approvals.json`);
      }
      const key = t.caseId ?? t.title;
      blockHash[key] = createHash('sha256').update(JSON.stringify(t.assertions)).digest('hex').slice(0, 12);
      if (t.caseId && pCases.has(t.caseId)) {
        const expected = pCases.get(t.caseId).expected ?? '';
        for (const m of expected.match(/\$\d[\d,]*\.\d{2}/g) ?? []) {
          if (!src.includes(m)) problems.push(`${t.caseId}: expected amount ${m} from approved case is missing from ${file}`);
        }
      }
    }
  }
}

for (const f of targets) {
  const areaMatch = areas.find((a) => basename(f) === `${a}.spec.ts`);
  const areaCases = areaMatch ? JSON.parse(readFileSync(join('cases', `${areaMatch}.json`), 'utf8')) : null;
  checkSpecFile(f, areaCases);
}

if (problems.length) {
  save();
  if (locatorStops.length) {
    // Nothing ran, but a stale test ID is a locator failure: record it so failure-investigator and test-healer see it.
    // (failures.prev.md is left alone: only a green run writes it.)
    const seen = new Set();
    const keyOf = (l) => `${l.file}|${l.test ?? l.line}|${l.id}`;
    const stops = locatorStops.filter((l) => !seen.has(keyOf(l)) && seen.add(keyOf(l)));
    const other = problems.filter((p) => !locatorStops.some((l) => l.problem === p));
    const md = [`# ZincBank run ${runId} (${label})`, '',
      `GATE STOPPED: nothing ran. ${stops.length} test(s) use a test ID that is not in .cydeo/contract.md. Files: ${targets.join(', ')}`, ''];
    for (const l of stops) {
      md.push(`## ${l.test ?? `Stale test ID near ${l.file}:${l.line} (outside any test)`}`, '', `- File: ${l.file}:${l.line}`, '- Status: stopped by the spec gate before it ran',
        '- Kind: **locator** (test ID not in .cydeo/contract.md; likely stale test ID)',
        `- Stale test ID: \`${l.id}\``, `- Closest contract IDs: ${closestIds(l.id).map((c) => `\`${c}\``).join(', ') || '(none)'}`, `- Gate: ${l.problem}`, '');
    }
    if (other.length) md.push('## Other gate problems', '', ...other.map((p) => `- ${p}`), '');
    writeFileSync(FAILURES, md.join('\n'));
  }
  console.log(`GATE FAIL for ${label} (nothing ran):`);
  for (const p of problems) console.log(`  - ${p}`);
  if (locatorStops.length) console.log(`Triage: ${FAILURES} (Kind: locator)`);
  process.exit(1);
}
status.gate = 'pass';

// ── Execute Playwright ───────────────────────────────────────────────────────
const resultJson = join(OUT_DIR, 'results', `${label}.json`);
// Inside the agent HOME is ~/.cydeo/qwen-home: point Playwright at the real home's browsers (unless already set).
const env = withBrowsersPath({
  ...process.env,
  PLAYWRIGHT_JSON_OUTPUT_NAME: resultJson,
  PLAYWRIGHT_HTML_OPEN: 'never',
  PW_TEST_HTML_REPORT_OPEN: 'never',
});

const r = spawnSync('npx', ['playwright', 'test', '--project=chromium', ...targets, '--reporter=list,json,html', `--output=${OUT_DIR}/test-results/${label}`],
  { cwd: ROOT, env, stdio: ['ignore', 'inherit', 'inherit'], maxBuffer: 64 * 1024 * 1024 });

if (existsSync(resultJson)) copyFileSync(resultJson, join(OUT_DIR, 'last-results.json'));

const tests = reportTests(resultJson);
const failed = tests.filter((t) => !['passed', 'skipped'].includes(t.status));
const lines = [`# ZincBank run ${runId} (${label})`, '', `${tests.length} test(s): ${tests.length - failed.length} passed, ${failed.length} failed. Files: ${targets.map((f) => relative(ROOT, f)).join(', ')}`, ''];

const histPath = join(OUT_DIR, 'history', `${label}.json`);
const hist = existsSync(histPath) ? JSON.parse(readFileSync(histPath, 'utf8')) : {};
const logTests = [];

for (const t of tests) {
  const id = t.title.match(/\b(?:ZB-[A-Z0-9]+-\d+|TC-\d+)\b/i)?.[0]?.toUpperCase() ?? t.title;
  const k = t.status === 'passed' ? { kind: 'passed' } : failureKind(t.error);
  const entry = {
    id, title: t.title, file: t.file, status: t.status, kind: k.kind,
    expected: k.expected ?? null, received: k.received ?? null,
    error: t.status === 'passed' ? undefined : t.error.split('\n').filter((l) => /Expected|Received|Error|timeout|waiting for/i.test(l)).slice(0, 4).join(' | '),
    evidence: {},
  };

  if (t.status !== 'passed' && t.status !== 'skipped') {
    const slug = t.title.replace(/[^\w-]+/g, '-').replace(/-+/g, '-').slice(0, 60).replace(/^-|-$/g, '');
    const dir = join(OUT_DIR, 'evidence', runId, slug);
    mkdirSync(dir, { recursive: true });
    for (const a of t.attachments) {
      if (!existsSync(a.path)) continue;
      const name = a.name === 'trace' ? 'trace.zip' : a.name === 'screenshot' ? 'screenshot.png' : a.name === 'error-context' ? 'error-context.md' : basename(a.path);
      copyFileSync(a.path, join(dir, name));
      entry.evidence[a.name === 'error-context' ? 'page' : a.name] = join(dir, name);
    }
    lines.push(
      `## ${t.title}`,
      '',
      `- File: ${t.file}:${t.line}`,
      `- Status: ${t.status} after ${(t.durationMs / 1000).toFixed(1)} s`,
      `- Kind: **${k.kind}**${k.kind === 'assertion' ? ' (element found; ZincBank returned a different value)' : k.kind === 'locator' ? ' (element not found; likely stale test ID)' : ''}`,
      ...(k.expected || k.received ? [`- Expected: ${k.expected ?? '(none)'}`, `- Received: ${k.received ?? '(none)'}`] : []),
      `- Trace: ${entry.evidence.trace ?? '(none)'}   (run \`npm run report\`, click test, open Trace)`,
      `- Screenshot: ${entry.evidence.screenshot ?? '(none)'}`,
      `- Page snapshot: ${entry.evidence.page ?? '(none)'}`,
      '', '```', t.error.split('\n').slice(0, 14).join('\n'), '```', '',
    );
  }

  // Anti-cheat NEEDS REVIEW detector: red on a value -> turned green after test code changed
  const prev = hist[id] ?? [];
  const valueRed = prev.find((h) => h.status !== 'passed' && /Received/.test(h.error ?? '') && !/element\(s\) not found|Received: hidden/.test(h.error ?? ''));
  if (t.status === 'passed' && valueRed && blockHash[id] && valueRed.hash !== blockHash[id]) {
    entry.review = `was red on a value (${valueRed.error}), turned green after test code changed`;
    status.review.push(id);
  }
  hist[id] = [...prev, { at: status.ranAt, status: t.status, hash: blockHash[id] ?? null, error: entry.error ?? '' }].slice(-10);

  status.tests.push(entry);
  logTests.push(entry);
}

if (!failed.length) {
  keepTriage();
  lines.push('Every test passed.', '');
  if (existsSync(PREV_FAILURES)) {
    const head = readFileSync(PREV_FAILURES, 'utf8').match(/^# ZincBank run (\S+) \((.+)\)/m);
    lines.push(`The last failure triage${head ? ` (area ${head[2]}, run ${head[1]})` : ''} is kept in ${PREV_FAILURES}: read it for the red tests.`, '');
  }
}
writeFileSync(histPath, JSON.stringify(hist, null, 2) + '\n');
writeFileSync(FAILURES, lines.join('\n'));
appendFileSync(join(OUT_DIR, 'runs.log'), JSON.stringify({ at: new Date().toISOString(), runId, label, exit: r.status, files: targets, tests: logTests }) + '\n');
save();

const passed = status.tests.filter((t) => t.status === 'passed').length;
console.log(`\n${label}: ${passed}/${status.tests.length} passed (cases checked: ${status.cases})`);
for (const t of status.tests.filter((x) => x.status !== 'passed')) console.log(`  RED    ${t.id}: ${t.error ?? 'see artifacts/failures.md'}`);
for (const t of status.tests.filter((x) => x.review)) console.log(`  REVIEW ${t.id}: ${t.review}`);
console.log(`Triage summary: ${OUT_DIR}/failures.md`);
process.exit(r.status === 0 && passed === status.tests.length && status.tests.length > 0 ? 0 : 2);
