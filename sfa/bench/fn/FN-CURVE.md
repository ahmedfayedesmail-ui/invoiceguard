# FN curve re-measure at d864ff4 (after B10 and the two D5 fixes). Previous curve below, measured at 27b288b.

SYNTHETIC TECHNICAL level only. Not Financial Logic, not Commercial Readiness, not Real-world. No real-file accuracy claim.
Every number below was measured on product commit d864ff4 (shared-set run pin: srcTree d3bea44b, srcDirty false). Harness: sweep.mjs gained
`uncR` (reason class of the not-checked entry per SKU) and the `fee-ee`/`ref-ee` families (lines either side, days param). No product change, no threshold change.
Shared set: make-set.mjs --seed 20261202 (100 clients, same ledger as before: 39 fee + 16 referral issues). Sweeps REPS=25, edge REPS=20, noisy panel 200 runs.
Reproduce from sfa/ (sequential): make-set, run.mjs --product-commit d864ff4, shared-misses.mjs, `REPS=25 node bench/fn/sweep.mjs <family>` for fee-pct fee-abs fee-nb fee-na ref-pts ref-nb ref-na fee-ee ref-ee, `node bench/fn/edge.mjs`, `NOISYN=200 node bench/fn/cand.mjs <name>` (run from sfa/).
Counts of the per-class table are measured values; "found" = a finding of the rule family on that SKU, any claim state.

## R1. Shared set (TP / FP)
| class | previous (27b288b) | now (d864ff4) |
|---|---|---|
| fee step (T3, all files) | 37/39 | 37/39 (same two misses: C014 earlier=1 line, C082 earlier=2 lines) |
| referral step (T3) | 16/16 | 16/16 |
| total TP | 53/55 | 53/55 |
| single-period-file (T1) | 52/55 | 52/55 |
| FP clean+decoy (50 clients) / other SKUs of issue clients | 0 / 0 | 0 / 0 |
| FP noisy clean runs (200) | 0 | 0 |
Why unchanged: no shared-set step is under 12%, so the lowered thresholds cannot show here. The two misses are still silent in the finding list, but are now listed as not checked with the short side named (earlier level).

## R2. Delta size (3 bases for fee, 3 prices for referral, 25 reps per cell)
| class | previous | now | direction |
|---|---|---|---|
| fee step % | 1-4.5%: 0%; 5%: 67%; 5.5%+: 100% | 1-4%: 0%; 4.5%+: 100% (n=75 each) | better. 4.0% exactly is still missed (0/75); the boundary lies between 4.0 and 4.5; 4.5 not sub-divided |
| fee absolute (cents, 3.10 and 8.37 fees) | 0.20 on 3.10: 100% | 0.12 or less: 0%; 0.15, 0.20, 0.30: 50% (n=50 each, the 3.10 base is found, the 8.37 base is not: 0.30 is 3.6%) | consistent: percent-bound |
| referral points | 0.25/0.5/0.75: 0%; 1.0: 72%; 1.25+: 100% | 0.25: 0%; 0.5 and above: 100% (n=75 each) | better (0.5pt and 1.0pt now 100%, was 0% and 72%) |
Smallest reliably detected (100% in all cells): fee 4.5% (was 5.5%), referral 0.5 points (was 1.25). Nothing got worse in this class. 0.25 points and 4% remain undetected by design.

## R3. Run length (step +30% fee / +5 points referral, 25 reps; "lines" = priced order lines of the SKU on that side)
| lines | fee earlier | fee later | referral earlier | referral later |
|---|---|---|---|---|
| 0 | found 186/186 (via Fee Preview, D2) | 0/114, silent | 0/179, silent (by design) | 0/106, silent |
| 1 | 0/102, listed not checked (short earlier level) | 0/142, listed (too few lines to confirm) | 0/88, listed not checked (short earlier level) | 0/163, listed unconfirmed change |
| 2 | 0/111, listed | 0/130, listed | 0/91, listed | 0/117, listed unconfirmed change |
| 3 | 81/81 | 120/120 | 90/90 | 100/100 |
| 4+ | 100% | 100% | 100% | 100% |
Previous: same detection (0 below 3, 100% from 3), but referral with 1-2 lines on either side was silent. Now it is listed. Remaining silence: 0 lines on a side (referral earlier by design, both later 0 lines), and 0 later lines for fee and referral.
Not-checked lists for misses (all rows of the sweeps): fee later<3: 272 of 386 listed, 114 silent (0 later lines); referral later<3: 280 unconfirmed-change entries, 106 silent (0 lines); referral earlier 1-2: 179 listed, 179 (0 lines) silent; fee earlier 1-2: 213 listed.

