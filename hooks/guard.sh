#!/usr/bin/env bash
# Deterministic PreToolUse guard hook (Layer 3 of the 4-layer harness).
# Reads tool-call JSON on stdin, appends an audit line to artifacts/hooks.log,
# and exits 2 (hard block with reason on stderr) on dangerous shell or secret-exfil payloads.
set -euo pipefail

mkdir -p artifacts
PAYLOAD="$(cat)"
TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

TOOL="$(node -e '
const raw = process.argv[1] || "{}";
try {
  const j = JSON.parse(raw);
  console.log(j.tool_name || j.tool || "unknown");
} catch { console.log("unknown"); }
' "$PAYLOAD")"

CMD="$(node -e '
const raw = process.argv[1] || "{}";
try {
  const j = JSON.parse(raw);
  const i = j.tool_input || j.input || {};
  console.log(String(i.command || i.file_path || i.path || ""));
} catch { console.log(""); }
' "$PAYLOAD")"

block() {
  local reason="$1"
  printf '%s BLOCK tool=%s reason="%s" target="%s"\n' "$TS" "$TOOL" "$reason" "${CMD:0:120}" >> artifacts/hooks.log
  echo "BLOCKED by hooks/guard.sh: $reason" >&2
  exit 2
}

# Block destructive commands, outbound exfil, raw env secret dumps, and unapproved pushes.
if printf '%s' "$CMD" | grep -qiE '(^|[;&|[:space:]])(rm[[:space:]]|rmdir[[:space:]]|git[[:space:]]+clean|git[[:space:]]+reset[[:space:]]+--hard|git[[:space:]]+push|curl[[:space:]]|wget[[:space:]]|printenv|env([[:space:]]|$)|export[[:space:]]+-p)'; then
  block "forbidden shell pattern (destructive, outbound network, push, or env exfil)"
fi

if printf '%s' "$CMD" | grep -qE '\$\(|\`|\.env\b'; then
  block "forbidden shell substitution or .env access"
fi

if printf '%s' "$CMD" | grep -qE '(^|/)(pipeline/approvals\.json|cases/|fixtures\.ts|PRD\.md|\.cydeo/contract\.md|\.qwen/settings\.json|scripts/)'; then
  if printf '%s' "$TOOL" | grep -qiE 'edit|write|replace'; then
    block "protected harness or ground-truth file cannot be edited by agent"
  fi
fi

printf '%s ALLOW tool=%s target="%s"\n' "$TS" "$TOOL" "${CMD:0:120}" >> artifacts/hooks.log
exit 0
