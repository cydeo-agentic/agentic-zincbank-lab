// Reads Playwright spec and Page Object files with the TypeScript AST parser: tests, assertions, testIds,
// failure-hiding calls, sleeps, imports, POM resolution, and unsafe machine access.
// Plain code, zero AI: shared by `npm run spec`, `npm run drill`, `npm run heal:check`, and `npm run check:lab`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

export const OUT_DIR = 'artifacts';
export const MONEY_RE = /\$\d[\d,]*\.\d{2}/g;
export const CASE_ID_RE = /\b(?:TC-\d+|ZB-[A-Z0-9]+-\d+)\b/i;
export const CODE_RE = /\b(INSUFFICIENT_FUNDS|SAME_ACCOUNT_TRANSFER|INVALID_AMOUNT|P2P_LIMIT_EXCEEDED|RECIPIENT_NOT_FOUND|DUPLICATE_PAYEE|INTERNAL_ERROR|UNAUTHENTICATED|NOT_FOUND)\b/g;

/** All spec files in tests/ (excluding smoke/) or a specific subfolder. */
export function specFiles(dir = 'tests') {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'smoke') continue;
        walk(full);
      } else if (/\.(spec|test)\.[cm]?[jt]s$/.test(entry.name)) {
        out.push(full);
      }
    }
  };
  walk(dir);
  return out;
}

export const moneyIn = (text) => [...String(text ?? '').replace(/\\/g, '').matchAll(MONEY_RE)].map((m) => m[0].replace(/,/g, ''));

const HIDERS = new Set(['skip', 'fixme', 'only', 'fail']);
const MACHINE = new Set(['process', 'require', 'globalThis', 'eval', 'Function', '__dirname', '__filename', 'Deno', 'Bun']);

function calleeChain(expr) {
  const parts = [];
  let e = expr;
  while (ts.isPropertyAccessExpression(e)) { parts.unshift(e.name.text); e = e.expression; }
  if (!ts.isIdentifier(e)) return null;
  parts.unshift(e.text);
  return parts;
}

function literalsOf(node, sf, consts = new Map()) {
  if (!node) return [];
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isNumericLiteral(node)) return [node.text];
  if (ts.isRegularExpressionLiteral(node)) return [node.text];
  if (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand)) return [node.getText(sf)];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((e) => literalsOf(e, sf, consts));
  if (ts.isObjectLiteralExpression(node)) return [];
  if (ts.isIdentifier(node) && consts.has(node.text)) return consts.get(node.text);
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return literalsOf(node.expression, sf, consts);
  return [`<runtime: ${node.getText(sf).slice(0, 60)}>`];
}

