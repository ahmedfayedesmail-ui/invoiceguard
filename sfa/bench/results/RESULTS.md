# Benchmark results (Synthetic Technical level only)

Measured with bench harness on the shared seeded set (seed 20261202, 100 clients, 30 clean, 20 decoy-only, 50 with 89 seeded issues). Product tree under test: `sfa/src` tree 5e8035ba97342081eae3a6d7123916db2ed0a81f (= commit 36e7c5b). The product source was not changed. Numbers below are copied from `node bench/report.mjs` output; raw: `bench/results/scores.json`. Held-out set: NOT RUN (awaits the oracle author). General-AI arm: prepared, NOT RUN (main runs it). API-connected tools: NOT RUN. linerss/amazon-fee-ledger: NOT RUN (different input type). ylishi tool itself: not obtained; protocol arm only.

| arm | T1 surfaced | T1 money right | T1 hard FP | T1 soft flags | T3 detected | T3 onset right | T3 hard FP | T4 top-10 overlap | T4 money captured | T4 (lump money excluded from truth) | T8 clean accused | T8 decoy accused | T6 warned | T6 silent wrong | T6 false alarm | T7 rows complete | T7 rows with limit text |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| product | 76/89 (85.4%) | 40 | 0 | 27 | 87/89 | 87 | 0 | 6/10 | 87.9% | 10/10, 100% | 0/30 | 0/20 | 11/11 | 0 | 0/4 | 119/119 | 119/119 |
| excel | 87/89 (97.8%) | 87 | 0 | 0 | 89/89 | 89 | 0 | 10/10 | 100% | 6/10, 86.1% | 0/30 | 0/20 | 0/11 | 9 | 0/4 | 89/89 | 0/89 |
| excel-diligent | 87/89 (97.8%) | 87 | 0 | 0 | 89/89 | 89 | 0 | 10/10 | 100% | 6/10, 86.1% | 0/30 | 0/20 | 10/11 | 0 | 0/4 | 89/89 | 0/89 |
| checker | 39/89 (43.8%) | 28 | 0 | 0 | 39/89 | 39 | 0 | 4/10 | 77.2% | 5/10, 87.2% | 0/30 | 0/20 | 0/11 | 11 | 0/4 | 39/39 | 0/39 |

pin: {"productCommit":"36e7c5b","productTreeMatches":true,"benchHead":"95c69d2ce68cafe515b64134ddb9e12360cd82bd","srcTree":"5e8035ba97342081eae3a6d7123916db2ed0a81f","srcDirty":false}
runtime ms (T1 files, T3 units): product 4143/2670; excel 889/1113; excel-diligent 905/1107; checker 580/631
T1 by class (tp/expected): product: unit_fee_step 29/39, duplicate 15/15, unexplained_charge 19/19, referral_rate 13/16 | excel: unit_fee_step 37/39, duplicate 15/15, unexplained_charge 19/19, referral_rate 16/16 | excel-diligent: unit_fee_step 37/39, duplicate 15/15, unexplained_charge 19/19, referral_rate 16/16 | checker: unit_fee_step 39/39, duplicate 0/15, unexplained_charge 0/19, referral_rate 0/16

## T5 (sandbox 1 CPU, 2 GB), `bench/results/t5.jsonl`
Product refuses 999,999 rows (163 MB) in one file and in five files with TOO_LARGE, shows no money and raises a warning. Inside its declared limits (349,998 rows, about 57 MB) it found the seeded step with the exact amount in 10.0 s, 613 MB peak RSS. The scripted Excel arm found it in 5.4 s, 937 MB; at 999,999 rows the script ran out of memory in this sandbox (not a statement about real Excel, not measured). Checker: no fee table in this fixture, not applicable.

## Reading the table (plain)
- T1-T3: the scripted Excel method matches or beats the product (T1 surfaced 87/89 vs 76/89, T3 89/89 vs 87/89, T1 money right 87 vs 40). By the pre-declared rule only T4, T5, T7 then count.
- T4: with all seeded money as truth the product loses (top-10 overlap 6/10 vs 10/10, money captured 87.9% vs 100%) because it attaches no money to unexplained charges and duplicates. With unexplained charges excluded from truth the product gets 10/10 and the Excel method 6/10. The result depends on that definition; the pre-declared truth is the first one.
- T5: product loses (refuses beyond 60 MB / 500,000 rows). Excel not measurable here.
- T7: both produce complete tables by this rubric. The product's rows carry limit text (119/119), the Excel method's do not (0/89) because the method as scripted has no such column. Nothing here judges usability.
- T6: product warned on 11/11 damaged cases with 0 false alarms on 4 benign; Excel basic 0/11 (9 silently wrong); Excel diligent 10/11; checker 0/11.
- T8: nobody accused any clean or decoy-only client. The decoys are easy; this is weak evidence.
- Product misses (T3): 2 of 89 fee steps; T1 misses are small-money cases and are product thresholds (not changed).
- Product soft flags in T1: 27 estimate or listing findings matching no seeded issue (not counted as accusations).

## T5 re-run at 27b288b (chunked reader integrated), 2026-12-02
Same fixtures, same runner, same sandbox. The string path (arm `product`) still refuses 999,999 rows up front with TOO_LARGE and a warning, by design. The new `product-stream` arm drives the product's public chunked path (`runAuditStream`): at 349,998 rows it found the seeded step with the exact money (10.7 s, 715 MB), matching the string path's result; at 999,999 rows (163 MB, refused at 36e7c5b) it found the seeded step with the exact money (8405 = truth, 0 hard FP) in 30.9 s, 1607 MB peak RSS including the runner's input buffer. So T5 at this pin: the product answers 1M rows on the chunked path within its declared limits (1M rows / 400 MB per file); beyond 1M is unmeasured here and refused by the declared cap. The T1-T4/T6/T7 results above are unchanged (engine untouched; byte-identity of AuditReport between paths is covered by test/b1-chunked).

## General-AI arm (fixed 22-file pack, fixed prompt), scored 2026-12-02 at bench 3459600
Scored with bench/ai/score-ai.mjs (same scorer functions as every arm); pack regenerated deterministically from the same shared-set seed (20261202), key verified to match the runs' file ids F01-F22 exactly. All three runs scored. Both runs: T1 13/13 expected issues surfaced with all money correct, 0 hard FP; T6 3/3 damaged warned, 0 false alarms on the benign control; T8 0/8 clean clients accused. Run 3 additionally raised a damaged-file flag on one clean EU-format file (F08, comma decimals + DD.MM dates), counted as damagedFlagOnCleanFile=1; run 1 did not. Raw scores: bench/results/ai-arm.json. Caveat: 22 hand-picked files, one period each, is a much smaller task than the full 100-client set; the AI had no cross-period or portfolio task here.
Run 2 adds the arm's first hard false positive: on F14 (C026 ES period 3) it asserted a referral_rate finding on SYN-SKU-001 of EUR 10.93 (7 rows cited) that matches no seeded issue, while still surfacing that file's seeded unexplained charge; it also repeated run 3's damaged-flag on the clean EU-format file F08. Final AI-arm tally over 3 runs: T1 13/13 expected surfaced with all money correct in every run; hard FP 0, 1, 0; damaged-flag on a clean file 0, 1, 1; T6 3/3 warned with 0 false alarms in every run; 0 clean clients accused. Inconsistency across identical runs (one phantom accusation in 1 of 3) is itself a recorded result.
