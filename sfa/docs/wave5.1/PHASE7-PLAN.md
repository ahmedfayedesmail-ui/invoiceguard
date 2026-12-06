# Phase 7: what full verification means here, and how it will be reported

Phase 7 is the last thing that runs, on the final head, with a clean tree and nothing else running in the sandbox. The rule from the mandate is exact facts: HEAD, tree, inventory, retirements, and a mutation run on that same head.

## Order

1. **Freeze.** Final code commit. No edits after this point except the verification record itself.
2. **Full inventory.** `node tools/gate.mjs --out /tmp/final-gate` runs every stage and every directory under `test/` plus the v1 root tests. Record the row for every directory: pass, fail, todo, and any timeout (a timeout is not a failure: it is re-run with a longer window and the row says so).
3. **Mutation on the final head.** `node tools/gate.mjs --only integrity` first, then `node tools/mutate.mjs <lo> <hi>` in ranges sized to finish inside one window, then the same for the remaining ranges. Record: mutations attempted, killed, survived, and any that could not run with the reason. A survivor is reported as a survivor, never dropped from the count.
4. **Exact facts.** `git rev-parse HEAD`, `git rev-parse HEAD^{tree}`, `git status --porcelain` empty, the rulepack blob, and the count of tracked files. Every number in the report comes from that run, not from an earlier one.
5. **Retirements.** The list with reasons and replacement tests: A2-S2 (retired in place, replacement A2-S2R), A2-S3 and A2-S4 (retired for the uncapped refusal log, replacements A2-S3R and A2-S4R). Each with the file it lives in.
6. **Bundle.** `git bundle create` of the branch, `git bundle verify`, and the sha256, delivered with the report.
7. **Levels.** Each claim in the report carries its honesty level: proven by a test in this run, proven by a test in this run under a named limit, not proven, or unknown. No claim is stated above the level its evidence supports, and no two levels are summed into one number.

## What counts as a pass

- A directory passes when its own runner exits zero and its pass count is at or above the floor in `tools/gate-floor.json`.
- A test that is skipped must be a retirement with a reason in the code and in the report. A skip without one is a failure of this plan, not a detail.
- A mutation is killed when at least one test fails on the mutated copy. A mutation that survives is reported with the test that should have caught it, and either a new test is added (if the code is right) or the code is fixed (if it is wrong) before the final head is frozen.

## What the report will not do

- It will not quote a pass rate before the inventory finishes.
- It will not present a rate-pack money figure as claimable, add a re-post amount to a total, or carry an amount on an Amazon-invoicer item: those rules are unchanged and are re-checked by the money-smoke stage.
- It will not describe a single-user local workspace as team-ready, or a local server as deployed.
- It will not average the gold dataset disagreement away: 44 agree, 1 differs, 1 not comparable, with the reason for the one that differs.

## If a reviewer's finding lands after the freeze

The finding is fixed, the fix gets a test that failed first, and the final head moves. Then this plan runs again from step 2 on the new head, because a verification of an older head is not a verification of this one.

## Excluded from the mutation kill set, with reasons

Two test files are excluded from the kill set in both runners (`tools/mutate.mjs` and `tools/mutate-scoped.mjs`). Both are excluded
because an isolated copy of `sfa/` cannot run them, not because they fail on the code:

- `test/f-safety/mutation-runner.test.js` (F-M1) re-runs the manifest integrity check inside the mutated copy. The anchor is gone
  there by construction, so it goes red for every mutation. The integrity check runs once, outside the copy, as the gate's first stage.
- `test/b-ingest/vidr-parity.test.js` imports the v1 parser and the v1 fixtures from outside `sfa/` (`../../../src/vidr.js`, the
  monorepo root). In an isolated copy that module does not exist, so the file fails on the unmutated copy with ERR_MODULE_NOT_FOUND
  and would make every mutation look caught. It is a real parity test: it runs in the gate, in the real tree, where the v1 files are,
  and it is 2 pass / 0 fail there in 0.15 s. The cost of excluding it is stated: a mutation to `sfa/src/ingest/vidr.js` is not caught
  by this file; the other b-ingest tests still cover that parser.
