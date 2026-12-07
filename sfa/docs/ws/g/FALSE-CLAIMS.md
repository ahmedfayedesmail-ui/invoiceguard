# False claims and unproven claims (QA gate owner), against integration 875fca2

Scope: statements the QA gate owner, the tests or the product have made that a reader could take as proof and that are not. Each entry has the source and what the tree shows. Where I could not check, I say so.

## Claims I made that were wrong or weaker than they sounded
1. "ENF-4 shows the mutation set is fine." ENF-4 only checks that each mutation's anchor text exists once. It does not show a mutation bites. X03 (src/engine/rules/d3-dimensions.js, review to claim), X06 (d2-global-change.js, listing to claim) and the retired X15 anchored but no test that names their behaviour went red. X03 survives a-engine, f-safety gate-invariants and d-report. X06 turns only the D1 generated-data hash red, which is incidental. They are not in the guard set until a behaviour test exists.
2. "The claims sweeps assert nothing." True while docs/product was looked up at sfa/docs/product (one level short) and the todo flag was a static truthy string. Both were fixed (b7fc12d). Since then the page half, the report half and the negations half run and pass. The fixtures test failed on one sentence because V5 was widened to every store and the fixture still listed it as must-pass in the US; the rules owner moved it.
3. "B3 and B7 are open." Both were already green on 28f1823. The registry was stale for the whole gate period, not only after the last commit. Both tests are red on 4e671135, so they do discriminate.
4. "B7 is closed" on the first test. The first B7 test accepted a finding or a blind-spot note carrying 9.90. It was tightened to require a D7 finding with netAmount -9.9, lineCount 1 and a title stating "9.90" and "1 line", and it was shown to go red with the D7 finding removed and with the title total removed.

## Claims in the product or tests that are not proof
5. Golden hashes are a record of what the engine printed, not of what is right. 72e89ed and 6d474f3 regenerated them. The commit messages (written by the integrator) say: first regeneration, money moved only between wave 0 (977cae7) and 526c52f, in 9 cases (claimable EUR lower in all 9, none higher); second regeneration, after 641ffe7, exactly 5 cases moved (corpus-1004 121.15 to 103.00, corpus-1005, 1008, gen-3-3 and gen-3-11 to none) with the same sums moved to estimate. I did not diff the regenerated goldens against an independent computation. The integration directory passing (34 of 34) says only that output equals the new goldens.
6. "Proven to differ" means only that the file's own rows show a difference. The tool does not prove a refund is owed. The pages and reports say so; the tests that check the wording are e-web no-verdict-words.test.js and the overclaim-word scan in property EXP-1.
7. No real settlement file is in the repo. Every figure test is on synthetic data, so "accurate" means "equals the ledger of the generator", not "equals Amazon".
8. daysLeft is still computed inside the engine (src/engine/derive/windows.js) and removed before export (src/report/view.js lines 52-53). The guard is the output scan d-no-day-counts. Removing the strip from view.js did not turn that test red in my check on de0e849, so the strip is not what keeps the number out of the bundle; do not describe it as the guard. A (engine) was asked to remove the field.
9. The 60 MB limit is tested at the boundary by the builder (c-runtime budget.test and job.test). The full run at the limit executed on this test machine, not the 2 GB reference box named in src/runtime/budget.js. My own boundary test reading the limit from budget.js is not written.
10. Mutation results shown in my reports come from a copy of the tree with the mutation applied and a subset of directories run, not from the full runner (which refuses a red baseline and exceeds my tool window). The harness run.mjs layers were not run by me on any head after 28f1823.

## What is deferred (9 on 875fca2), each with owner
a-engine: engine-to-bundle clean step case (D); marketplace-name mapper todo (D and the deadlines owner); red team F12c, F18, F12d (A); F8b (A, known limit: 2-row temporary step, 1.00 overcharge, silent below the 3-row minimum; not a pass). f-safety: B8 (F/gate), G4 "all rules" (F, blocked by S-17), S3.17 (A).

## Open policy violation
P6, commit 0c7bf37 "SFA security: fix test counts": subject says fix, no test file changed. tools policy.mjs reports it on every head. It is not cosmetic to the policy check.
