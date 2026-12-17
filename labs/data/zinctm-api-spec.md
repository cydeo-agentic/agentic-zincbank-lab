# Custom ZincTM MCP Server Spec (`mcp/my-zinctm/server.ts`)

Build a lean, real **ZincTM MCP server** from scratch in TypeScript over `stdio` transport so any AI agent can read requirements, list test cases, and file verified defects against live **ZincTM** (`https://zinctm.cydeo.io`).

## Runtime & Dependencies (Already Installed — Keep Self-Contained Pure TypeScript!)
- `@modelcontextprotocol/sdk/server/mcp.js` (`McpServer`)
- `@modelcontextprotocol/sdk/server/stdio.js` (`StdioServerTransport`)
- `zod` (`z`)
- Node built-ins (`node:fs`, `node:os`, `node:path`, native `fetch`) — do NOT import `.mjs` helper files (keeps `npm run gate` / `tsc --noEmit` strictly clean!)

## How ZincTM Authentication Works (Zero 401s!)
ZincTM uses **session cookies** (NOT `Authorization: Bearer` on data endpoints). Support **both** clean auth paths automatically inside your MCP server:

1. **Personal Access Token in `.env` (`ZINCTM_TOKEN=ztm_...`):**
   - Generate a token at `https://zinctm.cydeo.io` -> Profile -> Generate Token and save `ZINCTM_TOKEN=ztm_...` in gitignored `.env`.
   - Security architecture: `.qwen/settings.json` denies `Read(.env)` to the AI agent, so **only your Node MCP server process reads `.env` via `fs.readFileSync('.env', 'utf8')`** — the AI agent never sees your secret token!
   - Exchange the `ztm_...` token for session cookies:
     `POST https://zinctm.cydeo.io/api/auth/exchange` with JSON body `{ "token": zinctmToken }`
   - Capture every `Set-Cookie` header (`res.headers.getSetCookie?.() ?? []`), keep `name=value`, and replay `cookie: <jar>` plus `x-zinctm-surface: mcp` on every subsequent API request.
2. **Automatic Fallback (`cydeo login` SSO):**
   - If `ZINCTM_TOKEN` is not in `.env` or `process.env`, read `join(realHome, '.cydeo', 'config.json')` (where `realHome = process.env.CYDEO_REAL_HOME || os.userInfo().homedir`), call `POST ${cfg.proxyBaseUrl ?? 'https://ai.cydeo.com/api/v1'}/zinctm-token` with `Authorization: Bearer ${cfg.token}` to mint a short-lived `ztm_` token, then exchange it via `POST https://zinctm.cydeo.io/api/auth/exchange`!

## Critical MCP & Security Rules
1. **Never write to `stdout`** (`console.log` breaks JSON-RPC stdio frames).
2. **Least Privilege:** Expose **ZERO delete tools** (`delete` / `remove` must not exist on this server).
3. **Zero Secret Leaks:** Never print or log `ZINCTM_TOKEN`, cookies, or headers to `artifacts/mcp-zinctm/calls.log` or tool output.
4. **Audit trail:** Append one line per tool call to `artifacts/mcp-zinctm/calls.log`:
   `<ISO timestamp> <toolName> <httpStatus>`

## ZincTM REST API Endpoints (Base: `https://zinctm.cydeo.io`)
All endpoints return JSON `{ ok: true, data: ... }` or `{ ok: false, error: { code, message } }`.

- `GET /api/me` -> signed-in member profile (`displayName`, `email`, `role`, `cohort`)
- `GET /api/requirements` (optional query `?moduleCode=D`) -> ZincBank requirements catalogue
- `GET /api/test-cases` (optional query `?status=ready`) -> your test cases
- `POST /api/defects` -> file a defect (body: `{ title, description, stepsToReproduce, expectedResult, actualResult, severity, priority, labels }`)
  - Legal `severity`: `'S1' | 'S2' | 'S3' | 'S4'` (default `'S2'`)
  - Legal `priority`: `'P1' | 'P2' | 'P3' | 'P4'` (default `'P2'`)

## Required Tools (Exact Names & Schemas)

### 1. `my_tm_whoami` (`annotations: { readOnlyHint: true }`)
- **Input:** `{}`
- **Behavior:** Calls `GET /api/me` and returns the JSON profile.

### 2. `my_tm_list_requirements` (`annotations: { readOnlyHint: true }`)
- **Input:** `{ moduleCode: z.string().regex(/^[A-H]$/).optional() }`
- **Behavior:** Calls `GET /api/requirements` (with `?moduleCode=...` when provided) and returns `{ count, requirements }`.

### 3. `my_tm_list_test_cases` (`annotations: { readOnlyHint: true }`)
- **Input:** `{ status: z.enum(['draft', 'ready', 'deprecated']).optional() }`
- **Behavior:** Calls `GET /api/test-cases` (with `?status=...` when provided) and returns `{ count, testCases }`.

### 4. `my_tm_file_defect` (`annotations: { readOnlyHint: false }`)
- **Input:**
  ```ts
  {
    title: z.string().min(3),
    description: z.string().min(5),
    expectedResult: z.string().min(1),
    actualResult: z.string().min(1),
    stepsToReproduce: z.string().optional(),
    severity: z.enum(['S1', 'S2', 'S3', 'S4']).optional(),
    labels: z.array(z.string()).optional(),
  }
  ```
- **Behavior:** Calls `POST /api/defects` and returns the created defect JSON (including its live ZincTM `key`, e.g. `BUG-001`).
