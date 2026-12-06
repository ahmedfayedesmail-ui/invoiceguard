# Simulation results (round 5)

All numbers below are on SYNTHETIC data made by `gen/generate.js` through `sim/fleet.mjs`. None of this is real-world evidence. The four validation levels are kept apart.

| Level | Status |
| --- | --- |
| 1. Synthetic technical (file to report, no crash, stable, no inflation) | measured below |
| 2. Financial logic (amounts and states against generator ground truth) | measured below, on synthetic data only |
| 3. Commercial readiness (accountant task time, price, channel) | not measured; see ACCOUNTING-STUDY-RESULTS.md for the scripted study |
| 4. Real-world (real Amazon files) | NOT DONE. This stays a known limit. |

## Corpus and how to reproduce
- 10,000 seller/period cases, 30,574,945 rows, 5.24 GB of text. Sizes micro to xl, 9 stores, EUR GBP USD PLN SEK, dot and comma decimals, ISO and dotted dates, 11 overlays.
- `node sim/run.mjs FROM TO` then `node sim/agg.mjs` then `node sim/classify.mjs`. Chunks and violations are in `sim/out/` (git-ignored). Seeds are fixed, so the corpus is fixed.
- Speed about 8 cases/s on one CPU. Peak resident memory 240 MB for any single case. The one-file 1M-row test is not run yet.

## Level 1 and 2 numbers (full re-run at HEAD 3c8ef7b, after fix fcd8a1a; same seeds; confirmed identical in a later full re-run at 83056e6, with docs-only HEAD ea10aa7: same counts in every row, same 410 claimable cases, same 1,338,093 minor units, 0 exceptions, peak resident memory 264 MB)
| Rule | matched | false positive | not found |
| --- | --- | --- | --- |
| D1 fee step | 3909 | 0 | 99 |
| D4 fee step (needs a Fee Preview) | 3617 | 0 | 391 |
| D5 referral step | 1577 | 0 | 36 |
| D6 surcharge | 86285 | 35 | 35 |
| D3 | 979 | 0 | 0 |
| D7 | 1598 | 0 | 0 |
| D8 | 664 | 0 | 0 |
| D2 | 0 | 1 | 0 |

- D1 amounts equal the ledger to the cent in 3909 of 3909 matched cases.
- Cases with a claimable result: 410. Wrong claimable (a claimable result with no ground-truth fault): 0 in the scoped checks. Rate-pack money was never claimable.
- Duplicate-input amount inflation: 12 events, all on files the product had marked unreliable and excluded from totals. 0 real inflations.
- Pipeline exceptions: 0 (the first run had 1, case 9868, a real product bug fixed in fcd8a1a, below). Table counts are identical before and after the fix; total claimable minor units 1,338,093 are identical too, so the D5 change moved no case across a scoring tolerance. Peak resident memory 238 MB.

## Every miss and false positive, classified (none dropped)
`node sim/classify.mjs` counts, for each missed ledger entry, the rows before the change (baseline) and from the change on, on the same SKU and fee line. The rule needs at least 3 baseline rows and 3 run rows.

| Class | Count | Verdict |
| --- | --- | --- |
| D4 not claimable because the Fee Preview already agrees with the new charge (overlay previewAgrees) | 306 | Designed hold. The scorer counted it as a miss. Product behaviour correct. |
| Fault planted where the file has fewer than 3 baseline rows (D1 96, D4 85, D5 36, D6 35) | 252 | Generator artefact: the file cannot evidence the fault. The product's limit is documented (minimum baseline). It is a real limit for sellers with very short history, listed as such. |
| D1 expected, product reported the same step as D2 (global change) plus D4 on a 5-SKU seller (case 8433, 3 entries) | 3 | Attribution difference. Three of five SKUs stepped on the same day, so the product explains it as one schedule change. Not a missed fault. The D2 "false positive" (1) is the same event. |
| D6 false positive plus D6 not found (35 each, same cases) | 35 pairs | Same finding on the same SKU and day. The product's figure and the ledger differ at the cent boundary (examples: 0.44 vs 0.42, 4.92 vs 4.87), because the product sums unrounded per-line gaps and the generator rounds each surcharge line. Scorer tolerance is max 0.02 or 1%. Checked by hand on 2 of 35 pairs, not all 35. Classified generator rounding artefact, not a product error; to be confirmed on all 35. |