## R4. Three lines either side of the change (fee-ee / ref-ee, 4050 trials each, short files; counts found/trials by earlier/later lines)
Both rules, identical: 3/3 86/86, 3/4 69/69, 3/5 60/60, 4/3 93/93, 4/4 54/54, 4/5 39/39, 5/3 50/50, 5/4 31/31, 5/5 41/41. Every pair with 2 or fewer lines on either side: 0 found (e.g. 2/2 0/177, 3/2 0/129, 2/3 0/136, 1/3 0/147, 3/1 0/112, 4/2 0/66).
So the cliff is exactly 3 on both sides, for both rules, including the D5 boundary look-ahead and run-median cases (no pair at 3+ on both sides was missed, none got worse).
Unconfirmed-change list for the 3/2 or 3/1 and 3/0 cases (referral, 3+ earlier, later 1-2 lines): 250 entries "unconfirmed change", 6 silent (0 later lines). Fee: 250 entries under the D1 trailing-change note, 6 silent. Earlier side 1-2 lines (3+ later): 351 entries, referral and fee, "short earlier level" listed; 27 referral cases with 0 earlier lines are silent (not detectable by design).
Both sides under 3 (1011+84 trials, all 0 found): 1011 listed (some note), 84 silent (a side with 0 lines).

## R5. Period edges (step on days 10-13 of a 14-day period, 200 trials each)
Unchanged from before to the percent. T3 all six files: day 10 94%, 11 89%, 12 85%, 13 82%. Single file T1: 71 / 47 / 24 / 8%. By period (REPS=20, n=80): periods 1-4 100% in T3 for steps on days 12-13, period 5 (last file) 16%; single file for days 12-13: 16 / 13 / 10 / 23 / 16%.
Held-out round 2 (oracle, from the architect, not measured by me): T1 fee 27/38, referral 7/15; T3 fee 38/38, referral 15/15, hard FP 0; last-3-days single-file steps 2/6. These match the classes above (single file loses steps with fewer than 3 later lines); the loss is the minRun=3 guarantee plus single-file view, not new.

## R6. Candidate panel re-run (cand.mjs, NOISYN=200, commit d864ff4; base is the product now, stepPct 4 / refStepPts 0.5)
| candidate | TP | fee | referral | T1 | FP clean+decoy | FP other SKUs | noisy FP of 200 |
|---|---|---|---|---|---|---|---|
| base | 53/55 | 37/39 | 16/16 | 52 | 0 | 0 | 0 |
| minBase 2 | 54/55 | 38/39 | 16/16 | 53 | 0 | 0 | 0 |
| minBase 1 | 55/55 | 39/39 | 16/16 | 53 | 0 | 0 | 1 |
| minRun 2 | 53/55 | 37/39 | 16/16 | 54 | 0 | 0 | 34 |
Identical to the previous panel. The B10 lowering added no false positive on 200 noisy runs and 50 clean/decoy clients (the panels have no legitimate small drift; this does not predict real files).

## R7. Verdict (plain)
No class got worse. Two classes got better: fee steps of 4.5-5.5% (were 0-67%) and referral steps of 0.5-1.25 points (were 0-72%). The run-length cliff at 3 lines is unchanged and exact, now visible in the lists for referral (1-2 lines, either side). Still missed: steps under about 4.5% and 0.5 points, steps with 2 or fewer lines on a side (listed, not found), steps in the last 3 days seen by a single period file (listed only when 1-2 lines exist), and silent cases with 0 lines on a side. Shared-set TP and FP are unchanged because the set has no small steps. Synthetic Technical only.

---
# Previous curve (27b288b)