function constLiterals(sf) {
  const consts = new Map();
  const visit = (node) => {
    if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Const)) {
      for (const d of node.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        const v = literalsOf(d.initializer, sf, consts);
        if (v.length && !v.some((x) => x.startsWith('<runtime'))) consts.set(d.name.text, v);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return consts;
}

function assertionOf(call, sf, consts) {
  if (!ts.isPropertyAccessExpression(call.expression)) return null;
  const matcher = call.expression.name.text;
  let e = call.expression.expression;
  let negated = false;
  while (ts.isPropertyAccessExpression(e)) { if (e.name.text === 'not') negated = true; e = e.expression; }
  if (!ts.isCallExpression(e)) return null;
  const chain = calleeChain(e.expression);
  if (!chain || chain[0] !== 'expect') return null;
  const values = call.arguments.flatMap((a) => literalsOf(a, sf, consts));
  return { matcher, negated, kind: chain.slice(1).join('.') || 'expect', subject: e.arguments[0]?.getText(sf) ?? '', values };
}

/** Stable signature of what an assertion checks (independent of how the locator finds the element). */
export const signature = (a) => `${a.kind === 'expect' ? '' : `${a.kind}:`}${a.negated ? 'not.' : ''}${a.matcher}(${a.values.join(' | ')})`;

export function parseSpec(file) {
  const text = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lineOf = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const out = { file, tests: [], hiders: [], waits: [], testIds: [], imports: [], importBindings: [], machine: [] };
  const stack = [];
  const consts = constLiterals(sf);

  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      out.imports.push(specifier);
      const clause = node.importClause;
      if (clause?.name) {
        out.importBindings.push({ specifier, importedName: 'default', localName: clause.name.text });
      }
      if (clause?.namedBindings) {
        if (ts.isNamedImports(clause.namedBindings)) {
          for (const el of clause.namedBindings.elements) {
            out.importBindings.push({
              specifier,
              importedName: el.propertyName?.text ?? el.name.text,
              localName: el.name.text,
            });
          }
        } else if (ts.isNamespaceImport(clause.namedBindings)) {
          out.importBindings.push({ specifier, importedName: '*', localName: clause.namedBindings.name.text });
        }
      }
    }
    if (ts.isImportEqualsDeclaration(node)) out.imports.push(node.moduleReference.getText(sf));
    if (ts.isIdentifier(node) && MACHINE.has(node.text)) {
      const p = node.parent;
      const isProperty = p && ts.isPropertyAccessExpression(p) && p.name === node;
      const isKey = p && (ts.isPropertyAssignment(p) || ts.isPropertySignature(p)) && p.name === node;
      if (!isProperty && !isKey) out.machine.push({ name: node.text, line: lineOf(node) });
    }
    if (node.kind === ts.SyntaxKind.ImportKeyword && node.parent && ts.isCallExpression(node.parent)) out.machine.push({ name: 'import()', line: lineOf(node) });
    if (ts.isMetaProperty(node)) out.machine.push({ name: 'import.meta', line: lineOf(node) });

    let opened = null;
    if (ts.isCallExpression(node)) {
      const chain = calleeChain(node.expression);
      const last = chain?.at(-1);
      if (chain && chain[0] === 'test') {
        if (chain.length >= 2 && HIDERS.has(last)) out.hiders.push({ call: chain.join('.'), line: lineOf(node) });
        if (chain.join('.') === 'test.describe.configure' && /retries/.test(node.arguments[0]?.getText(sf) ?? '')) out.hiders.push({ call: 'test.describe.configure({ retries })', line: lineOf(node) });
        if (chain.length === 1 && node.arguments.length >= 2) {
          const title = literalsOf(node.arguments[0], sf, consts)[0] ?? node.arguments[0].getText(sf);
          opened = { title, caseId: title.match(CASE_ID_RE)?.[0]?.toUpperCase() ?? null, line: lineOf(node), endLine: sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1, assertions: [], testIds: [] };
          out.tests.push(opened);
          stack.push(opened);
        }
      }
      if (last === 'waitForTimeout' || (chain?.length === 1 && last === 'setTimeout')) out.waits.push({ call: last, line: lineOf(node) });
      if (last === 'getByTestId') {
        const id = literalsOf(node.arguments[0], sf, consts)[0];
        if (id && !id.startsWith('<runtime')) { out.testIds.push(id); stack.at(-1)?.testIds.push(id); }
      }
      const a = assertionOf(node, sf, consts);
      if (a && stack.length) stack.at(-1).assertions.push(a);
    }
    ts.forEachChild(node, visit);
    if (opened) stack.pop();
  };
  visit(sf);
  return out;
}

const ALLOWED_IMPORTS = new Set(['@playwright/test', 'zod', '../fixtures', '../../fixtures', '../../../fixtures']);
const PAGE_IMPORT_RE = /^(?:\.\.\/){1,3}pages\/[a-zA-Z0-9._/-]+$/;
const SIBLING_PAGE_IMPORT_RE = /^\.\/[a-zA-Z0-9._/-]+$/;

/** True for whitelisted Page Object imports: '../pages/*', '../../pages/*', '../../../pages/*'. */
export function isPageImport(specifier) {
  if (!PAGE_IMPORT_RE.test(specifier)) return false;
  const tail = specifier.split('/pages/')[1] ?? '';
  return Boolean(tail) && !tail.split('/').includes('..');
}

export function isSiblingPageImport(specifier) {
  return SIBLING_PAGE_IMPORT_RE.test(specifier) && !specifier.split('/').includes('..');
}

export function unsafeReasons(parsed, { allowSiblingPages = false } = {}) {
  const reasons = [];
  for (const m of parsed.imports) {
    const allowed = ALLOWED_IMPORTS.has(m) || isPageImport(m) || (allowSiblingPages && isSiblingPageImport(m));
    if (!allowed) {
      reasons.push(`imports "${m}" (a spec may import only from '../fixtures', '../pages/*', '@playwright/test', or 'zod')`);
    }
  }
  for (const m of parsed.machine) reasons.push(`uses ${m.name} on line ${m.line} (a spec may not touch the machine it runs on)`);
  return reasons;
}

/**
 * Resolve every local Page Object file imported by `specFile` (transitively across `pages/`).
 * Rejects any path that escapes `<rootDir>/pages/`.
 */