Total 561 = 306 + 252 + 3, which matches the log. A D4 miss counted under previewAgrees is not counted again under the baseline class.

## Product bug found by the corpus
Case 9868: D5 stated the earlier rate rounded to 2 decimals but priced the step with the unrounded rate, so the evidence bundle refused to build (cited rows 23.95 vs finding 23.93). Fixed red-first in fcd8a1a (test `test/a-engine/d5-figure-follows-stated-rate.test.js`). Golden changed for a named reason: 3 D5 amounts moved by 1 to 5 cents (7.57 to 7.56, 187.36 to 187.41, 203.57 to 203.58). The table above is from the full re-run after this fix.

## Mutation table, round 5 (full, 342 mutations)
Full table run on the round-5 code (83056e6; ea10aa7 and later differ by docs only): 340 caught, 0 timeouts, 0 weak (hash-only) kills. The 2 survivors are equivalent mutants: 101 (S-3 totals assigned by key again) is unreachable, because the upstream currency guard holds any finding whose currency is not a three-letter code before it can reach the totals store; 115 (aggregate input cap off) removes a per-file clause that is redundant, because the total byte cap is the sum of the per-file caps. Two further apparent survivors (1000, 1001, held-card page) were artefacts of the runner's non-browser kill set; both are caught on the real tree by test/e-web/held-card-dom.test.js (1 failing test each).

## Not done yet
- 1M-row single-file performance and memory.
- Comparison with the independent oracle (sample export: `node sim/export.mjs OUT N`; ground truth goes to a separate folder).
- Confirm the D6 rounding class on all 35 pairs.
- Team 2 divergence queue (21 open).

## Product against the independent oracle (120-case sample, fee steps only)
The oracle (sim/oracle) was run blind on the files of 120 sampled cases (110,215 rows, no parse anomalies). `node sim/compare-oracle.mjs` compares fee steps per case by SKU and first day. Not compared: duplicates and refund reversals, dimensions (D3), surcharge, referral.

- 62 oracle fee steps. Product has the same 62 steps, and no extra step. Agree on state and amount: 59. Disagree: 3.
- Disagreements, all with the oracle's number checked against the generator ground truth:
  - case 00057 (SKU-001, USD): oracle 49.29, product 39.06, truth 39.06. The oracle prices every unit at the new level (53 units x 0.93) and does not net refund-linked fee reversals. The product nets the 11 reversed units. Class: policy difference in the oracle (R8 gross). The product's lower figure avoids claiming a fee that was returned. How Amazon reverses fees on refunds in real files is unverified.
  - case 00498 (SKU-006, USD): oracle 70.28, product 57.73, truth 57.73. Same cause.
  - case 00974 (SKU-006, USD): oracle needs review (MIXED_DAY: both levels on the first new day), product claimable 6.70, truth 6.70. The product prices each line at its own level, so the amount does not depend on order within the day. Open policy question: should a mixed boundary day hold the step in needs review? Left as the product behaves, flagged.
- No disagreement is an amount error against truth. No case where the oracle found a step the product missed. This is synthetic and says nothing about real files.

## Correction: the main scorer leaves out faults below the product's thresholds
`sim/run.mjs` scores only faults that `eligible()` (tools/eval.mjs) accepts: fee step needs a 5% change, at least 0.10 per unit and at least 3 rows; referral step needs at least 1 point and 3 rows; dimension needs a factor of at least 1.1 and a fresh preview. The "not found" columns above are therefore recall on eligible faults only. The excluded ones are counted by `node sim/excluded.mjs FROM TO` (overlay none only). On cases 1 to 700:

| Planted fault | eligible: found / planted | excluded: reason | excluded: found / planted |
| --- | --- | --- | --- |
| fee step | 192 / 198 | step under 5% | 0 / 135 |
| fee step | | fewer than 3 rows | 0 / 11 |
| referral step | 74 / 78 | rate change under 1 point | 0 / 21 |
| referral step | | fewer than 3 rows | 0 / 4 |
| dimension | 51 / 51 | factor under 1.1 | 0 / 23 |

