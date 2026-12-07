> CURRENT STATUS (round 3, head c276ea2 on local/sfa-round3; the pushed PR #7 head is 3f7566c). The matrix BELOW is history for integration head 875fca2 and its counts do not apply. Current gate on c276ea2, every stage green: a-engine 174, b-ingest 118, c-runtime 55, contracts 33, d-report 345, e-web 100, f-safety 234, final-review 85, g-quality 83, h-deadlines 53, h-oversize 44, h-redteam 12, integration 34, oracle 14, w1-real 21, w2-unread 12, w3-source 18, v1-root 80 (1515 pass, 0 fail, 0 todo); mutation manifest 326 entries, integrity OK; golden 24 cases stable; money smoke 24. The 20 round-2 mutations (970-989) were re-run on this round's tree (a rebuilt copy of it) and all are caught by behavior tests; the older 306 were not re-run in round 3.
> STILL NOT PROVEN, in plain words: accuracy against real Amazon Settlement files (none has been used; all data is synthetic; see docs/REAL-FILE-TEST-PLAN.md), whether Amazon accepts any claim, rule-pack selection per seller (the headline limit), and the CI job on GitHub itself (it exists locally in .github/workflows/ci.yml as job "sfa" and has not run there).

# SFA v2 completion matrix on integration 875fca2

Head: 875fca2 (tree 039afef04745) = 6d474f3 + the s12 patch only (git diff 6d474f3 875fca2 shows check.js, scenarios.js, one expected.json). Run by the QA gate owner, labelled: tree only, per-directory with SFA_PROP_RUNS and SFA_FUZZ_RUNS 25 (a 25-sample, not the full 150), harness `run.mjs` layers NOT run (exceeds my tool window), no full-sample property run. Verdicts are proven, partly proven, unproven. A directory passing is not used as evidence for any row; named tests are.

## Numbers (passed / deferred / failed / not run, deferred held out of passed)

| Directory | Tests | Passed | Deferred (todo) | Failed |
|---|---|---|---|---|
| a-engine | 160 | 154 | 6 | 0 |
| b-ingest | 116 | 116 | 0 | 0 |
| contracts | 26 | 26 | 0 | 0 |
| d-report | 321 | 321 | 0 | 0 |
| h-deadlines | 53 | 53 | 0 | 0 |
| h-oversize | 44 | 44 | 0 | 0 |
| integration | 34 | 34 | 0 | 0 |
| f-safety | 185 | 182 | 3 | 0 |
| c-runtime | 42 | 42 | 0 | 0 |
| e-web | 32 | 32 | 0 | 0 |
| v1 root | 80 | 80 | 0 | 0 |
| g-quality property | 33 | 33 | 0 | 0 |
| g-quality e2e | 9 | 9 | 0 | 0 |
| g-quality fuzz | 6 | 6 | 0 | 0 |
| g-quality harness (enforcement, scenarios) | 35 | 35 | 0 | 0 |
| Total | 1176 | 1167 | 9 | 0 |

Red delta vs 28f1823 (pre-gate, 61 failed, 12 deferred): 61 to 0 failed; deferred 12 to 9 (the 4 claims sweeps now run and pass; one new todo, the market-mapper one). Not comparable on count of tests (892 then, more now, new tests were added).
policy.mjs: 171 files, 7 registered bugs, 0 open, 1 violation: P6, commit 0c7bf37 "SFA security: fix test counts" says fix but changes no test file. Not cosmetic to the policy check; it will fail the policy gate until the message or a test file changes.

## Deferral list (9), with owner (confirmed by Main) and reason
1. a-engine "a clean step case: engine output builds a bundle without throwing": waits for D (report branch dafcfce). Owner D.
2. a-engine "A every marketplace-name mapper is the one in src/engine/market.js": D and the deadlines owner swap imports. Owner D / deadlines.
3. red team F12c, 4. F18, 5. F12d: open red-team scenarios. Owner A (engine-side triage).
6. red team F8b: known limit (2-row temporary step, 1.00 overcharge). Stays a known limit, cause stated here; it is NOT counted as a pass. Owner A.
7. f-safety B8 "a held finding claimable with HELD_* reason codes": Main ruling 08:33. Owner F / gate.
8. f-safety G4 "all rules": blocked by S-17 (estimate_only keeps money, bundle refuses to build). Owner F.
9. f-safety S3.17 "encoding reaches report.dataQuality by code": waits for A to pass decodeBytes().issues into runAudit. Owner A.

## The 12 points

| # | Point | Evidence (named test or artefact) | Verdict | What would prove it |
|---|---|---|---|---|
| 1 | Opens; non-technical seller understands | e2e J1 "happy path: one fee step is shown with money, formula, row references, the does-not-prove line, and zero network requests"; J8 "synthetic demo"; e-web "E-web phone/desktop: journey, rejection states, results, honesty properties, no network"; keyboard.test.js. Understanding by a person is not tested by anything. | partly proven | A reviewer read-through of the seller strings. No automated test proves comprehension. |
| 2 | Supported files upload and are validated before analysis | budget.test "boundary: exactly 60 MB passes; one byte over is refused as TOO_LARGE before any decoding"; e2e J3 "wrong report type: old flat file and old XML refused with a migration message"; b-ingest 'fee preview: unknown or wrong schema is refused loudly with a named code'; e-web encoding-refusal.test.js; settlement-columns-published-format.test.js. | proven for the named refusals; partly proven for "supported files" as a set | A test that runs every supported file type from the corpus (corpus-1001..1012 goldens, now green) through validation and names each type. |
| 3 | A full analysis runs start to finish | e2e J1, J9 "a large file (about 30,000 rows) finishes within 60 s"; c-runtime job.test "bytes in, report out: identical to calling runAudit"; integration goldens 34/34 (corpus and gen cases, regenerated once on the frozen head, NOT independently verified by me). | partly proven | An independent check of the regenerated goldens: I have not diffed the regenerated goldens against the product's old output, only that they now match. |
| 4 | Accurate, traceable, reviewable | invariants PROP-1 (I1-I9), B1, B2 (refs point at the real rows), EXP-4 (evidence CSV quotes the original line verbatim); G1 gate invariants (X01 mutation bites 32 tests); X02 bites 8; scenarios s12 now estimate_only with 6.65 in estimate and 0 claimable. Accuracy against Amazon's own figures cannot be tested here. | partly proven | Real settlement files with known answers; none exist in the repo (all synthetic). |
| 5 | Observed vs estimate vs proven-to-differ distinguishable | gate-invariants "no estimate, comparison or unchecked finding is ever claimable, and none of their money is"; EXP-1c overlap counted once (HELD_OVERLAP); e-web s71-chip-values.test.js and claim-states.test.js; e-web estimate card "not t-confirmed". "Proven to differ" is only what the file's own rows show; the tool says it does not prove a refund is owed. | proven for the three states in the gate and on the page; the meaning of "proven" is limited and stated | Nothing further for the states. The caveat on "proven" stays in the matrix. |
| 6 | Evidence and reports download | e2e J5 "hostile SKU ... evidence CSV has an evidence download" (link present; CSV text checked in scenario s27 because the page blocks blob fetch); d-report bundle tests (directory, not named individually here); d-route-matrix "route artefacts are present exactly when the store is verified". | partly proven | A test that clicks every download in the browser and compares the bytes with the bundle (the page blocks fetch of blob URLs by design, so not done today). |
| 7 | No data and no error disappears silently | B7 (tightened: D7 finding carries amount -9.9 and count 1 in its title, bites proven), no-silent-loss #1/#2 (count and signed amount, plural-aware regex, bites proven), X26 (a bad file is named in dataQuality, a-engine "a bad file and a good file: ok true, partial true, the bad file named"), B3, c-runtime "a worker that dies mid-run gives a loud WORKER_DIED refusal and never a report". | partly proven | The integrator's two property tests (ids both directions, money never missing from the export) are not mutation-proved; mutation set by integrator, else mine. |
| 8 | Large files work within a published, tested limit, stated to the seller | Published number: 60 MB summed over all inputs, about 330,000 rows, memory up to about 19 times the text on the widest shape tested, roughly 1,150 MB at the limit (src/runtime/budget.js; the earlier 7 to 8 times and 470 MB are withdrawn as the at-limit figure, 2026-12-07); measured on the 300k-unique-SKU shape at 54.7 MB: 401 MB sampled heap peak, maxRSS 1,268 MB, measured completion floor 650 MB declared (707 MB as v8 reports it) and a pre-flight estimate of about 1,050 MB, 1.49x the floor (docs/ws/c/BUDGET.md). Tests: budget.test "the declared limit is 60 MB and every size cap derives from it", "boundary: exactly 60 MB (one file or several summing to it) passes; one byte over is refused", "the optional inputs count toward the same 60 MB", "the seller sentence carries the limit, the row estimate and the memory figure"; job.test "AT the declared limit (a real file just under 60 MB) the whole job completes"; limit-agreement.test (engine and page cap agree); web/app.js lines 63-64 render limitSentence. e-web "over the total size limit is a held state, and cancel stops a long run". | partly proven | My own boundary test reading the limit from budget.js (59 MB passes, 61 held, 60 MB across files its own case) is NOT written; the at-limit run is builder-authored and ran on this machine, not the 2 GB reference box named in budget.js. |
| 9 | Named technical, security, adversarial tests pass | f-safety 182 pass, 0 fail, 3 todo (B8, G4 all rules, S3.17); a-engine red team F12c, F18, F12d, F8b deferred. | partly proven | The 9 deferrals closed or named with owners (listed above). F8b is a known limit and cannot be a pass. |
| 10 | UI and UX at a professional level | e-web phone and desktop journeys (32 pass); keyboard.test.js; e2e J1-J9. I have inspected no screenshots on this head. | unproven | A screenshot pass on phone and desktop width that I inspect, by me or a named reviewer. |
| 11 | Whole journey tested with varied synthetic files | scenarios.test 31/31 (30 scenario fixtures); e2e 9; fuzz 6; property 33 at 25 samples; integration 34 goldens. | partly proven | Full-sample property run (150 cases) and harness run.mjs layers; not run here. |
| 12 | Every claim and stated property has real test evidence | bugs.json: 7 registered, 0 open, policy.mjs P4 clean; claims sweeps: page half, report half and negations run and PASS on this head with the scanner unchanged (product output clean against the V5 list incl. the widened scope); ENF-4 passes; X02 and X31 bite on this head (X02: 7 tests red incl. JPY/KWD/mixed currencies and G1; X31: both d-no-day-counts tests red). Not proven: X03 and X06 (they guard no behaviour, see below); claims fixtures were not regenerated from product output (the stale fixture sentence was moved by the rules owner, not me); daysLeft is still carried inside the engine (windows.js) and removed only at the view: a latent leak, covered only by the output scan d-no-day-counts; F's registry not cross-checked by me. | partly proven | X03/X06 tests; fixtures regenerated from product output; A removes daysLeft from the engine; a cross-check of F's registry both ways. |
| 13 | Intentional visible reduction (extra row, ruling): no case-text-N or submission-N files, no actions, routes, document lists or attach for stores whose route is not verified (everything but Amazon.com today). On Amazon.com they stay. | d-route-matrix.test.js "route artefacts are present exactly when the store is verified" (per store); "a blank or unrecognisable marketplace prints no action for a store we cannot identify"; "route_status says unstated on every finding of an unverified store"; "the check bites: a planted route sentence or file on an unverified store is found"; "an unverified store reads Route not checked for this store everywhere". Also read by me: gate-invariants G4 runs on a US-store fixture (US(files) swaps Amazon.es for Amazon.com) and G4b 'on an unverified store (the original Amazon.es fixture) no case-text file exists, and the US control does have one'; e-web engine-demo-fixture 'engine demo report fixture, ES and DE store (no verified route): ... no case-text or submission link'; ui-states links case-text only for a finding whose route loaded. | proven as a reduction; intentional visible reduction, not a defect | Nothing further for the reduction itself. |

## Mutation set status (ENF)
- ENF-4 passes on 875fca2 (every extended mutation anchors once). X02 and X31 re-proved on this head.
- X03 (d3-dimensions.js: proposal review to claim): changes a D3 dimension finding from held to a claim proposal. Survives a-engine, f-safety gate-invariants and d-report. No test names the behaviour. It does NOT belong in the guard set until one does. Behaviour test not written yet.
- X06 (d2-global-change.js: proposal listing to claim): changes a D2 schedule-change listing into a claim proposal. Only the D1 generated-data hash goes red, which is incidental. Same position.
- X15 retired, replaced by X31 (a day count reaches the seller, next-step.js).
- Owed and not done: mutation 715 label rename (a change dated after the step day, lag below 0; exists only on the deadlines branch; C17 must catch it by name), S-27 one-byte pin check (pin test passes in a-engine; vacuity check not done), my 60 MB boundary test, B1 entry check in bugs.json (B1 is "fixed" in the registry; the 111 + estimate flip + G1 text I owe is not written).

## My own false claims, reported
- I reported the ENF-4 anchor-only check as proof earlier; it showed only anchoring. It said nothing about whether a mutation bites. X03, X06 and X15 anchored and guarded nothing behavioural.
- My earlier claims-path patch reported "sweeps assert nothing" before noticing the todo was a static truthy value; both causes are fixed now.

## Update on a059349 (tree 086a2553), supersedes the gap list above
Per-directory, 25-run property/fuzz sample, harness run.mjs layers NOT run: a-engine 160/154 pass/6 deferred; b-ingest 116/116; contracts 26/26; d-report 321/321; h-deadlines 53/53; h-oversize 44/44; integration 34/34; f-safety 185/182/3 deferred; c-runtime 42/42; e-web 34 tests, 33 pass, 1 FAIL (claim-states: "vacuous: no finding has a checklist", the fixture UX has pending; red tree for that test only); root 80/80; property 33/33; e2e 9/9; fuzz 6/6; harness enforcement+scenarios 35/35. Deferred at runtime: 9 (same 9 as 875fca2). policy.mjs: 172 files, 7 bugs 0 open, 1 violation (P6 commit 0c7bf37). policy.mjs also prints a static count of 37 todo tests in 11 files; that is a text scan, the runtime todo count is 9.
- Point 10: proven for the finding card, downloads block, Report health (UX head 2be4339 images, looked at by me), and the ES finding card on a059349 in real Chrome shows no "What Amazon asks for" section and the sentence "None of this money is set aside as not claimed" (1 hit; "Nothing is held as not claimed" 0 hits). Wording defect open: lowercase fragment "still at the new level in the last row of the file".
- 60 MB boundary: my earlier "not written" was FALSE. test/c-runtime/budget.test.js already has the boundary test (60e6 passes, 60e6+1 TOO_LARGE, split files, optional inputs count). Bite-proved: total >= cap goes red (tests 4 and 5), cap+1e6 red, file cap >= red (test 4).
- X03/X06: test/d2-d3-gate-states.test.js names the behaviour (D3 needs_review/NEEDS_REVIEW, D2 listing_only/LISTING_ONLY). Bite-proved: X03 mutation turns test 1 red only; X06 turns test 2 red only. Restored.
- S-27: one byte flipped in redteam/scenarios.mjs, pin test red by name, restored, green.
- 715 (lag < 0 guard in src/engine/derive/calendar.js:59): no mutation of that name exists in any branch I can reach. I applied the mutation by hand (removed `lag < 0 ||`): 6 tests red incl. C17 by name, C1, C3, C5, C6, C9. Restored. It is not registered in mutations-ext.mjs.
- B1 bugs.json: status fixed, test property/invariants.test.js "B1 ", fixedBy "A gate round 2"; text read, not changed.
- Still open: goldens not independently verified; fixtures not regenerated from product output; F8b HTML order unverified; D1 daysLeft latent leak removed per 6ecf240 (daysLeft no longer produced) so that note is stale.

## Round 4: changed ruling on held findings (2026-12-01)

This CHANGES an earlier ruling. Before, a held finding was "claimable but held": it counted under the filing axis as held money and still got paste-ready claim text. The operator (WhatsApp, Dec 1 07:12, relayed by the parent) changed it:

- A held finding reads **needs review** and shows its specific hold reason.
- Its amount is in no claimable total (it sits in the needs-review bucket). `totals.byCurrency.<cur>.filing.held` is now 0 for these.
- No case-text or submission file is written for it, so nothing reads as a proven claim.
- The hold reason is kept as separate data on the finding (`claimHold`, written by the engine gate step in `src/engine/derive/claim-holds.js`), so the seller can see what confirms it.
- "Claimable" now needs: fees verified, the required evidence present (today: the Fee Preview report), and a documented, usable filing route.

Tests: `test/f-safety/held-not-claimable.test.js` (red first), B8 in `bundle-integrity.test.js` rewritten, `RT-ROUTE`, orderless-overlap, w1-real and w2-unread expectations moved to the new ruling. Mutations 990-992. Golden regenerated once: every finding gained `claimHold: []`; the per-case diff showed no state, money, CSV or Markdown change in the 24 cases (the golden does not exercise a held case; the held case is pinned in f-safety).
Consequence: without a Fee Preview, a clean US D1 reads needs review. This is intended and conservative.