export function resolvePomImports(specFile, rootDir = process.cwd()) {
  const pagesRoot = resolve(rootDir, 'pages');
  const visited = new Set();
  const files = [];
  const missing = [];
  const bindings = [];

  const resolveCandidate = (fromFile, specifier) => {
    const base = resolve(dirname(resolve(rootDir, fromFile)), specifier);
    const candidates = base.endsWith('.ts') ? [base] : [`${base}.ts`, base, join(base, 'index.ts')];
    for (const c of candidates) {
      if ((c === pagesRoot || c.startsWith(`${pagesRoot}${sep}`)) && existsSync(c)) {
        return relative(rootDir, c);
      }
    }
    return null;
  };

  const walk = (file, isPom) => {
    const parsed = parseSpec(resolve(rootDir, file));
    for (const specifier of parsed.imports) {
      const wanted = isPom ? (isPageImport(specifier) || isSiblingPageImport(specifier)) : isPageImport(specifier);
      if (!wanted) continue;
      const resolved = resolveCandidate(file, specifier);
      if (!resolved) {
        missing.push({ from: file, specifier });
        continue;
      }
      if (!isPom) {
        for (const b of parsed.importBindings.filter((x) => x.specifier === specifier)) {
          bindings.push({ localName: b.localName, importedName: b.importedName, file: resolved });
        }
      }
      if (!visited.has(resolved)) {
        visited.add(resolved);
        files.push(resolved);
        walk(resolved, true);
      }
    }
  };

  walk(specFile, false);
  return { files, missing, bindings };
}

