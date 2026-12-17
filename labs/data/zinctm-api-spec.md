# Custom ZincTM MCP Server Spec (`mcp/my-zinctm/server.ts`)

Build a lean, real **ZincTM MCP server** from scratch in TypeScript over `stdio` transport so any AI agent can run the full STLC against live **ZincTM** (`https://zinctm.cydeo.io`): read & update requirements, create/update/review test cases, link automated Playwright scripts, and file verified defects — with **zero delete tools**.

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
2. **Least Privilege:** Expose **ZERO delete tools** (`delete` / `remove` / `drop` / `purge` must not exist on this server).
3. **Zero Secret Leaks:** Never print or log `ZINCTM_TOKEN`, cookies, or headers to `artifacts/mcp-zinctm/calls.log` or tool output.
4. **Audit trail:** Append one line per tool call to `artifacts/mcp-zinctm/calls.log`:
   `<ISO timestamp> <toolName> <httpStatus>`

## ZincTM REST API Endpoints (Base: `https://zinctm.cydeo.io`)
All endpoints return JSON `{ ok: true, data: ... }` or `{ ok: false, error: { code, message } }`. Use exact **camelCase** JSON keys:

- `GET /api/me` -> signed-in member profile (`displayName`, `email`, `role`, `cohort`)
- `GET /api/requirements` (optional query `?moduleCode=D`) -> your ZincBank requirements catalogue
- `PATCH /api/requirements/:id` -> rewrite requirement `{ title?, acceptanceCriteria? }` *(only `title` and `acceptanceCriteria` are allowed; never send `ref`, `seq`, `module`, `moduleCode`, `userId`, or `isTemplate`)*
- `GET /api/test-cases` (optional query `?status=ready&label=...`) -> your test cases (newest first)
- `POST /api/test-cases` -> create test case `{ title, expectedResult, requirementId?, preconditions?, steps?, testType?, priority?, status?, labels? }`
- `PATCH /api/test-cases/:id` -> update test case with any subset of `{ title, expectedResult, requirementId, preconditions, steps, testType, priority, status, labels }`
- `POST /api/test-cases/:id/reviews` -> evaluate/review test case `{ verdict, findings?, summary?, reviewer? }` *(verdict: `'approved' | 'needs_work' | 'rejected'`; non-empty `findings` array required when `verdict !== 'approved'`)*
- `POST /api/scripts` -> link automation script `{ testCaseId, framework?, filePath?, specName?, automationStatus?, notes? }`
- `POST /api/defects` -> file defect `{ title, description?, stepsToReproduce?, expectedResult?, actualResult?, severity?, priority?, requirementId?, testCaseId?, labels? }`
  - Legal `testType`: `'functional' | 'negative' | 'boundary' | 'e2e' | 'api' | 'regression' | 'security'`
  - Legal `status` (test case): `'draft' | 'ready' | 'deprecated'`
  - Legal `severity`: `'S1' | 'S2' | 'S3' | 'S4'` (default `'S2'`)
  - Legal `priority`: `'P1' | 'P2' | 'P3' | 'P4'` (default `'P2'`)

## Required Tools (Exact Names & Schemas — 9 STLC Tools, 0 Delete Tools)

### 1. `my_tm_whoami` (`annotations: { readOnlyHint: true }`)
- **Input:** `{}`
- **Behavior:** Calls `GET /api/me` and returns the JSON profile.

### 2. `my_tm_list_requirements` (`annotations: { readOnlyHint: true }`)
- **Input:** `{ moduleCode: z.string().regex(/^[A-H]$/).optional() }`
- **Behavior:** Calls `GET /api/requirements` (with `?moduleCode=...` when provided) and returns `{ count, requirements }`.

### 3. `my_tm_update_requirement` (`annotations: { readOnlyHint: false }`)
- **Input:**
  ```ts
  {
    id: z.string().uuid(),
    title: z.string().min(1).max(300).optional(),
    acceptanceCriteria: z.string().min(1).max(4000).optional(),
  }
  ```
