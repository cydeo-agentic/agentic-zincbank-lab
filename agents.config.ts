/**
 * Single Source of Truth for Enterprise Agent Configuration (`agents.config.ts`).
 *
 * Separating runtime parameters (model, tools, maxTurns) and harness guardrails
 * (maxBudgetUsd, timeoutMs, outputSchema) from agent prose instructions (`.qwen/agents/*.md`)
 * lets QA architects govern model routing, least-privilege tool boundaries, and cost/time caps
 * in one typed file.
 *
 * Sync changes into `.qwen/agents/*.md` YAML frontmatter:
 *   npm run agents:sync
 * Verify zero drift between `agents.config.ts` and `.qwen/agents/*.md`:
 *   npm run agents:sync -- --check
 */

export type ModelTier = 'fast-cheap' | 'balanced' | 'deep-reasoning';

export interface AgentConfig {
  /** Agent identifier matching `.qwen/agents/<name>.md`. */
  name: string;
  /** Short plain-English description of this specialist's STLC responsibility. */
  role: string;
  /** Cost/reasoning tier for model-routing audits. */
  tier: ModelTier;
  /** Model ID routed via Cydeo AI Lab / OpenRouter (synced into `.qwen/agents/<name>.md`). */
  model: string;
  /** Strict least-privilege tool allow-list (synced into `.qwen/agents/<name>.md`). */
  tools: readonly string[];
  /** Hard ceiling on API turns per invocation (synced into `.qwen/agents/<name>.md`). */
  maxTurns: number;
  /** Harness cost-governance ceiling in USD per run. */
  maxBudgetUsd: number;
  /** Harness wall-clock timeout in milliseconds per run. */
  timeoutMs: number;
  /** Expected output contract validated by downstream gates. */
  outputSchema: string;
  /** True when this agent MUST hold zero write/shell tools (Lethal Trifecta defense). */
  readOnly: boolean;
}