/** Extract class member testIds/prefixes and `this.<member>` call graph from a Page Object file. */
export function parsePomStructure(pomFile) {
  const text = readFileSync(pomFile, 'utf8');
  const sf = ts.createSourceFile(pomFile, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const consts = constLiterals(sf);
  const classes = new Map();
  const functions = new Map();

  const collectSignals = (node) => {
    const testIds = new Set();
    const prefixes = new Set();
    const refs = new Set();
    const walk = (n) => {
      if (ts.isCallExpression(n)) {
        const chain = calleeChain(n.expression);
        const last = chain?.at(-1);
        if (last === 'getByTestId' && n.arguments[0]) {
          const arg = n.arguments[0];
          const lit = literalsOf(arg, sf, consts)[0];
          if (lit && !lit.startsWith('<runtime')) testIds.add(lit);
          else if (ts.isTemplateExpression(arg) && arg.head.text) {
            const p = arg.head.text.replace(/-$/, '');
            if (p) prefixes.add(p);
          }
        }
        if (last === 'locator' && n.arguments[0]) {
          const lit = literalsOf(n.arguments[0], sf, consts)[0] ?? '';
          const m = lit.match(/data-testid\^=["']([a-z0-9-]+?)-?["']/);
          if (m) prefixes.add(m[1]);
        }
      }
      if (ts.isPropertyAccessExpression(n) && n.expression.kind === ts.SyntaxKind.ThisKeyword) {
        refs.add(n.name.text);
      }
      ts.forEachChild(n, walk);
    };
    walk(node);
    return { testIds, prefixes, refs };
  };

  const ensureMember = (members, name) => {
    if (!members.has(name)) members.set(name, { testIds: new Set(), prefixes: new Set(), refs: new Set() });
    return members.get(name);
  };
  const mergeSignals = (dst, src) => {
    for (const id of src.testIds) dst.testIds.add(id);
    for (const p of src.prefixes) dst.prefixes.add(p);
    for (const r of src.refs) dst.refs.add(r);
  };

  for (const stmt of sf.statements) {
    if (ts.isClassDeclaration(stmt) && stmt.name) {
      const members = new Map();
      for (const m of stmt.members) {
        if (ts.isPropertyDeclaration(m) && ts.isIdentifier(m.name) && m.initializer) {
          mergeSignals(ensureMember(members, m.name.text), collectSignals(m.initializer));
        } else if ((ts.isMethodDeclaration(m) || ts.isGetAccessorDeclaration(m)) && ts.isIdentifier(m.name) && m.body) {
          mergeSignals(ensureMember(members, m.name.text), collectSignals(m.body));
        } else if (ts.isConstructorDeclaration(m) && m.body) {
          for (const st of m.body.statements) {
            if (ts.isExpressionStatement(st) && ts.isBinaryExpression(st.expression)
              && st.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
              && ts.isPropertyAccessExpression(st.expression.left)
              && st.expression.left.expression.kind === ts.SyntaxKind.ThisKeyword) {
              const prop = st.expression.left.name.text;
              mergeSignals(ensureMember(members, prop), collectSignals(st.expression.right));
            }
          }
        }
      }
      classes.set(stmt.name.text, { name: stmt.name.text, members });
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
      functions.set(stmt.name.text, collectSignals(stmt.body));
    }
  }

  return { file: pomFile, text, classes, functions };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Collect contract testIds and prefixes exercised via imported Page Objects inside a test block. */
export function pomCoverageForBlock(blockSrc, bindings, pomCache) {
  const testIds = new Set();
  const prefixes = new Set();
  const touchedPomFiles = new Set();

  for (const b of bindings) {
    const pom = pomCache.get(b.file);
    if (!pom) continue;
    const localRe = new RegExp(`\\b${escapeRe(b.localName)}\\b`);
    if (!localRe.test(blockSrc)) continue;

    const cls = b.importedName === 'default'
      ? [...pom.classes.values()][0]
      : pom.classes.get(b.importedName);
    if (cls) {
      touchedPomFiles.add(b.file);
      const vars = new Set();
      for (const re of [
        new RegExp(`(?:const|let|var)\\s+(\\w+)\\s*(?::[^=]+)?=\\s*new\\s+${escapeRe(b.localName)}\\b`, 'g'),
        new RegExp(`\\b(\\w+)\\s*=\\s*new\\s+${escapeRe(b.localName)}\\b`, 'g'),
        new RegExp(`(?:const|let|var)\\s+(\\w+)\\s*:\\s*${escapeRe(b.localName)}\\b`, 'g'),
      ]) {
        for (const m of blockSrc.matchAll(re)) vars.add(m[1]);
      }

      const accessed = new Set();
      for (const v of vars) {
        for (const m of blockSrc.matchAll(new RegExp(`\\b${escapeRe(v)}\\.(\\w+)`, 'g'))) accessed.add(m[1]);
      }
      for (const m of blockSrc.matchAll(new RegExp(`new\\s+${escapeRe(b.localName)}\\([^)]*\\)\\.(\\w+)`, 'g'))) accessed.add(m[1]);

      // Fallback for destructuring or passing a POM instance into a local helper: match member names present in blockSrc.
      if (!accessed.size) {
        for (const memberName of cls.members.keys()) {
          if (new RegExp(`\\b${escapeRe(memberName)}\\b`).test(blockSrc)) accessed.add(memberName);
        }
      }

      // Transitive closure across `this.<member>` references inside called POM methods.
      const queue = [...accessed];
      const seen = new Set(queue);
      while (queue.length) {
        const name = queue.shift();
        const info = cls.members.get(name);
        if (!info) continue;
        for (const id of info.testIds) testIds.add(id);
        for (const p of info.prefixes) prefixes.add(p);
        for (const ref of info.refs) {
          if (!seen.has(ref)) { seen.add(ref); queue.push(ref); }
        }
      }
      continue;
    }

    const fn = pom.functions.get(b.importedName);
    if (fn) {
      touchedPomFiles.add(b.file);
      for (const id of fn.testIds) testIds.add(id);
      for (const p of fn.prefixes) prefixes.add(p);
    }
  }

  return { testIds, prefixes, touchedPomFiles };
}

export function assertionMap(files = specFiles()) {
  const map = {};
  for (const f of files) for (const t of parseSpec(f).tests) map[t.title] = { file: f, signatures: t.assertions.map(signature) };
  return map;
}

export function reportTests(path = `${OUT_DIR}/last-results.json`) {
  if (!existsSync(path)) return [];
  let report;
  try { report = JSON.parse(readFileSync(path, 'utf8')); } catch { return []; }
  const out = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) for (const t of spec.tests ?? []) {
      const r = (t.results ?? []).at(-1) ?? {};
      const error = stripAnsi((r.errors?.length ? r.errors.map((e) => e.message ?? '') : [r.error?.message ?? '']).join('\n\n'));
      out.push({
        title: spec.title,
        file: spec.file,
        line: spec.line,
        status: r.status ?? t.status ?? 'unknown',
        durationMs: r.duration ?? 0,
        error,
        attachments: (r.attachments ?? []).filter((a) => a.path).map((a) => ({ name: a.name, path: a.path, contentType: a.contentType })),
      });
    }
    for (const s of suite.suites ?? []) walk(s);
  };
  for (const s of report.suites ?? []) walk(s);
  return out;
}

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
export const stripAnsi = (s) => String(s ?? '').replace(ANSI, '');

export function failureKind(error) {
  const e = stripAnsi(error);
  const expected = e.match(/^\s*Expected(?: [a-z ]+)?:\s*(.+)$/m)?.[1]?.trim() ?? null;
  const received = e.match(/^\s*Received(?: [a-z ]+)?:\s*(.+)$/m)?.[1]?.trim() ?? null;
  if (/element\(s\) not found|<element\(s\) not found>/.test(e) || (/waiting for getByTestId/.test(e) && !received)) return { kind: 'locator', expected, received };
  if (expected && received && received !== expected) return { kind: 'assertion', expected, received };
  if (/Timeout|timed out|exceeded/i.test(e)) return { kind: 'timeout', expected, received };
  return { kind: 'other', expected, received };
}
