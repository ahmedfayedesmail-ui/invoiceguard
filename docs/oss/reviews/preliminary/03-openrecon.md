# Preliminary source review — OpenRecon

**Catalogue ID:** 03  
**Upstream:** https://github.com/Naresh-Paturi-Community/openrecon  
**Branch/ref reviewed:** `main`  
**Pinned upstream HEAD:** `1cbcd01de155da5fbad0a3b7abc5fe54cc78ebe0` (author date 2026-06-15)  
**Review type:** Read-only source and repository metadata inspection  
**Review date:** 2026-12-06  
**Status:** PRELIMINARY — no code copied; no tests executed.

## Decision snapshot

- **Source report disposition:** STUDY.
- **Preliminary InvoiceGuard recommendation:** REFERENCE / SIMPLE BASELINE ONLY.
- **Acquisition path under consideration:** CLEAN-ROOM inspiration or benchmark comparison; no current reason to adopt as a runtime dependency.
- **Current gate:** TECHNICAL-REVIEW.
- **Copy/integration approval:** NOT APPROVED.

OpenRecon is a small, readable Python reconciliation baseline. The repository declares MIT, Python >=3.9 and zero runtime dependencies; its matching engine is a two-phase keyed-then-heuristic matcher using `Decimal`. This makes it useful as a simple comparison reference. Source inspection found several important conservative-safety gaps for InvoiceGuard.

## Exact source evidence inspected

| Upstream path | Blob SHA | What was inspected |
|---|---|---|
| `LICENSE` | `859a8fac60bf933fe54bf6214cfed4ce3d96167f` | MIT text; copyright Naresh Paturi 2026. |
| `pyproject.toml` | `3000ec6cea74d0403484d9496aef1d43f88f58e1` | Version 0.2.0, Beta classifier, Python >=3.9, MIT declaration. |
| `src/openrecon/matching.py` | `fef997c3abbb4e5d7f2612623dacd98268a24db1` | Keyed and heuristic matching. |
| `src/openrecon/money.py` | `874bd6fdbad7ee529d1427a2260739135f16f852` | Decimal parser and locale handling. |
| `src/openrecon/loaders.py` | `d00ed69709c3ed25c035a5bb059e7ea1ec353c67` | CSV mapping and date/currency defaults. |
| `src/openrecon/models.py` | `91c1494dbf70f60a1169f2f733f6786c4c496ed5` | Transaction data model. |
| `src/openrecon/presets.py` | `98d0e590d3f7d711d0e59cfad3234f8591c2c71a` | Processor column presets. |
| `src/openrecon/report.py` | `853456d20708673415585aecbd18e0423bbdee2b` | Summary and exceptions reporting. |
| `tests/test_matching.py` | `03effa59440ff17ee454387a21e50fd17d4c8aec` | Six matching tests. |
| `tests/test_presets.py` | `dc9ca457ae05a99619d13cc9ccfb4bb12bc2b1d3` | Four preset tests. |

The MIT notice must be retained in any permitted copy. The repository declares no runtime dependencies, but the build system uses Hatchling; inspect the full build/development supply chain if distribution is contemplated.

## Technical observations

### Useful baseline properties

1. Amounts use Python `Decimal`, not binary floating point.
2. Matching has a deterministic two-stage shape: first use a shared key, then match leftovers by currency, amount tolerance and date distance.
3. The library exposes explicit matched, mismatch, unmatched and summary results.
4. Processor presets cover Stripe, Adyen, PayPal, Razorpay, Braintree and Square.
5. The project is small enough to provide a readable algorithmic baseline for InvoiceGuard's reconciliation bake-off.

### Defects / limitations identified by source inspection

1. **Key-match currency gap:** Phase A matches by key and calculates the amount delta without checking that left and right currencies agree. The heuristic pass checks currency, but the keyed pass does not. A same-reference EUR/USD pair can therefore be paired as a match or amount mismatch. This is a serious cross-currency false-positive risk for InvoiceGuard.
2. **Duplicate key first-wins:** the keyed pass creates a list for each key and consumes the first right-side record with `pop(0)`. It does not first prove that the pairing is unique or surface all duplicate-key ambiguity. Input ordering may affect which record is paired.
3. **Missing-date heuristic:** in the heuristic path, a missing date receives a last-ranked score, but the date-window rejection is skipped when the date distance is `None`. An amount/currency candidate with missing dates may therefore still be accepted as a heuristic match.
4. **Locale parsing:** `parse_money` removes commas and spaces before passing the value to Decimal. A locale decimal-comma value such as `1.234,56` is interpreted as `1.23456`? No—the comma is removed, resulting in `1.23456` only if the dot remains; values like `1.234,56` become `1.23456`, not `1234.56`. This is a magnitude-changing parse risk unless the user normalizes input first.
5. **Invented default currency:** when a currency column is absent or blank, `load_csv` defaults to USD. InvoiceGuard must preserve unknown currency as unknown, not invent USD.
6. **No grouped/partial settlement matching observed:** the inspected matcher is one-to-one and does not implement the grouped allocation passes InvoiceGuard needs to benchmark.
7. **Narrow date parser:** date formats are a fixed small list, and an unparseable date becomes `None`; combined with the heuristic behavior above this needs careful testing.
8. **Limited proof corpus:** the inspected tests include six matching tests and four preset tests. No broad adversarial, randomized, FX, partial-settlement or grouped-allocation evidence was inspected.
9. **Maintenance signal:** the observed main HEAD is dated 2026-06-15. This is not enough by itself to conclude abandonment, but update/maintenance cadence needs review.

These observations are static source findings; they have not been confirmed by executing adversarial inputs. The first four should become regression tests before anyone relies on this engine.

## Required next proof

1. Write tests for same-key/different-currency pairs; missing dates; duplicated keys in either side and row-order permutations; locale values such as `1.234,56`; missing currency; and one-to-many settlement groups.
2. Run those tests against the pinned source and preserve raw outputs.
3. Compare against InvoiceGuard and at least one stronger candidate using the same truth-controlled dataset.
4. If the maintainer changes these behaviors, re-pin the new commit and repeat the source review; do not use the current notes as evidence for a later version.
5. Reproduce upstream tests and review issues/releases/maintenance status.

## Final preliminary decision

**STUDY only; use as a simple baseline and source of adversarial test cases.** Do not copy or integrate into InvoiceGuard in its current inspected state. The currency, duplicate-key, missing-date and locale parsing risks are material for financial reconciliation.

**Evidence limitation:** Read-only source inspection only. No Python environment install, build, tests, fuzzing, security scanner, license scan, SBOM, benchmark or InvoiceGuard integration was run.
