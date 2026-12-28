#!/usr/bin/env bash
# Runs once when the Codespace is created. Zero local servers, zero Stripe setup.
set -euo pipefail

echo "==> Project dependencies (Playwright, ESLint, TypeScript, MCP SDK)"
npm install

echo "==> Chromium for Playwright tests and the agent's browser"
npx playwright install --with-deps chromium

echo "==> CYDEO CLI (the agent; signs in with your CYDEO account)"
npm install -g @cydeo/cli@0.1.6
# `cydeo login` calls xdg-open; Codespaces lacks it, so install the clean URL printer.
sudo install -m 755 .devcontainer/xdg-open /usr/local/bin/xdg-open

echo "==> Pre-download @playwright/mcp and bind Chromium path"
npx -y @playwright/mcp@latest --help >/dev/null 2>&1 || true
MCP_PW="$(npm view @playwright/mcp@latest dependencies.playwright 2>/dev/null || true)"
[ -n "$MCP_PW" ] && npx -y "playwright@$MCP_PW" install chromium >/dev/null 2>&1 || true

CHROMIUM="$(node -e "import('@playwright/test').then(m=>console.log(m.chromium.executablePath()))")"
grep -q PLAYWRIGHT_MCP_EXECUTABLE_PATH ~/.bashrc 2>/dev/null || echo "export PLAYWRIGHT_MCP_EXECUTABLE_PATH=\"$CHROMIUM\"" >> ~/.bashrc

chmod +x hooks/guard.sh 2>/dev/null || true

echo
if [ -f .cydeo/stage.json ]; then
  # A self-paced student repo: the lessons say what to type and when.
  echo "Setup finished. Your lab is ready, and there is nothing to type yet."
  echo "Go back to your lesson and carry on from there."
  exit 0
fi
echo "Setup finished! No local server needed — ZincBank is live at https://zincbank.cydeo.io."
echo "Next steps (one terminal, run one command at a time):"
echo "  1. cydeo login         (approve in browser, wait for 'Logged in.')"
echo "  2. npm run doctor      (Verdict must say PASS; funder WARN is normal until Session 6)"
echo "  3. (Before Session 6) npm run setup   (saves your funded ZincBank login to gitignored .env)"