# FN-hunter: miss curve for unit_fee_step (D1/D2/D4) and referral_rate (D5)

SYNTHETIC TECHNICAL level only. Not Financial Logic, not Commercial Readiness, not Real-world. No real-file accuracy claim.
Every number below this line measured on product commit 27b288b (sfa/src tree 922654b14001a8ce55705351aab4f052da0247f1, verified identical to the
checkout the sweeps ran on; bench harness patch 95dbdc6a applied on top, no product change). Shared set: make-set.mjs --seed 20261202,
100 clients (30 clean, 20 decoy, 50 issues). Detection = a finding of the rule family on that SKU, any claim state.
Candidate settings are passed through runAudit's second argument; no product code changed, no threshold applied.

Reproduce (sequential): `node bench/make-set.mjs --seed 20261202 --out bench/out/shared`,
`node bench/run.mjs --set bench/out/shared --arm product --out bench/out/results/product.json --product-commit 27b288b`,
`node bench/fn/shared-misses.mjs`, `node bench/fn/sweep.mjs <fee-pct|fee-abs|fee-nb|fee-na|ref-pts|ref-nb|ref-na>` (REPS=25 for the base numbers),
`node bench/fn/edge.mjs`, `node bench/fn/cand.mjs [name]` (NOISYN=200), `bench/fn/run-cands.sh`.

## 1. Where the product misses on the shared set
39 fee-step + 16 referral issues. Product finds 37/39 fee and 16/16 referral (T3, all six files). Both fee misses are known ones:
C014 UK SYN-SKU-001 (1 earlier fee line, step +29.0%) and C082 DE SYN-SKU-001 (2 earlier lines, +20.6%). Neither is a size problem:
every shared-set step is 12%+ and all with 3+ earlier lines were found. Cause: baseline shorter than minBase=3, so no level is established.
The product does list the SKU as not checked (D4 note), but the reason text says "The latest fee level has fewer than 3 lines", which is
wrong for these two (the short side is the earlier level). No equivalent note exists for D5.

