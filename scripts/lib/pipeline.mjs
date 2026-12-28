// Shared reading and deterministic checking for Agentic STLC pipeline files (pipeline/*.json) and PRD rules.
// Plain code, zero AI: shared by `npm run rtm`, `npm run review`, `npm run heal:check`, and `npm run check:lab`.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

export const RULE_RE = /\b(AUTH|APPLY|DASH|ACCT|XFER|BILL|P2P|SCHED|CARD|TXN|STMT|PROF|SEC)-\d+\b/g;

export const P = {
  context: 'team-context.md',
  plan: 'pipeline/test-plan.md',
  cases: 'pipeline/cases.json',
  evaluation: 'pipeline/evaluation.json',
  rtm: 'pipeline/rtm.md',
  approvals: 'pipeline/approvals.json',
  published: 'pipeline/published.json',
  investigation: 'pipeline/investigation.json',
  defects: 'pipeline/defects.json',
};

export const LAB_AGENTS = {
  L05: ['context-researcher', 'test-plan-creator', 'test-case-creator', 'case-evaluator', 'publisher'],
  L06: ['automation-engineer', 'failure-investigator', 'defect-reporter'],
  L07: ['failure-investigator', 'test-healer'],
  L08: ['sec-auditor', 'exploit-writer'],
  L09: ['automation-engineer', 'failure-investigator', 'defect-reporter'],
};

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

/** PRD rules as a Map id -> text, read from lines like "- **XFER-3** Dollar inputs ...". */
export function prdRules(path = 'PRD.md') {
  const rules = new Map();
  for (const m of read(path).matchAll(/^- \*\*((?:AUTH|APPLY|DASH|ACCT|XFER|BILL|P2P|SCHED|CARD|TXN|STMT|PROF|SEC)-\d+)\*\*\s+(.+)$/gm)) {
    rules.set(m[1], m[2].trim());
  }
  return rules;
}

/** Valid static and templated data-testid selectors from .cydeo/contract.md. */
export function contractCatalog(path = '.cydeo/contract.md') {
  const text = read(path);
  const staticIds = new Set([...text.matchAll(/`([a-z0-9]+(?:-[a-z0-9]+)*)`/g)].map((m) => m[1]));
  const prefixes = new Set([...text.matchAll(/`([a-z0-9-]+)-\{[a-zA-Z]+\}`/g)].map((m) => m[1]));
  return { staticIds, prefixes };
}

export function isContractId(id, catalog = contractCatalog()) {
  if (!id) return false;
  if (id.includes('{')) {
    const prefix = id.split('{')[0].replace(/-$/, '');
    return catalog.prefixes.has(prefix);
  }
  return catalog.staticIds.has(id) || [...catalog.prefixes].some((p) => id.startsWith(`${p}-`));
}

/** Convenience Set of static IDs for quick membership checks. */
export const contractIds = (path = '.cydeo/contract.md') => contractCatalog(path).staticIds;

/** Parse a JSON file written by an agent. Tolerates a ```json code fence. */
export function readAgentJson(path) {
  const text = read(path);
  if (!text) return { data: null, error: `${path} not found` };
  const body = text.trim().replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');
  try { return { data: JSON.parse(body), error: null }; } catch (err) { return { data: null, error: `${path} is not valid JSON (${err.message})` }; }
}

export const casesOf = (data) => (Array.isArray(data) ? data : Array.isArray(data?.cases) ? data.cases : []);

/** Extract JSON from an agent's final response (whole text, fenced block, or trailing JSON). */
export function jsonIn(text) {
  const s = String(text ?? '').trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1];
  for (const candidate of [s, fenced]) {
    if (!candidate) continue;
    try { return JSON.parse(candidate); } catch { /* continue */ }
  }
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '[' && s[i] !== '{') continue;
    const close = s.lastIndexOf(s[i] === '[' ? ']' : '}');
    if (close <= i) continue;
    try { return JSON.parse(s.slice(i, close + 1)); } catch { /* continue */ }
  }
  return null;
}

