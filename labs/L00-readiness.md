# L00 · Readiness (5 minutes, once)

No local server and no Stripe sandbox needed — ZincBank is live at `https://zincbank.cydeo.io`.

1. Open this repository in a GitHub Codespace. Click **Trust Folder & Continue** if prompted and wait for **Setup finished** (~2 minutes).
2. Sign in to CYDEO AI Lab:
   ```bash
   cydeo login
   ```
   Cmd/Ctrl+click the URL, sign in at `ai.cydeo.com/login` with your Hive email (tick Cloudflare Turnstile if shown), approve, and wait for `Logged in.`
   *(If Qwen shows a VS Code Companion popup, choose `3. No, don't ask again`.)*
3. Save your personal ZincBank student login (`zinc.<name>.<code>@zinc.test`) to gitignored `.env`:
   ```bash
   npm run setup
   ```
4. Verify every connection is green:
   ```bash
   npm run doctor
   npm run check:lab -- L00
   ```
Every line must say `PASS`.
