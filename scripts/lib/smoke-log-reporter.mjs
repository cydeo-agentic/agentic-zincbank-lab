// A Playwright reporter: adds one line per smoke run to artifacts/smoke-runs.log. T1-23 asks the student to break one
// assertion on purpose, look at the report, and repair it. The next run wipes the red result, so it is kept here.
import { appendFileSync, mkdirSync } from 'node:fs';
import { failureKind } from './specs.mjs';

export default class SmokeLogReporter {
  tests = [];

  onTestEnd(test, result) {
    if (!/[\\/]tests[\\/]smoke[\\/]/.test(test.location.file)) return;
    this.tests.push({
      id: test.title.match(/SMOKE-\d+/)?.[0] ?? test.title,
      status: result.status,
      kind: result.status === 'passed' ? 'passed' : failureKind(result.error?.message).kind,
    });
  }

  onEnd() {
    if (!this.tests.length) return;
    mkdirSync('artifacts', { recursive: true });
    appendFileSync('artifacts/smoke-runs.log', `${JSON.stringify({ at: new Date().toISOString(), tests: this.tests })}\n`);
  }

  printsToStdio() { return false; }
}
