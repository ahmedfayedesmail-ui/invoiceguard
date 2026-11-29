# Workstream F change requests (from the security audit; each is a todo test in test/f-safety/)

1. Integration: add `"test:security": "node --test --no-warnings test/f-safety/*.test.js"` to package.json (`npm test` only globs `test/*.test.js`, so these tests do not run in it today).
2. E (web): remove or reword the "Network requests made" counter and its card text (S-1). Remove the `window.__report` and `window.__netAfterLoad` hooks from production (S-8).
3. D (report): neutralise markdown from file data in `report.md` (S-2) and keep whole-cell negative numbers unchanged in evidence CSV (S-7).
4. A (engine): `totalsByCurrency` must not be keyed by file data on a plain object (S-3); validate `runAudit` input and `declared` (S-5).
5. B (ingest): `Object.hasOwn` in dictionary lookup (S-4); caps on Fee Preview rows and fields, and an aggregate size cap across files (S-6).
6. Mutation runner (F, after wave0): fail when an anchor matches zero or more than one time.
