# Reviewer acceptance scenarios for SFA v2

Reviewer: independent QA review. Tested commit for the baseline run: feat/sfa-v2 @627b644 (engine), feat/sfa-v2-report @b103d15 (report).
Everything here builds its own synthetic settlement files. No repo fixtures, no network, no dependency on the reviewer's sandbox.

## Run (fresh clone)
    git clone https://github.com/ahmedfayedesmail-ui/invoiceguard.git && cd invoiceguard && git checkout <branch>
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
- F12a (12): one settlement split by rows across two files, same id, same true total on both summary rows. Expect ok=true, claimable money 2.50, no DUPLICATE_UPLOAD. Bug: DUPLICATE_UPLOAD "uploaded twice".
- F12b (12): same rows uploaded twice with settlement ids 1 and 2. Expect refused or flagged, or no D8 listings and money at most 2.50. Bug: 20 D8 listings.
- F13 (13): posted-date-time written T23:30:00-08:00 (07:30 UTC next day). Expect firstDay 2026-10-06, or the finding names its time-zone basis in assumptions. Bug: 2026-10-07 with no basis.
The checks are mine; where an owner believes the expected value is wrong, argue it with the source, do not edit the check silently.

## legacy-scripts.tar (the exploratory scripts behind findings 1 to 19)
Needs env: SFA_SRC=<clone>/sfa (engine) and, for tot.mjs, sub.mjs, sub2.mjs, SFA_REPORT_SRC=<report-branch clone>/sfa.
- t1 baseline step; t2 and t3 and t4 and t6 and t7 and t8 the individual adversarial files; t5 evidence CSV (findings 9, 10); tot.mjs totals integrity across EUR, JPY, GBP and a non-reconciling file (held: totals equal parts); sub.mjs lists requirements classified "present" (finding 14); sub2.mjs prints every requirement's status per pack plus RULE_TO_CHECKLIST (findings 15, 16).
They print results rather than assert. lib.mjs is their shared generator.