- **Behavior:** Calls `PATCH /api/requirements/${id}` with ONLY the provided `title` / `acceptanceCriteria` fields and returns the updated requirement.

### 4. `my_tm_list_test_cases` (`annotations: { readOnlyHint: true }`)
- **Input:** `{ status: z.enum(['draft', 'ready', 'deprecated']).optional(), label: z.string().optional() }`
- **Behavior:** Calls `GET /api/test-cases` (with optional `status` and `label` query params) and returns `{ count, testCases }`.

### 5. `my_tm_create_test_case` (`annotations: { readOnlyHint: false }`)
- **Input:**
  ```ts
  {
    title: z.string().min(3).max(300),
    expectedResult: z.string().min(1).max(4000),
    requirementId: z.string().uuid().optional(),
    preconditions: z.string().optional(),
    steps: z.array(z.string()).optional(),
    testType: z.enum(['functional', 'negative', 'boundary', 'e2e', 'api', 'regression', 'security']).optional(),
    priority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
    status: z.enum(['draft', 'ready', 'deprecated']).optional(),
    labels: z.array(z.string()).optional(),
  }
  ```
- **Behavior:** Calls `POST /api/test-cases` (default `status: 'ready'`, `priority: 'P2'`, `testType: 'functional'`) and returns the created test case (including its live `id` and `key`, e.g. `ZTM-201`).

### 6. `my_tm_update_test_case` (`annotations: { readOnlyHint: false }`)
- **Input:**
  ```ts
  {
    id: z.string().uuid(),
    title: z.string().min(3).max(300).optional(),
    expectedResult: z.string().min(1).max(4000).optional(),
    requirementId: z.string().uuid().optional(),
    preconditions: z.string().optional(),
    steps: z.array(z.string()).optional(),
    testType: z.enum(['functional', 'negative', 'boundary', 'e2e', 'api', 'regression', 'security']).optional(),
    priority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
    status: z.enum(['draft', 'ready', 'deprecated']).optional(),
    labels: z.array(z.string()).optional(),
  }
  ```
- **Behavior:** Calls `PATCH /api/test-cases/${id}` with ONLY the provided patch fields and returns the updated test case.

### 7. `my_tm_review_test_case` (`annotations: { readOnlyHint: false }`)
- **Input:**
  ```ts
  {
    id: z.string().uuid(),
    verdict: z.enum(['approved', 'needs_work', 'rejected']),
    findings: z.array(z.string()).optional(),
    summary: z.string().max(2000).optional(),
    reviewer: z.string().optional(),
  }
  ```
- **Behavior:** Calls `POST /api/test-cases/${id}/reviews` and returns the created review record.

### 8. `my_tm_link_script` (`annotations: { readOnlyHint: false }`)
- **Input:**
  ```ts
  {
    testCaseId: z.string().uuid(),
    framework: z.enum(['playwright', 'selenium-java', 'api', 'other']).optional(),
    filePath: z.string().max(500).optional(),
    specName: z.string().max(300).optional(),
    automationStatus: z.enum(['not_automated', 'in_progress', 'automated', 'blocked']).optional(),
    notes: z.string().optional(),
  }
  ```
- **Behavior:** Calls `POST /api/scripts` (default `framework: 'playwright'`, `automationStatus: 'automated'`) to link an automated Playwright test back to the ZincTM test case.

### 9. `my_tm_file_defect` (`annotations: { readOnlyHint: false }`)
- **Input:**
  ```ts
  {
    title: z.string().min(3).max(300),
    description: z.string().min(5),
    expectedResult: z.string().min(1),
    actualResult: z.string().min(1),
    stepsToReproduce: z.string().optional(),
    severity: z.enum(['S1', 'S2', 'S3', 'S4']).optional(),
    priority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
    requirementId: z.string().uuid().optional(),
    testCaseId: z.string().uuid().optional(),
    labels: z.array(z.string()).optional(),
  }
  ```
- **Behavior:** Calls `POST /api/defects` and returns the created defect JSON (including its live ZincTM `key`).
