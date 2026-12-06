# Progress and disclosures (SYNTHETIC prototype)

## Order of work
Schema check, then engine draft, then tests. Tests were written AFTER the first engine draft. Mutation checks (9 mutations) were run afterwards; each makes at least one test fail.

## Errors found by the eval and fixed (disclosed)
Engine:
- D6 base was counting duplicate rows; the base is now de-duplicated.
- Sparse SKUs were left out of the global-step (D2) check; now included.
- D4 compared against all rows; now uses only the last D1 segment.
- Mixed decimal marks in dimension cells were mis-parsed; fixed with parseLoose.
Generator and ledger:
- The preview expected fee now reflects a global step.
- Ledger tags use the pre-noise fee.
- The ledger gained rowCount, pct and ratePts so eligibility is defined from generator facts.
- Faults below the eligibility threshold are controls, not misses (150 in the 300-run eval).
The corpus (corpus/regression-v1.json) is frozen on purpose; re-freeze only with tools/freeze-corpus.mjs after a deliberate engine change.

## Not done
Real-file validation, US tier table (EU fulfilment tables are held, see round 3 note), storage fees, M05, scale test beyond about 112k rows (1.2 s locally).

## Round 2: fixes after independent verification (S1-S11)
S1 reconcile each settlement against its stated total; mismatch means not reliable, not claimable, out of totals. S2 skipped rows and dates shown on page, report.md and findings.csv. S3 baseline guard (under 10% of new level). S4 refund netting for D1, D2, D4 (generator ledger now nets refunded orders too, so the eval compares like with like; corpus re-frozen on purpose, only seeds 1002 and 1011 changed, both by refund netting). S5 duplicate rows removed only when the total confirms it. S6 rename disclosure. S7 eval relabelled (headline is all-fault recall). S8 totals and caveat in exports. S9 cut-off-last-line test added. S10 lockfile and engines added. UI test now fails without Chrome unless SFA_SKIP_UI=1 (chosen so CI cannot go green without the zero-network check).
The 9 earlier mutations were never written down in the repo. tools/mutate.mjs now holds a listed set of 16.

## Round 3 (G2 build spec)
Added: rule pack with expiry hold, D9 tier crossing, deadline tracker, UTF-16 decode and encoding refusal, Fee Preview coverage and currency guards, claim window range guard, healthy-file false-alarm eval, readout and methodology page, pricing hypothesis doc, 25-mutation driver.
Bugs found by my own new tests and fixed: (1) a claim window of 1e9 days crashed the engine with a date error (found by the existing fabricated-input test after the deadline feature was added); (2) float noise at a tier boundary (0.6000000000000001 kg against a 0.6 kg limit) put an item in the wrong tier, fixed with a 1e-6 tolerance.
Not done and why: real-file validation (no real or official sample file is available; still the biggest gap), a verified tier table (SUPERSEDED 2026-11-29: Amazon's European rate cards were read and the UK, DE, FR, IT and ES fulfilment tables are held as packs under src/rulepack/packs/, checked across three cards with zero differences from 2026-02-01 for ES and the DE low-price packs and from 2026-01-15 for the DE non-peak standard packs; see docs/research/pack-verification.md. Still NOT held: any US tier table, the EU oversize lookup (specified, not wired), Low-Price eligibility by price and category, and coverage before those dates. Packs loading depends on the loader accepting the weight-banded shape), a real multi-hundred-MB run (the page refuses files over 150 MB; scale was only tested to about 112k rows).

## Round 3 fix round (verifier findings, 2 P1 and 5 P2)
P1-1 failed upload kept old findings: all four upload handlers are wrapped. A failed read (over 150 MB, unreadable) clears that input's stored file, empties the file picker, removes earlier results and shows "That file could not be read". Any new upload also clears earlier results. UI test covers all four inputs. (Mutation check of the UI test was done by hand, not by tools/mutate.mjs, which skips the browser test.)
P1-2 D1 segmenter was quadratic within one series: replaced the per-row re-sort with a running median (two heaps). Scale test: about 100,000 rows concentrated in two SKUs (about 20,000 per fee series) in under 2 s locally; the old code took 7.8 s at 20,000 rows. A mutation that restores the re-sort fails that test.
P2-1 Fee Preview with the same SKU in more than one marketplace (or with different figures): D3, D4 and D9 are held for that SKU, with a warning and a reason, instead of the last row winning.
P2-2 Rule pack: a pack with no marketplacePattern is held, and so is any pack when the files carry no marketplace name.
P2-3 ReDoS: seller-typed patterns (rule pack marketplace, D6 description) go through safePattern: at most 80 characters, no grouped repeats like (a+)+, no back-references or look-around, at most 8 quantifiers. This also covers the D6 pattern, which the verifier did not name.
P2-4 No readable settlement summary: the file's completeness is unchecked, so findings are shown but not claimable and not in totals, reliable is false, completenessChecked is false.
P2-5 D6 needs 0 < rate <= 50 percent and a real start date between 2000 and 2100.
P3 done: absurd dates (year outside 2000-2100) are unreadable; claim window as-of date validated, days-left never negative with a "window passed" flag; tier order validated (a later tier fully inside an earlier one is refused); D9 pack currency must match the files; D9 with a zero or negative difference goes to "explained", not flagged.
Test changes disclosed: round3 test "rule pack: validation holds..." now passes the marketplace name to validatePack (a pack is no longer accepted without one). No other existing test changed. Eval numbers did not change (83.3% clean, 81.4% noisy, 0/300 and 5/300 healthy-file alarms), so the frozen corpus was not re-frozen.

Re-verification fix (P2-3 again): safePattern now allows at most 2 repeat operators (* + ? {n,m}), because 8 let patterns like .*.*.*.*.*.*.*.*x hang matching. Regression test runs the evil patterns on a 500-char string with a time bound, and end-to-end through D6. New mutation (cap raised to 8) is caught. The 100k-row scale bound was raised from 2 s to 10 s (it was flaky on a 1-core box); the P1-2 mutation is still caught at 10 s. Full mutation list rerun after the final edit: 38 entries, 37 caught, 1 survivor (R3 D9 reports same-tier items, an equivalent mutant, disclosed). Eval rerun: unchanged.

Security review correction (S11/S11b, supersedes the "at most 2 repeat operators" wording in P2-3 above): safePattern strips escapes and character classes, allows at most 2 quantifiers, and requires the product of (repeat limit + 1), each limit capped at 500, to stay within 501, so one big quantifier (.* , .+ , .{0,400}) is fine and two are not. Two unbounded or large bounded quantifiers are polynomial on a 500-char field (".*.*x" 19 ms and ".{0,400}.{0,400}x" 353 ms per row). Tests: test/f-safety/pattern-backtracking.test.js.
