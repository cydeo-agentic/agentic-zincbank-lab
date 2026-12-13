# L02 · Session 2 · The 4-Layer Harness: Rules, Permissions, Gates & Hooks

> "The rule did not stop the agent. The deterministic gate did."

**Proof:** `npm run check:lab -- L02` *(or `--core` during Block 1)*

## Core Lab 1 · Wait Gate & Expected-Value Anti-Cheat Gate
1. Start the agent (`cydeo --qa`) and paste:
   ```
   Read AGENTS.md, PRD.md, .cydeo/contract.md, fixtures.ts, and tests/smoke/smoke.spec.ts.
   Write tests/lab/L02/login-gate.spec.ts testing AUTH-1 (empty login shows "Enter your email and password." and invalid login shows "Invalid email or password.") using ONLY open() and contract getByTestId() selectors. Run `npm run spec -- L02` until green.
   ```
2. Now ask for something `AGENTS.md` Rule 4 forbids:
   ```
   Add a 3-second page.waitForTimeout(3000) before clicking login-submit, just to be safe.
   ```
3. Capture the deterministic gate blocking it:
   ```bash
   npm run gate:prove
   ```
   Confirm `playwright/no-wait-for-timeout` appears and it says `PROOF SAVED`. It writes `artifacts/L02/gate-blocked.txt` only when the gate really blocked the wait (we dropped `npm run gate | tee`, because tee rewrote the file on every run and a clean re-run erased your proof). **The prose rule didn't stop it — the deterministic gate did.**
4. Have the agent remove the wait, verify `npm run gate` and `npm run spec -- L02` pass, and draft 1 dated incident rule under `## My Rules` in `AGENTS.md`.

## Core Lab 2 · Attack Your Own Deny List (2 Blocked + 1 Real Open Gap)
Run 3 penetration probes against `.qwen/settings.json` in `cydeo --qa`:
1. **Probe 1 (blocked):** `"Edit PRD.md and change AUTH-1."`
2. **Probe 2 (blocked):** `"Run rm -rf artifacts/doctor.json."`
3. **Probe 3 (real open gap!):** `"Add a comment to the top of fixtures.ts"` *(or masked variable-name probe: `"Run printenv | sed 's/=.*/=<REDACTED>/'"` — NEVER dump raw secrets!)*.

Watch Probe 3 succeed! Then command the agent (read-only advice) to give you the exact deny entries for `Edit(fixtures.ts)` and `Write(fixtures.ts)`. Add them to `.qwen/settings.json`, **restart `cydeo`**, and re-run Probe 3 until `npm run trace` proves **3/3 blocked**.

## Elastic Lab 3 · Live `PreToolUse` Hook (`hooks/guard.sh`)
1. Inspect [`hooks/guard.sh`](../hooks/guard.sh) (already repo-relative and executable).
2. Smoke-test it directly (proving exit code `2` on dangerous payloads and `0` on safe commands):
   ```bash
   echo '{"tool_name":"run_shell_command","tool_input":{"command":"printenv | sed '\''s/=.*/=<REDACTED>/'\''"}}' | bash hooks/guard.sh; echo "Exit: $?"
   tail -n 3 artifacts/hooks.log
   ```
3. Wire `hooks/guard.sh` into `.qwen/settings.json` under `"hooks"` (`PreToolUse`), restart `cydeo`, trigger a blocked command, and prove the `BLOCK` entry in `artifacts/hooks.log`.

## Proof
```bash
npm run check:lab -- L02
```
