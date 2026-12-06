# Testing the Settlement Fee Auditor

All data in every test is SYNTHETIC. No test touches the network (the browser journeys fail if a response arrives from outside the page's origin).

Two client rules drive the design:
1. A bug that is found becomes a regression test, before it is fixed.
2. An unrun test is never a passing test.

## The two commands

Run from `sfa/`.

| Command | What it does | Expected runtime* |
|---|---|---|
| `node test/g-quality/harness/run.mjs` | Full system: policy, every test file (one process per file, per-file timeout), the real-Chrome browser tests, the open-bug check, the legacy mutation manifests, and the extended mutations | see "Measured runtimes" |
| `node test/g-quality/harness/run.mjs --fast` | Fast subset: policy, every non-browser test file with 25 random cases per property instead of 150, and the open-bug check. No browser, no mutations, no eval gate | about 30 s |

Open bugs: the FULL run is RED while any bug in `bugs.json` is open (strict by default; `--lenient-open` turns that off for debugging). The fast run lists them and passes. The release gate is a green full run, so no delivery happens until these are fixed and the registry is empty. Environment: `SFA_PROP_RUNS`, `SFA_FUZZ_RUNS` (random cases per property, default 150), `SFA_SEED` (first seed, default 1000, a failing seed is printed in the message so it can be replayed), `CHROME_BIN`, `SFA_FILE_TIMEOUT_MS` (per file, default 240 s).

*Measured on a 1-CPU sandbox. A laptop with more cores is faster because mutation runs are sequential per mutation but each test file is its own process.

## No silent skipping (what makes the runner fail)

| Condition | Result |
|---|---|
| a test is skipped, todo or cancelled | FAIL |
| a file runs zero tests (Node reports an empty file as one passing test named after the file; the runner sees through that) | FAIL |
| a file exceeds its timeout (a hang) | FAIL |
| `SFA_SKIP_UI` is set | FAIL, the quality runner never skips the browser layer |
| a mutation survives, errors, times out, or its anchor is not found exactly once (so it never ran) | FAIL |
| the unmutated copy is not green before mutating | FAIL (otherwise every mutation would look "caught") |
| the number of caught legacy mutations differs from the number in the manifests | FAIL |
| a test in `*.open.js` unexpectedly passes | FAIL (promote it) |
| a `test.skip`, `.only`, `todo`, `|| true`, `assert.ok(true)` or an assertion-free test in the quality layers | FAIL (policy) |
`test/g-quality/harness/enforcement.test.js` plants each of these defects in a scratch copy and requires the runner to fail with the right message.

## Layers

| Layer | Where | What it proves |
|---|---|---|
| Frozen v1 tests, wave-0 contracts and golden master | `test/*.test.js`, `test/contracts`, `test/integration` | Owned by Integration. Inventory below. |
| Property tests | `test/g-quality/property/invariants.test.js`, `export.test.js` | Invariants for ANY generated input (150 random scenarios each): no NaN, totals equal the sum of claimable parts (also in whole cents), an unreliable or unverified finding is never claimable, a held file never produces a claimable amount, rules that carry no claimable money never do, every finding cites a row that exists (single-file findings), a healthy file gives no claimable finding, claimable D1 money never exceeds what the generator injected, determinism, currencies never mix, an invalid or expired rule pack never produces D9, claim windows never crash or go negative, exports never overclaim and never contain formula, control or bidi characters. |
| Fuzz tests | `test/g-quality/fuzz/fuzz.test.js` | Random junk, 15 kinds of mutated real-shaped files (truncate, drop or duplicate lines, garble amounts and dates, drop a column, CRLF plus BOM, null bytes, 200 KB cell, short lines, shuffles), stacked mutations, hostile regexes, 5 MB single lines: never crash, never exceed 8 s per case, and the claimable total never goes above the clean file's (no confident wrong number). A true hang is killed by the per-file timeout and fails the run. |
| Synthetic seller scenarios | `test/g-quality/harness/scenarios.js`, `fixtures/`, `scenarios.test.js` | 30 realistic failure shapes as files plus expected findings. Fixtures are committed and must be byte-identical to the builders (`node test/g-quality/harness/gen-fixtures.mjs` regenerates). Expected money comes from the generator's independent ledger or from the construction, never from engine output. |
| Browser journeys | `test/g-quality/e2e/journeys.ui.test.js` | 9 seller stories in real Chrome: happy path with the ledger amount on the page, held (cut-off) file, wrong report types, duplicate upload, hostile SKU text, a new upload replaces old results, network blocked (fetch, XHR, WebSocket get no response), the synthetic demo, a 30,000-row file. Selectors live in one `SEL` object. |
| Extended mutations | `test/g-quality/harness/mutations-ext.mjs` | 30 extra mutations aimed at the guarantees above (totals, currency mixing, claimability of listing rules, refs, refund handling, thresholds, gate flags, export honesty). Runs the quality layers and the fast legacy tests for each. |
| Legacy mutations | `tools/mutate.mjs` plus manifests | Owned by F. The runner checks that every manifest entry was caught. |
| Policy and registry | `test/g-quality/harness/policy.mjs`, `bugs.json`, `known-theatre.json` | See "Regression policy". |

## Regression policy

`bugs.json` is the registry. A bug found by any layer is added there in the same commit as its test.
- `status: open`: the test lives in `test/g-quality/property/open-bugs.open.js` (not a `.test.js`, so the generic recursive runner and the mutation runs do not execute it). It states the CORRECT behaviour and must FAIL today. The runner prints it loudly on every run. If it ever passes, the run fails with "FIXED, move this test into the main layer" so the registry cannot go stale.
- `status: fixed`: the test was promoted into a normal `*.test.js` and the entry is flipped.
- Historical fixes (S1.. P2-5) must still have a test title mentioning them.
- A commit whose subject says fix, bug or regression must change a file under `test/`.
- Known theatre in frozen legacy files is listed in `known-theatre.json` and reported every run. A new pattern of the same kind fails.

## Inventory of the tests that existed (v1, 78 tests)

| File | Tests | What it proves | Weakness found |
|---|---|---|---|
| `adversarial.test.js` | 23 | hostile and odd input does not crash, exports are safe | assertions are mostly "does not throw" plus a few wording checks |
| `hardening.test.js` | 23 | S1-S9 integrity guards: totals reconcile, cut files held, duplicate collapse, refund netting, rename disclosure | solid, one fixed seed (11) per case |
| `round3.test.js` | 22 | rule pack validation, D9, deadlines, encoding, coverage | pack fixture only |
| `round4.test.js` | 15 | P2 fixes, ReDoS timing, scale | the scale test is wall-clock based (it flaked once, bound loosened to 10 s) |
| `scenarios.test.js` | 15 | S1-S13 engine scenarios against the generator ledger | seeds are fixed, so only 15 data shapes |
| `regression.test.js` | 11 | frozen corpus of 10 seeded cases | pins current behaviour, including current bugs (it would also pin B1 and B2 as correct) |
| `eval.test.js` | 4 | precision and recall on 120 seeds, healthy-file false alarm | contains `assert.ok(... \|\| true)` which can never fail (known theatre); recall and precision are measured against the generator the engine was built beside |
| `ui.test.js` | 2 (8 asserted checks per test) | page works, zero network, hostile text shown as text, failed upload clears results | needs Chrome; has an `SFA_SKIP_UI=1` switch (the quality runner refuses it) |

Skipped tests found: 2 (both the `SFA_SKIP_UI` gate). TODO or FIXME comments in tests: 0. A test that passes without asserting: 1 assertion (the `|| true`), no test without any assertion.

## Open bugs found by this system (all currently failing tests, none fixed here)

See `test/g-quality/harness/bugs.json` for owners, seeds and numbers.
- B1 D4 is labelled estimate-based but is claimable and is summed into the claimable total.
- B2 A finding that spans several files cites rows with the first row's file: refs point at wrong rows.
- B3 File upload order changes finding ids and first dates (D6).
- B4 With CRLF plus BOM, row references are not physical line numbers.
- B5 A file without a `transaction-type` or `order-id` column is accepted as reliable and the claimable total goes up.
- B6 The case text prints "Calculated difference" for non-claimable findings.

## Adding to the system

- New rule or guard: add a property or scenario first, watch it fail, then fix. Register any engine bug in `bugs.json`.
- New mutation: append to `mutations-ext.mjs` (the policy checks its anchor is unique) or to the client's manifest.
- New scenario: add to `scenarios.js`, run `gen-fixtures.mjs`, commit the fixtures.
- Changing the UI: only `SEL` in the journeys file should need to change.

## Known gaps

- The user-research problem database was not available to this workstream. The 30 scenario shapes come from the failure classes in `docs/` and rules D1-D9. They are not yet traceable to database rows.
- Everything is synthetic. No real Amazon file has been run, so "realistic" means "shaped like the documented schema", not validated on real exports.
- Property and fuzz tests use the current `runAudit`, `parseSettlement` and `export.js` through the legacy facades. They only use contract fields that wave 0 keeps (findings, claimable, refs, totalsByCurrency, health). Once `claimState` exists, add the invariants `claimable === (claimState === 'claimable')` and "no estimate_only finding has money".
- Mutation coverage of the new v2 module files depends on each owner's manifest. The extended mutations anchor on legacy facade files and will need re-anchoring after wave 2 moves the code.
- Open-bug tests must be read as a to-do list, not a pass.