So about 42% of planted fee steps (146 of 344) are below the product's thresholds and are not reported. This is a product choice (documented defaults: stepPct 5, stepAbs 0.10, minRun 3), not proven right or wrong: the generator has no price noise, so it cannot say what threshold keeps real files quiet. On the 120-case sample, with stepPct 2 and stepAbs 0.01 the product finds 41 of the 43 steps under 5% and reports 0 findings that are not in the truth (synthetic, noise-free: this does not show real false-positive rates). The threshold is a user setting (`userParams`), and the report states it. Earlier lines of this file that say "none dropped" apply to the classification of eligible misses; the excluded faults are listed here, not dropped.

Cases the product stays silent on, found with the oracle sample:
- case 01681 SKU-006: a 30% step on only 2 rows at the end of the file. No finding, no note, no unchecked entry (the "short change" note only covers a change that went back). Product gap G-1 (silent). Proposal: a trailing run shorter than the minimum, with a step of at least the threshold, goes into `unchecked` with the reason "a change on the last N lines, not enough lines to confirm", never claimable. Not built yet; needs a red-first test.

## Product against the full truth on the 120-case sample (`node sim/compare-truth.mjs`)
Found of planted: surcharge 135/135 (all estimate only, never claimable), other lump 24/24, fee step 5%+ 62/63, referral 25/34, dimension 15/24, fee step under 5% 0/43. The dup_line kind (11) is not matched by this script (its rule mapping is by SKU); use the main run (34/34 eligible found) for that. Referral and dimension misses (9 each) are not classified yet; the main run explains most as baseline or factor limits. Claimable results among found: 5, all fee steps.

## Mixed fee-level days (`node sim/mixed-day.mjs`, synthetic, with ground truth)
16 cases (4 seeds x 4 modes: plain step, half the first-day rows back at the old level, one in three, last new day mixed). The file is edited after generation and the settlement total is adjusted so the file stays consistent (a first version without that adjustment was held as "unreliable file", which says nothing about mixed days). Result: the step is found in 16/16 and the amount equals the truth to the cent in 16/16 (the product prices each line at its own level, so order inside a day does not matter). All 16 are needs review, none claimable; there is no Fee Preview in these files, so that is the rule, not a mixed-day hold. Not tested: mixed days with a covering Fee Preview (claimable route) and mixed days across two SKUs. The policy question (should a mixed boundary day hold the claim) stays open for the operator: today a mixed day does not block a claim by itself.

## G-1 fixed (3dad80e)
A fee change on the last fewer-than-3 lines of a series is now listed under not checked (rule D1, with what would unlock it), never a finding. Test `test/a-engine/trailing-short-change.test.js` failed first. Case 01681 SKU-006 now shows the entry. Gate floor a-engine 191.

## Oracle v2 and extension
Applied (re-authored): refund netting and the false-mixed-day fix, and the referral and dimension extension (sim/oracle/oracle-ext.mjs). Oracle tests 14/14.

## D6 pairs confirmed (`node sim/d6-pairs.mjs`)
All 35 D6 false-positive plus not-found pairs are the same SKU and day (35 of 35 matched by key). The product amount and the ledger amount are within 5 cents in 34 of 35; the largest difference is 6 cents (case 9291, SKU-571: 5.20 vs 5.14, a surcharge over many lines, each rounded to the cent by the generator and summed unrounded by the product). This confirms the class as cent rounding on a surcharge figure that is estimate only and never claimable, not a missed or invented surcharge. It stays a documented difference, not tuned away.

## "Seen, below the threshold" today (`node sim/below-threshold-seen.mjs`, 120-case sample, synthetic)
The report already carries a line "Fee changes below the step threshold: N series ... counted here only, not findings, no money". Of 39 cases with a planted fee step under 5% (3 or more rows, 43 steps), the line counts at least one series in 38. Case 01261 has none. The line is a count per currency, not a list of SKUs. Gap: no per-SKU list, so the accountant cannot see which items. Proposal (not built): list up to 20 SKUs with their old and new level in the same line, never claimable, no money shown.
