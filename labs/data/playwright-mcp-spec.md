# Custom Playwright MCP Server Spec (`mcp/my-playwright/server.ts`)

Build a lean, real **Playwright MCP server** from scratch in TypeScript over `stdio` transport so any AI agent can inspect live **ZincBank** (`https://zincbank.cydeo.io`) deterministically.

## Runtime & Dependencies (Already Installed — Keep Self-Contained Pure TypeScript!)
- `@modelcontextprotocol/sdk/server/mcp.js` (`McpServer`)
- `@modelcontextprotocol/sdk/server/stdio.js` (`StdioServerTransport`)
- `zod` (`z`)
- `@playwright/test` (`chromium`)
- Node built-ins only (`node:fs`, `node:os`, `node:path`) — do NOT import `.mjs` helper files (keeps `npm run gate` / `tsc --noEmit` strictly clean!)

## Critical MCP Engineering Rules
1. **Never write to `stdout` (`console.log` breaks MCP JSON-RPC frames!).** Use `console.error` only if debugging.
2. **Chromium path safety:** If `process.env.PLAYWRIGHT_BROWSERS_PATH` is unset and `HOME` ends with `/.cydeo/qwen-home`, derive real home via `os.userInfo().homedir` and set `process.env.PLAYWRIGHT_BROWSERS_PATH` (`Library/Caches/ms-playwright` on macOS, `.cache/ms-playwright` on Linux) before launching `chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_MCP_EXECUTABLE_PATH || undefined })`.
3. **SSRF / Scope Security Boundary:** Every tool accepts a relative ZincBank `path` starting with `/` (e.g. `"/login"`, `"/apply"`). Reject any input containing `://`, `..`, `//`, or whitespace, and verify the final `new URL(path, BASE_URL).origin === new URL(BASE_URL).origin` (`https://zincbank.cydeo.io`). Never navigate to external domains or `file://`.
4. **Always close browser/page in `finally`** so headless Chromium never leaks processes.
5. **Audit trail:** Append one line per tool call to `artifacts/mcp-playwright/calls.log`:
   `<ISO timestamp> <toolName> <path> <ok|error>`

## Required Tools (Exact Names & Schemas)

### 1. `pw_inspect_page` (`annotations: { readOnlyHint: true }`)
- **Input:** `{ path: z.string().min(1) }` (relative path on ZincBank, e.g. `"/login"`)
- **Behavior:** Navigate to `https://zincbank.cydeo.io<path>`, wait until `[data-testid]` renders (or `domcontentloaded`), collect page `title`, first `h1`/`h2` text, and the sorted unique list of every `[data-testid]` attribute on the page.
- **Returns:** JSON text `{ url, title, heading, testIdCount, testIds }`.

### 2. `pw_check_text` (`annotations: { readOnlyHint: true }`)
- **Input:** `{ path: z.string().min(1), testId: z.string().regex(/^[a-z0-9-]+$/) }`
- **Behavior:** Navigate to `https://zincbank.cydeo.io<path>`, locate `[data-testid="<testId>"]`, check whether it exists (`count > 0`), and read its trimmed `innerText()`.
- **Returns:** JSON text `{ url, testId, found, text }`.

### 3. `pw_screenshot` (`annotations: { readOnlyHint: false }`)
- **Input:** `{ path: z.string().min(1), name: z.string().regex(/^[a-zA-Z0-9_-]{1,50}$/) }`
- **Behavior:** Ensure `artifacts/mcp-playwright/` exists, navigate to `https://zincbank.cydeo.io<path>`, save a PNG screenshot to `artifacts/mcp-playwright/<name>.png`, and return its exact file path and byte size.
- **Returns:** JSON text `{ url, file, bytes }`.
