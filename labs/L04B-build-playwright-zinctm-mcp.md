# Build Playwright MCP & ZincTM MCP From Scratch

> "API is for software. MCP is the USB-C port for agents. Never install a black-box server you didn't read — build your own in 5 minutes and prove it with a deterministic smoke test."

**Proof:** `npm run mcp:verify` · **Fell behind?** `npm run catchup -- MCP`

## Why Plain `cydeo` (NOT `cydeo --qa`)?
When you launch `cydeo --qa`, the CLI auto-injects built-in Playwright and ZincTM servers for you. Today you build **both from scratch** using plain `cydeo` so you start with **0 MCPs** and own every line of code.

First verify you start clean (run in your bash shell):
```bash
npm run update
cydeo mcp list
```
*(Expected: `No MCP servers configured.`)*

---

## Lab 1 · Build Your Own Playwright MCP Server From Scratch (`mcp/my-playwright/server.ts`)

1. Open **Terminal 2** and launch plain `cydeo` (NOT `--qa`!):
   ```bash
   cydeo
   ```
2. Paste this prompt into **Terminal 2**:
   ```text
   Read labs/data/playwright-mcp-spec.md carefully and build mcp/my-playwright/server.ts from scratch in strict TypeScript using @modelcontextprotocol/sdk, zod, and @playwright/test (chromium). Follow every rule in the spec: never log to stdout, enforce the ZincBank-only SSRF origin allowlist, append audit lines to artifacts/mcp-playwright/calls.log, and expose pw_inspect_page, pw_check_text, and pw_screenshot. Do NOT read .env yourself and do NOT edit .qwen/settings.json. Then run `npm run mcp:test:playwright` and fix any error until every line says PASS.
   ```
3. In **Terminal 1** (`$ bash`), prove your server deterministically against live `https://zincbank.cydeo.io`:
   ```bash
   npm run mcp:test:playwright
   ```
   *(If any line prints `FAIL`, paste the failure back into Terminal 2 and re-run until every line prints `PASS`, including the live PNG screenshot and SSRF block!)*
4. Register and approve your new server in your bash shell (the AI agent is blocked from editing `.qwen/settings.json` by design — humans control which tools enter the airport!):
   ```bash
   cydeo mcp add -s project my-playwright npx tsx mcp/my-playwright/server.ts
   cydeo mcp approve my-playwright
   cydeo mcp list
   ```
5. **Session Reload Law:** In **Terminal 2**, type `/quit` and relaunch `cydeo` so your new MCP server loads, then test it live:
   ```text
   Use my-playwright pw_inspect_page on /login and pw_screenshot on /login (name: live-login), then compare the returned data-testid list against .cydeo/contract.md.
   ```
   Verify real execution in **Terminal 1**:
   ```bash
   cat artifacts/mcp-playwright/calls.log
   ```

---

## Lab 2 · Build Your Own ZincTM MCP Server From Scratch (`mcp/my-zinctm/server.ts`)

1. *(Optional — Real-World API Key Practice)* Open `https://zinctm.cydeo.io` -> **Profile** -> **Generate Token** and save `ZINCTM_TOKEN=ztm_...` inside gitignored `.env`. Notice: `.qwen/settings.json` denies `Read(.env)` to the AI agent — **only your MCP server process reads `.env`**, so the agent uses ZincTM without ever seeing your token! *(If you skip `.env`, your server automatically falls back to `cydeo login` SSO.)*
2. Paste this prompt into **Terminal 2** (plain `cydeo`):
   ```text
   Read labs/data/zinctm-api-spec.md carefully and build mcp/my-zinctm/server.ts from scratch in strict TypeScript using @modelcontextprotocol/sdk and zod. Follow every rule in the spec: write TypeScript code so the Node server itself loads ZINCTM_TOKEN at runtime (process.env / .env, falling back to ~/.cydeo/config.json SSO) and exchanges it via POST /api/auth/exchange to capture session cookies; expose ALL 9 STLC tools (my_tm_whoami, my_tm_list_requirements, my_tm_update_requirement, my_tm_list_test_cases, my_tm_create_test_case, my_tm_update_test_case, my_tm_review_test_case, my_tm_link_script, my_tm_file_defect - ZERO delete tools!), never log secrets, and append audit lines to artifacts/mcp-zinctm/calls.log. Do NOT read .env yourself and do NOT edit .qwen/settings.json. Then run `npm run mcp:test:zinctm` and fix any error until every line says PASS.
   ```
3. In **Terminal 1** (`$ bash`), prove your server deterministically against live `https://zinctm.cydeo.io`:
   ```bash
   npm run mcp:test:zinctm
   ```
   *(Confirms zero 401 errors, live member profile, real ZincBank Module D requirements, zero delete tools, and zero leaked secrets in `calls.log`!)*
4. Register and approve your ZincTM MCP server in your bash shell:
   ```bash
   cydeo mcp add -s project my-zinctm npx tsx mcp/my-zinctm/server.ts
   cydeo mcp approve my-zinctm
   cydeo mcp list
   ```
5. **Session Reload Law:** In **Terminal 2**, type `/quit` and relaunch `cydeo`, then combine **BOTH servers you built from scratch** in one live QA workflow:
   ```text
   1) Call my-zinctm my_tm_whoami and my_tm_list_requirements (moduleCode: "D").
   2) Call my-playwright pw_inspect_page on /login and /apply.
   3) Summarize which Module D requirements are vague and which live data-testids exist on /login.
   ```

---

## Final Deterministic Proof
Exit the agent with `/quit` (so session traces flush to disk), then run in **Terminal 1** (`$ bash`):
```bash
npm run gate
npm run mcp:verify
```
Confirm **`ALL PROOF PRESENT — BOTH CUSTOM MCP SERVERS VERIFIED LIVE.`** and paste your result in class chat!