## 2. Curve by delta size (25 reps per cell, 80+ rows each side, base fee 3.10 / 4.28 / 8.37; referral 15% to 15+x)
Fee, percent of earlier fee: 1-4.5%: 0% found. 5%: 67% (rounding to cents puts some at 4.9%). 5.5% and above: 100%. Same on all three bases.
Fee, absolute: nothing at or under 0.15 on a 3.10 fee (4.8%); 0.20 (6.5%) 100%. On 8.37: nothing at 0.30 (3.6%) in the abs sweep.
So the rule is percent-bound in practice: stepAbs 0.10 never binds for fees of 2.00 or more (the generator's fees are 3.10-8.37, so stepAbs was not stressed).
Smallest reliably detected fee step: 5.5% (about 0.17 on 3.10, 0.24 on 4.28, 0.46 on 8.37). Reliable = 100% in 25 reps x 3 bases.
Referral, points: 0.25 / 0.5 / 0.75: 0% found. 1.0: 72% (cent rounding of commission on small prices). 1.25 and above: 100%.
Smallest reliably detected referral step: 1.25 points. The oracle's "0.5 point miss" is the refStepPts=1.0 threshold working as written.

## 3. Curve by row count (step +30% fee / +5 points referral)
Fee and referral behave the same: 0-2 earlier lines = 0% and 0-2 later lines = 0%; 3 or more on both sides = 100%.
(Fee, 0 earlier lines: found by D2 against the Fee Preview. Referral, 0 earlier lines: not detectable by design.)
Fee with 1-2 lines on one side: listed as not checked (every time, 100% of the misses). Referral with 1-2 lines: silent, nothing listed.

## 4. Period edges (+30% fee, +5 points referral, step on day 10-13 of a 14-day period; 200 trials each)
Detection by onset day, all six files in one run (T3): day 10 94%, 11 89%, 12 85%, 13 82%. Single period file (T1): 71 / 47 / 24 / 8%.
The loss is not an edge effect. BYPER breakdown for fee, onset on days 12-13: periods 1-4 100% in T3, period 5 (last file, 0-1 days left) 15%.
Single file: 15% at the edge because only 0-2 later lines exist. It is the minRun=3 rule: fewer than 3 lines at the new level is never a finding.
Referral shows the identical numbers. The oracle's 2/8 for last-2-day fee steps matches: those start in the final period or are read per file.

## 5. Candidates and measured cost (cand.mjs, commit 27b288b)
FP panel A: the 30 clean + 20 decoy clients (T3 and per-file T1). Panel B: 200 generator clean runs with the noise profile (+-1 cent on 30% of lines,
1.3x outliers on 8%), commit-pinned seeds 9000-9199. Panel C: issue clients' other SKUs. TP on the 55 shared fee/referral issues (base 53/55).
| candidate | fee (T3) | referral | TP total | FP A (clean+decoy) | FP C | FP B noisy (of 200) | notes |
|---|---|---|---|---|---|---|---|
| base | 37/39 | 16/16 | 53/55 | 0 | 0 | 0 | |
| stepPct 4 / 3 / 2 | 37/39 | 16/16 | 53/55 | 0 | 0 | 0 (pct3) | shared set has no step under 12%; gain shows only in sweep: pct3 detects 4%+ (100%), 3% 33%, 2% 0%. Decoys (+5 cents, 0.6-1.6%) stay silent. |
| refStepPts 0.5 | 37/39 | 16/16 | 53/55 | 0 | 0 | 0 | sweep: 0.5pt 73%, 0.75+ 100%, 0.25 0% |
| refStepPts 0.25 | same | | 53/55 | 0 | 0 | 0 | sweep: 0.5pt 100%, 0.25pt 0% (hard-coded 0.3 tolerance in D5 `near()` blocks it) |
| minBase 2 | 38/39 | 16/16 | 54/55 | 0 | 0 | 0 | removes the 2-line baseline miss (C082); 1-line baseline still missed |
| minBase 1 | 39/39 | 16/16 | 55/55 | 0 | 0 | 1 (outlier line became the baseline; 7.44 EUR needs_review) | closes both known misses; referral with 1 earlier line also found |
| minRun 2 | 37/39 | 16/16 | 53/55 | 0 | 0 | 34 | single file T1 52 to 54; sweep: 2 later lines 100%. FP rate 17% on noisy clean runs: not recommended |
| minBase 2 + minRun 2 | 38/39 | 16/16 | 54/55 | 0 | 0 | 32 | same FP problem from minRun 2 |
| stepPct 3 + refStepPts 0.5 | same | | 53/55 | 0 | 0 | 0 | |
Row-count sweeps with candidates (rows on the short side, % found): minBase 1: fee 1 earlier line 100%, referral 1 earlier line 100%. minBase 2: 2 lines 100%, 1 line 0%.
minRun 2: 2 later lines 100%, 1 line 0%, both fee and referral.

## 6. Reading for the architect (decisions are yours; nothing applied)
- Percent and point thresholds: lowering stepPct to 3-4 and refStepPts to 0.5 added zero false positives on the 50 clean/decoy clients and on 200 noisy clean runs, so the measured cost is nil.
  Caveat: these panels contain no legitimate small drift (real Amazon rates move in ways this generator does not model), so zero FP here does not predict it on real files. Money at stake is also small (a 3% step on a 4.28 fee is 0.13 per unit).
- Baseline length: the largest measured gain is minBase 3 to 1 (both known misses). Cost 1/200 noisy runs. minBase 2 had 0/200 and closes 1 of 2.
  A step from a single baseline line rests on one line: the finding is needs_review and says so, which keeps the claim state honest.
- minRun 2 has a real cost (17% of noisy clean runs); the alternative that needs no threshold change is to list a 1-2 line later level as "unconfirmed change, N lines" instead of silently dropping it for referral (fee already lists it).
- Not threshold changes, and measured as true of the current product: fix the D4 reason text for the short-baseline case; add the missing "not checked" note for D5 with fewer than 3 lines on either side.
## Not done
Cross-period duplicate re-posts (oracle: 5/5 missed) belong to the duplicate rule, not measured here. Fee steps under 2.00 (stepAbs binding) not generated. Real-file behaviour of any candidate unknown.
No browser tests were involved. node v22.23.5; puppeteer-core not needed.
