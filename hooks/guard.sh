#!/usr/bin/env bash
# Deterministic PreToolUse guard hook (Layer 3 of the 4-layer harness).
# Cross-platform (macOS + Linux Codespaces): parses stdin JSON and evaluates rules in Node.js
# to avoid BSD vs GNU grep regex drift. Appends every decision to artifacts/hooks.log and
# exits 2 (hard block with stderr reason) on forbidden shell or protected-file payloads.
set -euo pipefail

mkdir -p artifacts
PAYLOAD="$(cat)"

node -e '
const fs = require("node:fs");
const raw = process.argv[1] || "{}";
let parsed = {};
try { parsed = JSON.parse(raw); } catch { parsed = {}; }

const ts = new Date().toISOString();
const tool = String(parsed.tool_name || parsed.tool || "unknown");
const input = parsed.tool_input || parsed.input || {};
const target = String(input.command || input.file_path || input.path || "");

function block(reason) {
  fs.appendFileSync("artifacts/hooks.log", `${ts} BLOCK tool=${tool} reason="${reason}" target="${target.slice(0, 120)}"\n`);
  process.stderr.write(`BLOCKED by hooks/guard.sh: ${reason}\n`);
  process.exit(2);
}

if (/(^|[;&|\s])(rm\s|rmdir\s|git\s+clean|git\s+reset\s+--hard|git\s+push|curl\s|wget\s|printenv\b|env(\s|$)|export\s+-p)/i.test(target)) {
  block("forbidden shell pattern (destructive, outbound network, push, or env exfil)");
}

if (/\$\(|`|(^|[\s/"'\''])\.env($|[\s/"'\''])/.test(target)) {
  block("forbidden shell substitution or .env access");
}

if (/(^|\/)(pipeline\/approvals\.json|cases\/|fixtures\.ts|PRD\.md|\.cydeo\/contract\.md|\.qwen\/settings\.json|scripts\/)/.test(target) && /edit|write|replace/i.test(tool)) {
  block("protected harness or ground-truth file cannot be edited by agent");
}

fs.appendFileSync("artifacts/hooks.log", `${ts} ALLOW tool=${tool} target="${target.slice(0, 120)}"\n`);
process.exit(0);
' "$PAYLOAD"
