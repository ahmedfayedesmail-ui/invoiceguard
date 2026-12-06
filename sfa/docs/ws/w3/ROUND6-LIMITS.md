# W3: cent rounding and single-file period edges

## Decision and scope

D5 detection and every default parameter are unchanged from 5dd28dd7. No price cutoff, fee rule, or claim deadline was added. No golden file or gate floor was changed. This slice documents the remaining limits, makes an existing short-tail note conditional and dated, and fixes the coverage renderer so it displays the engine's actual per-rule limits.

Validation levels remain separate:

- **Synthetic Technical:** the seeded panels and tests below only.
- **Financial Logic:** no new source-backed fee policy or entitlement validation. The interval experiment is mathematical sensitivity analysis under a per-line rounding assumption, not a fee rule.
- **Commercial Readiness:** not measured.
- **Real-world:** no authorized seller files or accounting-office study, no accuracy claim.

## D5: nominal floor is not a provable true-rate floor

The configured referral setting is 0.5 percentage points. Candidate selection uses aggregate rates, statistical rounding allowances and running-median levels. A statistical allowance is not a hard bound. Retaining detection of a nominal 0.5-point step from rounded commissions can also list a smaller true change, especially on cheap items. Constant true rates can also produce listings from rounding. Current findings remain review-only; that does not remove the false-finding limit.

At measurement commit **1a077530bb144a48dcab246e038f56d1203e82c0** (D5 source identical to 5dd28dd7), `bench/w3/d5-panel.mjs` ran 320 seeds for each price-band/rate/drift cell: 6 bands, rates 8% and 15%, drifts 0/0.30/0.40/0.45/0.50/0.75/1.00 points. There are 26,880 runs. Each run has 15 earlier and 15 later priced orders. Prices vary within about 8.3% within a run, remaining inside the similar-price rule. Commission is rounded to cents per line. These are generated constant true rates on each side, not random fee noise. Source: `bench/w3/results/d5-base.json`.

Counts below pool the two base rates, **640 runs per cell**. These are finding counts, not money, not real-file accuracy. The first column is the generated item-price range in EUR, not a proposed product cutoff.

| Price range | No true change | +0.30pt | +0.40pt | +0.45pt | +0.50pt | +0.75pt | +1.00pt |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1-3 | 59 | 538 | 605 | 612 | 624 | 625 | 605 |
| 3-5 | 0 | 367 | 638 | 640 | 640 | 640 | 640 |
| 5-10 | 0 | 8 | 536 | 640 | 640 | 640 | 640 |
| 10-20 | 0 | 0 | 14 | 545 | 640 | 640 | 640 |
| 20-50 | 0 | 0 | 0 | 7 | 640 | 640 | 640 |
| 50-100 | 0 | 0 | 0 | 0 | 640 | 640 | 640 |

This reproduces the remaining low-price problem after the running-median fix. In particular, this panel does not support describing 0.5 points as a guaranteed minimum true increase.

### Strict interval experiment, not shipping code

The candidate is retained only in `bench/w3/strict-interval-candidate.patch`. It is not applied to product code. Measurement commit **e084ca0630bc2416d2dced6f0b8215b1887649dd**, product source tree **8c30d11a1c5201340765f1e3d1cba21a2bba2f1d**. Its parent is 1a07753. To reproduce without that branch, make a local branch from the delivered slice and apply the candidate patch with `git apply --unidiff-zero` from repo root. Run the same commands below. Do not merge it as part of W3.

For each order, an observed commission c on price p with n commission rows permits rate interval `[(c - n*h)/p*100, (c + n*h)/p*100]`, where h is half the currency's minor unit. Intersect the intervals for each segment. Require the lowest possible later rate minus the highest possible earlier rate to meet the unchanged setting. Empty intersections are held rather than replaced with a median. This is conditional on each charge having been rounded independently to that currency precision. It is not evidence of Amazon's actual calculation policy.

On the same 26,880-run panel it made **zero findings for constant rates or generated drifts below 0.5 points**. It also made **zero findings for nominal 0.5-point steps in every band**, instead listing unresolved rounding limits. This is the unavoidable distinction between a nominal boundary and a provable minimum boundary from these rounded observations. Three existing boundary tests that require nominal 0.5-point findings failed under the experiment. They were not edited or weakened.

On oracle heldout2 the experiment changed T1 surfaced **65/84 to 63/84**, T3 detected **84/84 to 79/84**, hard FP remained **0** on both tasks in this dataset. Complete before/after case values: `bench/w3/results/heldout2-strict-diff.json`. All changes are D5 removals:

| Task | Unit / SKU | Earlier money in that task | Experiment |
|---|---|---:|---|
| T1 | C004 / Amazon.de / H2-C004-DE-01 / period 3 | 2.97 EUR | no finding |
| T1 | C014 / Amazon.de / H2-C014-DE-01 / period 2 | 3.57 EUR | no finding |
| T3 | C004 / Amazon.de / H2-C004-DE-01 | 13.70 EUR | no finding |
| T3 | C014 / Amazon.es / H2-C014-ES-01 | 31.96 EUR | no finding |
| T3 | C014 / Amazon.de / H2-C014-DE-01 | 27.79 EUR | no finding |
| T3 | C033 / Amazon.es / H2-C033-ES-01 | 10.38 EUR | no finding |
| T3 | C058 / Amazon.de / H2-C058-DE-02 | 13.68 EUR | no finding |