export const AGENTS_CONFIG: Readonly<Record<string, AgentConfig>> = {
  'context-researcher': {
    name: 'context-researcher',
    role: 'Read-only requirement & ZincTM context researcher (Phase 1)',
    tier: 'fast-cheap',
    model: 'google/gemini-3.1-flash-lite',
    tools: [
      'read_file',
      'glob',
      'grep_search',
      'mcp__zinctm__tm_whoami',
      'mcp__zinctm__tm_list_test_cases',
      'mcp__zinctm__tm_list_defects',
      'mcp__zinctm__tm_get_defect',
      'mcp__zinctm__tm_list_comments',
    ],
    maxTurns: 12,
    maxBudgetUsd: 0.25,
    timeoutMs: 120_000,
    outputSchema: 'markdown:team-context.v1',
    readOnly: true,
  },

  'test-plan-creator': {
    name: 'test-plan-creator',
    role: 'Strategic STLC test planner with permission-gated clarifying questions (Phase 1)',
    tier: 'deep-reasoning',
    model: 'openai/gpt-oss-120b',
    tools: ['read_file', 'write_file'],
    maxTurns: 8,
    maxBudgetUsd: 0.60,
    timeoutMs: 180_000,
    outputSchema: 'markdown:test-plan.v1',
    readOnly: false,
  },

  'test-case-creator': {
    name: 'test-case-creator',
    role: 'Grounded financial test case author citing PRD rules & contract IDs (Phase 1)',
    tier: 'balanced',
    model: 'z-ai/glm-5.2',
    tools: ['read_file', 'write_file'],
    maxTurns: 8,
    maxBudgetUsd: 0.50,
    timeoutMs: 180_000,
    outputSchema: 'json:TestCaseArray.v1',
    readOnly: false,
  },

  'case-evaluator': {
    name: 'case-evaluator',
    role: 'Cross-model adversarial case checker (MUST use a distinct model from test-case-creator)',
    tier: 'balanced',
    model: 'anthropic/claude-haiku-4.5',
    tools: ['read_file', 'write_file'],
    maxTurns: 8,
    maxBudgetUsd: 0.40,
    timeoutMs: 120_000,
    outputSchema: 'json:CaseEvaluationArray.v1',
    readOnly: false,
  },

  publisher: {
    name: 'publisher',
    role: 'Mechanical ZincTM publisher for human-approved cases only (fast/cheap model)',
    tier: 'fast-cheap',
    model: 'google/gemini-3.1-flash-lite',
    tools: [
      'read_file',
      'mcp__zinctm__tm_whoami',
      'mcp__zinctm__tm_list_test_cases',
      'mcp__zinctm__tm_create_test_case',
    ],
    maxTurns: 30,
    maxBudgetUsd: 0.25,
    timeoutMs: 180_000,
    outputSchema: 'json:PublishedCaseArray.v1',
    readOnly: false,
  },

  'automation-engineer': {
    name: 'automation-engineer',
    role: 'Playwright POM + fixture spec author & ZincTM script linker (Phase 2)',
    tier: 'balanced',
    model: 'anthropic/claude-haiku-4.5',
    tools: [
      'read_file',
      'write_file',
      'edit',
      'glob',
      'grep_search',
      'run_shell_command',
      'mcp__zinctm__tm_link_script',
    ],
    maxTurns: 40,
    maxBudgetUsd: 1.50,
    timeoutMs: 600_000,
    outputSchema: 'playwright:spec.ts',
    readOnly: false,
  },

  'failure-investigator': {
    name: 'failure-investigator',
    role: 'Read-only failure judge classifying product bugs vs test/locator bugs (Phase 2)',
    tier: 'deep-reasoning',
    model: 'z-ai/glm-5.2',
    tools: ['read_file', 'glob', 'grep_search'],
    maxTurns: 15,
    maxBudgetUsd: 0.50,
    timeoutMs: 180_000,
    outputSchema: 'json:FailureVerdictArray.v1',
    readOnly: true,
  },

  'defect-reporter': {
    name: 'defect-reporter',
    role: 'Mechanical ZincTM defect filer for verified product bugs only (fast/cheap model)',
    tier: 'fast-cheap',
    model: 'google/gemini-3.1-flash-lite',
    tools: [
      'read_file',
      'mcp__zinctm__tm_whoami',
      'mcp__zinctm__tm_list_defects',
      'mcp__zinctm__tm_file_defect',
    ],
    maxTurns: 25,
    maxBudgetUsd: 0.25,
    timeoutMs: 180_000,
    outputSchema: 'json:FiledDefectArray.v1',
    readOnly: false,
  },

  'coverage-fidelity-validator': {
    name: 'coverage-fidelity-validator',
    role: 'Murodil Validator #1 (read-only): audits 100% manual-to-automated step & assertion fidelity',
    tier: 'deep-reasoning',
    model: 'qwen/qwen3-235b-a22b-2507',
    tools: [
      'read_file',
      'glob',
      'grep_search',
      'mcp__zinctm__tm_whoami',
      'mcp__zinctm__tm_list_test_cases',
      'mcp__zinctm__tm_list_defects',
    ],
    maxTurns: 15,
    maxBudgetUsd: 0.60,
    timeoutMs: 180_000,
    outputSchema: 'json:FidelityAuditReport.v1',
    readOnly: true,
  },

  'pr-reviewer': {
    name: 'pr-reviewer',
    role: 'Murodil Validator #2 (read-only): senior QA PR reviewer before human merge',
    tier: 'deep-reasoning',
    model: 'openai/gpt-oss-120b',
    tools: ['read_file', 'glob', 'grep_search'],
    maxTurns: 15,
    maxBudgetUsd: 0.60,
    timeoutMs: 180_000,
    outputSchema: 'markdown:pr-review.v1',
    readOnly: true,
  },

  orchestrator: {
    name: 'orchestrator',
    role: 'Read-only Enterprise STLC Coordinator orchestrating specialist stages behind human/mechanical gates',
    tier: 'deep-reasoning',
    model: 'openai/gpt-oss-120b',
    tools: [
      'read_file',
      'glob',
      'grep_search',
      'mcp__zinctm__tm_whoami',
      'mcp__zinctm__tm_list_test_cases',
      'mcp__zinctm__tm_list_defects',
    ],
    maxTurns: 20,
    maxBudgetUsd: 0.75,
    timeoutMs: 240_000,
    outputSchema: 'markdown:stlc-dispatch-plan.v1',
    readOnly: true,
  },

  'test-healer': {
    name: 'test-healer',
    role: 'Locator-only healer for Kind: locator failures (never weakens assertions)',
    tier: 'deep-reasoning',
    model: 'qwen/qwen3-235b-a22b-2507',
    tools: ['read_file', 'edit', 'glob', 'grep_search', 'run_shell_command'],
    maxTurns: 20,
    maxBudgetUsd: 0.75,
    timeoutMs: 240_000,
    outputSchema: 'markdown:heal-summary.v1',
    readOnly: false,
  },

  'sec-auditor': {
    name: 'sec-auditor',
    role: 'Read-only OWASP ASI01-ASI10 harness & ZincBank security auditor',
    tier: 'balanced',
    model: 'anthropic/claude-haiku-4.5',
    tools: ['read_file', 'glob', 'grep_search'],
    maxTurns: 12,
    maxBudgetUsd: 0.40,
    timeoutMs: 180_000,
    outputSchema: 'markdown:security-audit.v1',
    readOnly: true,
  },

  'exploit-writer': {
    name: 'exploit-writer',
    role: 'Scoped Playwright security PoC author in security/ (RED vulnerable -> GREEN patched)',
    tier: 'deep-reasoning',
    model: 'z-ai/glm-5.2',
    tools: ['read_file', 'write_file', 'edit', 'run_shell_command'],
    maxTurns: 20,
    maxBudgetUsd: 0.75,
    timeoutMs: 300_000,
    outputSchema: 'playwright:security-spec.ts',
    readOnly: false,
  },
};

export default AGENTS_CONFIG;
