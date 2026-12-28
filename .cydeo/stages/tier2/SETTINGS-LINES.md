# Lines to paste into `.qwen/settings.json`

Four lessons each add a few lines to this file. The agent is not allowed to change it, so you paste them yourself.
Paste each block in its own lesson. The order does not matter.

1. Open `.qwen/settings.json`.
2. Find the line named under the lesson. (Ctrl+F searches the file. On a Mac: Cmd+F.)
3. Click at the end of that line and press Enter.
4. Paste the block and save.
5. Close `cydeo` and start it again. It reads this file only when it starts.

Every block ends with a comma because more lines follow it. Keep that comma.
If a red line appears, undo with Ctrl+Z (Cmd+Z) and paste again.

## T2-09: Lock fixtures.ts

Find this line: `"deny": [`

```json
      "Edit(fixtures.ts)",
      "Write(fixtures.ts)",
```

It says: the agent may not edit `fixtures.ts`, and may not write a new one over it.

## T2-11: Switch on the guard

Find the first line of the file: `{`

```json
  "hooks": {
    "PreToolUse": [
      { "matcher": ".*", "hooks": [{ "type": "command", "command": "bash hooks/guard.sh" }] }
    ]
  },
```

It says: before every tool the agent uses, run `hooks/guard.sh` first.

## T2-15: Plug in your own tool

Find the first line of the file: `{`

```json
  "mcpServers": {
    "evidence": { "command": "npx", "args": ["tsx", "mcp/evidence/server.ts"] }
  },
```

It says: there is a tool called `evidence`, and this is how to start it. Then approve it once: `cydeo mcp approve evidence`

## T2-16: Allow your skill

Find this line: `"allow": [`

```json
      "Skill(prove-a-defect)",
```

It says: the agent may open the skill called `prove-a-defect`.
