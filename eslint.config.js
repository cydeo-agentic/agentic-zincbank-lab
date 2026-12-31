// ESLint configuration — Layer 2 of the 4-layer Agentic QA harness ("mechanical code X-ray").
// Runs via `npm run lint` and `npm run gate` before code can be accepted or pushed.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import playwright from 'eslint-plugin-playwright';
import globals from 'globals';

export default tseslint.config(
  // Block 1: Skip generated folders, installed dependencies, and internal stage templates.
  {
    ignores: [
      'node_modules/',
      'playwright-report/',
      'test-results/',
      'artifacts/',
      '.playwright-mcp/',
      '.catchup/',
      '.cydeo/stages/',
    ],
  },

  // Block 2: Standard JavaScript correctness rules (catches undefined variables, syntax bugs, etc.).
  js.configs.recommended,

  // Block 3: TypeScript lint rules (catches unused imports, unsafe types, and type-level mistakes).
  ...tseslint.configs.recommended,

  // Block 4: Playwright deterministic quality-gate rules on specs, Page Objects, and security PoCs.
  {
    ...playwright.configs['flat/recommended'],
    files: ['tests/**/*.ts', 'pages/**/*.ts', 'security/**/*.ts'],
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      // Ban hard-coded sleeps like waitForTimeout(3000) — use web-first expect() assertions instead.
      'playwright/no-wait-for-timeout': 'error',
      // Ban test.only / describe.only so one focused test can never silently skip the rest of the suite.
      'playwright/no-focused-test': 'error',
      // Ban flaky networkidle waits — wait for explicit contract UI states instead.
      'playwright/no-networkidle': 'error',
      // Ban blanket test.skip so failing product bugs can never be hidden (conditional skips allowed).
      'playwright/no-skipped-test': ['error', { allowConditional: true }],
    },
  },

  // Block 5: Teach ESLint that Node.js globals (process, console, fetch, etc.) exist in .mjs scripts
  // (including student-created MCP/utility .mjs files, not only scripts/).
  {
    files: ['**/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
);