/** Defects filed by defect-reporter: [{ caseId, key, defectId }]. */
export function defectsOf(data) {
  const list = Array.isArray(data) ? data : Object.values(data ?? {}).find((v) => Array.isArray(v) && v.some((x) => x && typeof x === 'object')) ?? [];
  return list.filter((d) => d && typeof d === 'object').map((d) => ({
    ...d,
    caseId: String(d.caseId ?? d.case ?? String(d.title ?? '').match(/\b(?:TC|ZB-[A-Z0-9]+)-\d+\b/i)?.[0] ?? '').toUpperCase(),
    key: d.key ?? d.defectKey ?? null,
    defectId: d.defectId ?? d.id ?? null,
  })).filter((d) => d.key || d.defectId);
}

/** Verdicts returned by failure-investigator: [{ caseId, verdict: 'product' | 'test', ... }]. */
export function verdictsOf(data) {
  const list = Array.isArray(data) ? data : [data?.verdicts, data?.failures, data?.results, data?.cases].find(Array.isArray) ?? [];
  return list.filter((v) => v && typeof v === 'object').map((v) => {
    const id = v.caseId ?? v.case ?? String(v.test ?? '').match(/\b(?:TC|ZB-[A-Z0-9]+)-\d+\b/i)?.[0] ?? String(v.spec ?? v.file ?? '').match(/\b(?:tc|zb-[a-z0-9]+)-\d+/i)?.[0] ?? '';
    const said = String(v.verdict ?? '');
    return { ...v, caseId: String(id).toUpperCase(), verdict: /product/i.test(said) ? 'product' : /test/i.test(said) ? 'test' : said };
  });
}

export const caseRules = (c) => {
  const raw = c.rule ?? c.rules ?? c.prdRule ?? c.prdRules ?? c.prd_rule ?? c.prd_rules ?? c.ruleId ?? c.rule_id ?? '';
  return [...new Set(String(Array.isArray(raw) ? raw.join(' ') : raw).match(RULE_RE) ?? [])];
};

const CHECKABLE = [
  /\$\d[\d,]*\.\d{2}/,
  /\b\d+\s*cents\b/i,
  /["'“‘][^"'”’]{1,}["'”’]/,
  /\b(INSUFFICIENT_FUNDS|SAME_ACCOUNT_TRANSFER|INVALID_AMOUNT|P2P_LIMIT_EXCEEDED|RECIPIENT_NOT_FOUND|DUPLICATE_PAYEE|INTERNAL_ERROR|UNAUTHENTICATED|NOT_FOUND|POSTED|REVERSED|SCHEDULED|CANCELLED|APPROVED|REJECTED)\b/,
  /\bHTTP\s*\d{3}\b|\b(200|201|400|401|403|404|409|422|500)\b/,
  /`[a-z0-9]+(-[a-z0-9]+)+`/,
];
export const isCheckable = (text) => CHECKABLE.some((re) => re.test(String(text ?? '')));

/** Deterministic problems a plain script finds in pipeline/cases.json. */
export function caseProblems(cases, rules = prdRules(), catalog = contractCatalog()) {
  const out = new Map();
  const seen = new Map();
  for (const c of cases) {
    const p = [];
    const cited = caseRules(c);
    if (!cited.length) p.push('cites no PRD rule');
    const unknown = cited.filter((r) => !rules.has(r));
    if (unknown.length) p.push(`cites a rule the PRD does not have: ${unknown.join(', ')}`);
    if (!c.title) p.push('no title');
    if (!Array.isArray(c.steps) || !c.steps.length) p.push('no steps');
    if (!c.expected && !c.expectedResult) p.push('no expected result');
    else if (!isCheckable(c.expected ?? c.expectedResult)) p.push('expected result has nothing exact to check (amount, quoted message, error code, or status)');
    const badIds = (c.testIds ?? []).filter((t) => !isContractId(t, catalog));
    if (badIds.length) p.push(`uses test ids not in .cydeo/contract.md: ${badIds.join(', ')}`);
    const key = String(c.title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (key && seen.has(key)) p.push(`duplicate of ${seen.get(key)}`);
    else if (key) seen.set(key, c.id);
    out.set(c.id, p);
  }
  return out;
}

/** Deterministic per-student ZincTM publish label (e.g. zb-4f9a21). */
export function publishLabel() {
  const who = spawnSync('git', ['config', 'user.name'], { encoding: 'utf8' }).stdout.trim() || process.env.GITHUB_USER || 'student';
  return `zb-${createHash('sha256').update(`${process.cwd()}|${who}`).digest('hex').slice(0, 6)}`;
}
