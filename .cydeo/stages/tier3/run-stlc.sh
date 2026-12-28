#!/usr/bin/env bash
# The outer loop: run your agent, check its work, try again. It always stops, and it never says "finished" when it is not.
# Test it for free: npm run test:runner       Run it for real: bash run-stlc.sh       Halt it: touch STOP
set -euo pipefail

MAX_ATTEMPTS="${MAX_ATTEMPTS:-2}"             # brake 1: never more than this many tries
TIMEOUT_SEC="${TIMEOUT_SEC:-180}"             # brake 2: one try may take this many seconds
AGENT_CMD="${AGENT_CMD:-cydeo --approval-mode auto-edit -p \"Use the failure-investigator then test-healer agents to repair broken locators only.\"}"
GATE_CMD="${GATE_CMD:-npm run heal:check}"    # the check that decides. It is code, not an agent.

# Run one command, but stop it after TIMEOUT_SEC seconds.
limit() {
  if command -v timeout > /dev/null; then timeout "$TIMEOUT_SEC" bash -c "$1"; return; fi
  # A Mac has no `timeout` command. This line does the same job there.
  perl -e 'my $s = shift; my $p = fork; if (!$p) { setpgrp; exec @ARGV } $SIG{ALRM} = sub { kill "-TERM", $p; exit 124 }; alarm $s; waitpid $p, 0; exit $? >> 8' "$TIMEOUT_SEC" bash -c "$1"
}

LAST=""                                       # what the check said last
attempt=1
while [ "$attempt" -le "$MAX_ATTEMPTS" ]; do
  if [ -f STOP ]; then                        # brake 3: the STOP file
    echo "STOP file found. Halted before attempt $attempt."
    exit 3
  fi
  echo "=== Attempt $attempt of $MAX_ATTEMPTS ==="
  code=0
  limit "$AGENT_CMD" || code=$?
  if [ "$code" -eq 124 ]; then echo "The agent needed more than $TIMEOUT_SEC seconds, so it was stopped."; fi
  if LAST="$(bash -c "$GATE_CMD" 2>&1)"; then
    echo "$LAST"
    echo "The check passed on attempt $attempt. Finished."
    exit 0
  fi
  echo "The check failed on attempt $attempt."
  attempt=$((attempt + 1))
done

# No tries left. Write down where it got stuck and exit 3, never 0.
cat > BLOCKED.md <<EOF
# BLOCKED: this work is not finished

- Tries used: $MAX_ATTEMPTS
- Time: $(date -u +%Y-%m-%dT%H:%M:%SZ)
- The check that failed: \`$GATE_CMD\`

## What the last check said

\`\`\`
$LAST
\`\`\`
EOF
echo "Stopped after $MAX_ATTEMPTS tries. Read BLOCKED.md."
exit 3
