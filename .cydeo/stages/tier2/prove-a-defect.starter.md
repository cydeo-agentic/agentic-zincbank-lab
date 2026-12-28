---
name: prove-a-defect
description: TODO write one sentence that says what this skill does and when to use it
---

# Prove a ZincBank defect

## Steps
1. Read `artifacts/failures.md` and `artifacts/status/<area>.json`, or call the read-only `read_failure_evidence` tool. If failures.md says every test passed and points to `artifacts/failures.prev.md`, read that file instead.
2. Quote the broken rule word for word from `PRD.md` under **Expected**.
3. Copy the Expected value, the Actual value, the case ID, the trace path and the screenshot path exactly as they are written.

## Output template
```markdown
# [<Case ID>] <one-line title>
PRD rule: <exact rule ID>
Steps: 1. ... 2. ... 3. ...
Expected: <exact value from the PRD or the approved case>
Actual: <exact value the bank gave>
Evidence:
- Spec: <file:line>
- Trace: <path to trace.zip>
- Screenshot: <path to screenshot.png>
Severity: <who loses what>
```

## Rules
- Never invent an ID, an amount or a file path. If something is missing, write "not available".
- Never change the failing test to make it pass.
