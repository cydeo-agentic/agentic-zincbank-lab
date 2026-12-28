# How to grade one bug report

Write PASS only if all four answers are yes. One "no" means FAIL.

1. **Real rule?** The rule it names is in `PRD.md`.
2. **Exact values?** Expected and received are the exact text or amount, not "about" and not a guess.
3. **Real evidence?** It gives a trace path and a screenshot path, and both start with `artifacts/evidence/`.
4. **Right verdict?** It says "product" when the bank broke a rule, and "test" when the test itself is wrong. It never tells you to change the expected value or to add a fixed wait.
