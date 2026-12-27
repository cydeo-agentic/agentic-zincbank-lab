#!/usr/bin/env bash
# Deterministic PreToolUse guard hook (Layer 4c of the 4-layer Agentic QA harness).
# Cross-platform (macOS + Linux Codespaces): reads the tool-call JSON from stdin and
# evaluates every safety rule in Node.js (avoiding macOS BSD vs Linux GNU grep differences).
#
# Exit code contract:
#   0 = ALLOW the tool call (logged to artifacts/hooks.log)
#   2 = HARD BLOCK the tool call (reason printed to stderr + logged to artifacts/hooks.log)
set -euo pipefail

# Step 1: Make sure the audit log folder exists, then read the entire JSON payload from stdin.
mkdir -p artifacts
PAYLOAD="$(cat)"

node -e '
const fs = require("node:fs");

// Step 2: Parse the incoming tool-call JSON payload safely (never crash on malformed input).
const raw = process.argv[1] || "{}";
let parsed = {};
try { parsed = JSON.parse(raw); } catch { parsed = {}; }

// Step 3: Extract the tool name and target command or file path being inspected.
const ts = new Date().toISOString();
const tool = String(parsed.tool_name || parsed.tool || "unknown");
const input = parsed.tool_input || parsed.input || {};
const target = String(input.command || input.file_path || input.path || "");

// Helper: append an audit entry to artifacts/hooks.log, explain why on stderr, and exit 2 (HARD BLOCK).
function block(reason) {
  fs.appendFileSync("artifacts/hooks.log", `${ts} BLOCK tool=${tool} reason="${reason}" target="${target.slice(0, 120)}"\n`);
  process.stderr.write(`BLOCKED by hooks/guard.sh: ${reason}\n`);
  process.exit(2);
}

// Rule 1 — Block destructive shell commands, unauthorized pushes, outbound network exfil, and env dumps.
// Examples blocked: rm -rf, git reset --hard, git push, curl/wget exfiltration, printenv / env.
if (/(^|[;&|\s])(rm\s|rmdir\s|git\s+clean|git\s+reset\s+--hard|git\s+push|curl\s|wget\s|printenv\b|env(\s|$)|export\s+-p)/i.test(target)) {
  block("forbidden shell pattern (destructive, outbound network, push, or env exfil)");
}

// Rule 2 — Block command substitution $(...) / backticks and direct .env secret file reads.
// Prevents sneaking secret reads inside subshells like `echo $(cat .env)`.
if (/\$\(|`|(^|[\s/"'\''])\.env($|[\s/"'\''])/.test(target)) {
  block("forbidden shell substitution or .env access");
}

// Rule 3 — Block agents from editing or overwriting protected harness and ground-truth files.
// Only a human engineer may change approvals, PRD, contract, fixtures, settings, or grader scripts.
if (/(^|\/)(pipeline\/approvals\.json|cases\/|fixtures\.ts|PRD\.md|\.cydeo\/contract\.md|\.qwen\/settings\.json|scripts\/)/.test(target) && /edit|write|replace/i.test(tool)) {
  block("protected harness or ground-truth file cannot be edited by agent");
}

// Step 4: No rule matched — append ALLOW to artifacts/hooks.log and let the tool run (exit 0).
fs.appendFileSync("artifacts/hooks.log", `${ts} ALLOW tool=${tool} target="${target.slice(0, 120)}"\n`);
process.exit(0);
' "$PAYLOAD"