No heldout score was used to choose a price cutoff. A later hybrid could hold individual mathematically ambiguous findings, but that is a proposal only. It needs independent constant-rate, noisy, split-commission, multi-currency and genuine-step controls before a detector change is considered.

## T1: single-file period edges

`REPS=20 node bench/fn/edge.mjs` reproduced the existing curve at **5dd28dd74ed39632ef0567dcfee98b3c8a69e5f4**: each kind/offset cell has 200 trials. Fee and referral families had the same rounded percentages:

| Step offset within 14-day period | T1 one file | T3 six files |
|---|---:|---:|
| 10 | 71% | 94% |
| 11 | 47% | 89% |
| 12 | 24% | 85% |
| 13 | 8% | 82% |

The defaults need at least 3 earlier and 3 later usable rows, not days. With 1-2 later rows the existing not-checked note is the safe output. With zero later observations no onset can be inferred. Lowering row thresholds would redefine the guarantee; W3 does not do that. Adjacent period files can supply the missing rows, but do not guarantee a result if the final available period is itself short.

At **1a07753**, heldout2 reproduces **2/6 fee steps** starting in the last three days of a single period file, and **6/6** using all periods. The four misses are:

- G006-C009, H2-C009-UK-03: last 2 rows, dated possible-change note.
- G008-C010, H2-C010-DE-01: last 1 row, dated possible-change note.
- G012-C012, H2-C012-ES-01: last 2 rows, dated possible-change note.
- G044-C057, H2-C057-DE-01: only 3 total usable rows, explicit insufficient-data note.

Detected fee cases: G041-C051 and G055-C063. If referral issues are included, the same last-three-days filter yields **5/10 T1, 10/10 T3**, not 2/6. `heldout-edges.mjs` keeps this distinction visible in its per-case class field. Source: `bench/w3/results/heldout2-edges.json`. No new finding, amount or confident onset was introduced. The existing D1 short-tail note now says a change *may begin* on the first observed trailing date, not that a step has been established.

## Product wording and rendering

Coverage now states that the referral setting is a statistical candidate threshold, smaller true changes may appear, low prices matter, short tails need adjacent files, and zero new-level rows cannot locate a change. It adds no new verdict words.

Direct Chrome inspection found that `coverageEl` discarded every live per-rule array entry: it expected `id`, while the engine emits `rule`. The minimal compatibility fix accepts `rule` and retains legacy `id`. The red-first test uses an actual generated report and a minimal DOM stand-in, not the old manually shaped report fixture. A direct Chrome render of the real component with live report data was then visually inspected: per-rule rows and D1/D5 limits are readable and present. This is a component preview, not the full upload workflow.

## Tests and integration status

Measured at **1a07753**, before the UI-only fix:

- Engine: 270/270 passed, no skips.
- Contracts: 36/36 passed, no skips.
- Integration pipeline: 8/8 passed, no skips.
- Selected static safety/import/supply-chain/name tests: 27/27 passed, no skips.
- Integration including golden: 10 passed, 26 failed because report/markdown hashes changed. CSV/evidence hashes and finding counts are unchanged in all golden cases. This is not a green integration result.

The UI compatibility regression was red before its fix, then **1/1 passed at 9015439**. W3 known-limit tests were red first and then **3/3 passed**. Browser-egress and refusal-surface suites could not run: `puppeteer-core` is missing. The full safety run was interrupted after its browser import failures kept the run open. It is not counted as passed. Direct Chrome was available for the visual component check only. No dependency was added.

`bench/w3/results/golden-wording-diff.json` gives the named reason, before/after digests and changed fields for every affected case. **Architect action required:** review and regenerate golden only if accepting the wording change. W3 does not change `golden.json`. Full gate, mutation suite, full UI flow and independent hybrid validation remain unrun.

## Reproduction

From `sfa/`, run jobs sequentially:

```
node bench/w3/d5-panel.mjs > /tmp/d5-base.json
node bench/heldout/make-heldout2.mjs --out /tmp/w3-heldout2
node bench/run.mjs --set /tmp/w3-heldout2 --arm product --product-commit HEAD --out /tmp/heldout-base.json
node bench/score/cli.mjs --set /tmp/w3-heldout2 --results /tmp/heldout-base.json
node bench/w3/heldout-edges.mjs /tmp/w3-heldout2
REPS=20 node bench/fn/edge.mjs
node bench/w3/golden-diff.mjs
node tools/run-tests.mjs test/a-engine
node tools/run-tests.mjs test/contracts
node --test test/integration/pipeline.test.js
node --test test/e-web/w3-live-coverage.test.js
```

The heldout generators are supplied by the oracle-author patch, not authored or included by W3. Apply that supplied patch first if these files are absent. For the experiment, apply `sfa/bench/w3/strict-interval-candidate.patch` with `git apply --unidiff-zero` from repo root on a separate local branch, commit it to pin the source, then rerun the panel and benchmark. Compare the benchmark outputs with `node bench/w3/compare-candidate.mjs /tmp/heldout-base.json /tmp/heldout-candidate.json`.

Final checks at **6c8c9e9**: engine 270/270 and live-coverage plus selected static safety tests 28/28, no skips. No product edits followed that measurement.
