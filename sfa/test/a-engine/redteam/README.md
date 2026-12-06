# Reviewer acceptance scenarios for SFA v2

Reviewer: independent QA review. Tested commit for the baseline run: feat/sfa-v2 @627b644 (engine), feat/sfa-v2-report @b103d15 (report).
Everything here builds its own synthetic settlement files. No repo fixtures, no network, no dependency on the reviewer's sandbox.

## Run (fresh clone)
    git clone https://github.com/<account>/invoiceguard.git && cd invoiceguard && git checkout <branch>
    node run.mjs <clone>/sfa                 # all scenarios, exit code 1 on any failure
    node run.mjs <clone>/sfa F2 F3           # selected ones
Files: gen.mjs (file generator), scenarios.mjs (definitions with check functions), run.mjs (runner). Node 20+.
Baseline at 627b644: C0, C1 PASS (controls). F1 to F13 all FAIL (13 failures) - each must fail before its fix and pass after.
C0 and C1 must keep passing after every fix.

## Scenarios (exact expectations). "Claimable money" = sum of money of findings with claimable=true.
- C0 control: 10 orders at 3.00 then 10 at 3.50, qty 1. Expect one D1, money 5.00, 10 units.
- C1 control: qty 3, fee 9.00 then 10.50 per line (3.00 to 3.50 per unit), 5 lines each. Expect D1 7.50, 15 units.
- F1 (finding 1): referral band crossing. Price 20.50 at 8% then 19.50 at 15%. Expect claimable D5 money 0.00. Bug: 8.16.
- F2 (2): Amazon.de single SKU, fee 2.90 to 3.20 from 2026-10-15 (peak window start). Expect claimable D1 money 0.00. Bug: 3.00.
- F3 (3): same SKU, 8 orders Amazon.de at 3.00 then 8 on Amazon.es at 3.60. Expect claimable D1 money 0.00. Bug: 4.80.
- F4a/F4b (4): 5 fees at 3.50 vs 3.00 baseline, each followed by +0.50 credit on an Order-type (a) or Adjustment-type (b) row, same order line and fee name. Net paid 3.00. Expect claimable D1 money 0.00. Bug: 2.50.
- F5 (5): 5 new-level fees fully reversed (+3.50, Refund rows) and no transaction-type column. Expect money 0.00, or claimable=false plus a note naming the missing column. Bug: 2.50, no note.
- F6 (6): partial reversal +0.50 per 3.50 fee on Refund rows. Net 3.00. Expect claimable D1 money 0.00. Bug: 2.14.
- F7 (7): full reversal, column present. Expect no D1 finding that is claimable with money 0.00. Bug: one such finding.
- F8 (8): fee 3.00 x5, 3.50 x5, 3.00 x5. Expect a D1 finding with money 2.50. Bug: nothing at all, not even a listing.
- F11 (11): new-level fee rows have an empty sku. Expect a note that says 5 fee lines were skipped for no SKU (regex: the number 5 near the word sku in notes, data quality, unchecked or explained text). Bug: only "Only 5 usable lines".
- F12a (12): one settlement split by rows across two files, same id, same true total on both summary rows. Under owner decision 6 the expectation is a HOLD: both parts `split_unverified`, no total tied, nothing claimable, nothing in any total, completenessChecked false, and a run sentence naming both files, saying nothing in the files says they are all of it and that a person has to confirm the set. Amazon's settlement report has no part, page, sequence or total-parts column, so a match on the total never merges files. The old expectation (ok=true, claimable 2.50 EUR) was the join on a total match and is removed.
- F12e/F12f (12): a file uploaded twice, or two files sharing half or more of their lines, is a DUPLICATE refusal, never a split: no reconcile entry may be called `split_unverified`, and nothing may offer to confirm a file and its copy as "all of it".
- F12g/F12i/F12j/F12k/F12l/F12m/F12p (12): the rest of the hold: a part with no total of its own, a part that misses its own subtotal (a mismatch, when the files state different totals), a set whose lines do not add to the total they state (both figures and the gap shown, no "not called wrong"), different periods (never "same period"), repeated lines (never "lines do not repeat"), three parts held together, and different stated totals.
- F12n/F12o (12): a held part cannot make money claimable whichever end of a D1 step it holds.
- F12q/F12r (12, decision B): one settlement id in two currencies is held with both currencies named, never merged, never confirmed, and never called a file that does not add up.
- F12s..F12y (12, decision A): a person confirms the file set. The settlement becomes `split_confirmed` (never `ok`), its findings may be claimable, and every figure says the tool could not check completeness and who confirmed it, on what date. A confirmation is refused without the right or without a typed reason, is void when a file is added or its hash changes (with a recorded event), never covers another settlement id, and never makes a set whose lines do not add up claimable.
- F12b (12): same rows uploaded twice with settlement ids 1 and 2. Expect refused or flagged, or no D8 listings and money at most 2.50. Bug: 20 D8 listings.
- F13 (13): posted-date-time written T23:30:00-08:00 (07:30 UTC next day). Expect firstDay 2026-10-06, or the finding names its time-zone basis in assumptions. Bug: 2026-10-07 with no basis.
The checks belong to the red team. An owner who thinks an expected value is wrong sends the red team the argument with its source; the red team changes the check and the digest in redteam-pin.test.js is updated in the same commit.

## legacy-scripts.tar (the exploratory scripts behind findings 1 to 19)
Needs env: SFA_SRC=<clone>/sfa (engine) and, for tot.mjs, sub.mjs, sub2.mjs, SFA_REPORT_SRC=<report-branch clone>/sfa.
- t1 baseline step; t2 and t3 and t4 and t6 and t7 and t8 the individual adversarial files; t5 evidence CSV (findings 9, 10); tot.mjs totals integrity across EUR, JPY, GBP and a non-reconciling file (held: totals equal parts); sub.mjs lists requirements classified "present" (finding 14); sub2.mjs prints every requirement's status per pack plus RULE_TO_CHECKLIST (findings 15, 16).
They print results rather than assert. lib.mjs is their shared generator.

## Added in round 2
- F12c (12): overlapping downloads, 30% shared. Expect 6.00 (single-file truth) or a refusal. Bug @69aebbd: 8.00, 16 units.
- F18 (18): baseline in a non-reconciling file. Expect claimable=false. Bug @69aebbd: claimable 3.00, no reason.
Pass mechanisms @69aebbd (by hand): F3 real fix (series keyed by marketplace); F8 real detection; F12a is now a hold (decision 6), not a join; F12b passes by a refusal at >=50% shared lines only; F1 passes by a blanket D5 hold (needs_review for every D5 finding, true faults included); F4, F6, F7 netting and zero-net rules.
- F12d (12 guard): separate orders with identical sku/date/amount in two files must both count: expect 6.00, 12 units. Protects against over-eager dedupe. @69aebbd it passes (nothing is deduped below 50%).
- F8b (8, known limit): 2-row temporary step. Silent today.

## Fixtures (round 3)
fixtures/submit-states-report.json + fixtures/submit-states-settlement.txt: a schemaVersion-2-shaped report with three findings: D1 RDY-1 (claimable, submitState ready, no blockers), D1 BLK-1 (claimable, submitState blocked, blockers HELD_CLAIM_ID_MISSING and HELD_CLAIM_ATTACH), D5 HLD-1 (needs_review, blocked, NOT_CLAIMABLE). Totals EUR: claimable 5.40 (ready 3.00, blocked 2.40), needsReview 20.40. Builds a full bundle with src/report buildBundle (13 files). Totals use the report module's shape (money, minor, count per bucket), see the integration finding 21. Regenerate: legacy/fixture.mjs.
