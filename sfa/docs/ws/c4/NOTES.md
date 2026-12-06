# C4 challenger vs B4 cross-period (round 6)

Task: attack finding-key semantics, compare removed/continuing labels, fee-history edges,
shared-step clusters, clientTrend, portfolio totals. Red-first tests, synthetic data only.

Baseline: HEAD 27b288b, test/a-engine/office-b4-cross-period.test.js 24/24 pass.
Collateral check after my changes: `node tools/run-tests.mjs test/a-engine` -> 235 tests, 220 pass, 15 fail.
All 15 failures are the C4 attacks below; every pre-existing test still passes.

## Results: 15 attacks confirmed (red), 4 controls hold (green)

Tests: test/a-engine/office-c4-challenger.test.js. All findings SYNTHETIC.

### Key semantics: different events sharing one key (the empty-discriminator class)

1. **C4-1 D2 (also engine-backed, test 2)**: D2's discriminator is empty, so EVERY schedule-change
   event for a currency+marketplace shares one key. Two real engine runs (global_step +20% on
   2026-09-11 vs global_step +35% on 2026-10-11, gen seed 11) produce D2 findings with the same
   findingKey; compare joins them as one item ("changed"). A brand-new account-wide fee change in
   the later period is invisible as an event: it reads as the old event continuing. If refsTotal
   and state coincide it even reads "unchanged".
2. **C4-2 / C4-2b D7**: the discriminator is only the human-facing descriptionLabel. The engine
   groups D7 lines by (amountType, desc, currency, skipWhy), so groups that differ in amountType
   ("ItemFees" vs "Other") or in hold reason (checkable vs no_sku) share one key. compare says
   "unchanged" for two different populations of lines (money null, refsTotal equal).
3. **C4-3 / C4-3b D10**: the event identity is the order line, but the key carries the fee row's
   SKU (and the engine's own group key does too) and the currency. A fee row without a SKU, or a
   file whose currency was assumed, turns the same refund-fee event into removed+added.
4. **C4-11 D6**: the discriminator is empty AND the seller-loaded surcharge rate/startDate are in
   neither the key nor ruleVersion. A figure computed against a 3% rate in period A and a 5% rate
   in period B joins as "unchanged" with no banner: the office cannot see that the yardstick changed.

### compare: removed vs no-evidence

5. **C4-4**: `stillAtLevel` covers only D1/D4 via the FBA fee-level digest. A D5 referral-rate step
   absent from the later window (no baseline in that window) is listed as a plain `removed`, though
   the digest cannot say anything about referral rates. Removal is unknown, not established. Same
   for D6/D7/D9/D10: anything the digest cannot evidence is a plain removal.

### fee-history

6. **C4-5**: an earlier per-unit level of 0 minor units (sub-cent fee over qty 10) makes
   `ratio` Infinity. Infinity is not a JSON number: canonical() throws on it (workspace save/log
   crash path) and JSON.stringify turns it into null.
7. **C4-6**: when a period has no integer `order`, adjacency falls back to array position, so two
   non-consecutive periods are labelled adjacent and an estimate is produced across a gap of
   unknown size. The gapNote then states the change happened between the two periods. Silent guess.

### portfolio totals

8. **C4-7 / C4-7b repeatProblems**: `minorOf` reads only `money`. After the gate, estimate findings
   (D4/D6/D9) carry their figure in `extraMoney` with `money: null`, so their money is invisible in
   the group output: totalMinor 0, no estimate total, ranked last. Separately, `totalIsEstimate` is
   hardcoded `rule === 'D4'`: an all-estimate D6 group is not labelled an estimate. Nothing is
   inflated, but estimate money is silently dropped from the portfolio view, and the label is wrong
   for every rule but D4.

### compare: estimate deltas

9. **C4-8**: `changed` compares money/claimState/refsTotal only. An estimate-only finding whose
   estimate quadruples (same key, same refs) reads "unchanged". The estimate lane has no delta.

### clientTrend

10. **C4-9**: a JSON-legit huge money value (1e308, e.g. a corrupt workspace entry) makes
    valueMinor/robustZ Infinity in the abnormal list -> the canonical-JSON save path throws.

### Shared-step clusters

11. **C4-12**: the chance check spreads events uniformly over the span, but period-boundary
    detection pins events to settlement edges that are SHARED across sellers. Five clients with
    independent steps (different SKUs) detected as boundary intervals over the same edge are
    reported as one market-wide cluster (chanceP 0.01, strength moderate). The null model does not
    price the calendar geometry it is testing against.

## Controls (must stay green through any fix)

- C4-1 control: the same D2 event keeps one key across windows.
- C4-7 control: repeatProblems never merges currencies.
- C4-10 control: D1 sub-minor level jitter (r4 aggregate drift near a half-cent boundary) already
  downgrades to possibleSame, never added+removed.

## Verdict notes (documented limits, not test failures)

- KEY_VALIDATION marks D1/D4/D5/D8 'validated' on a corpus with integer-minor levels and no
  quantity mix. Sub-minor level jitter flips the key; the possibleSame tier is the safety net
  (pinned by C4-10). The 'validated' wording should name this limit.
- HISTORY_LIMITS minors are exponent-relative: 2 minor = 0.02 EUR, 2 JPY, 0.002 KWD. The 1% ratio
  floor compensates only partially. Declared limits; not changed, not attacked.
- marketWideSteps slack-day chaining can glue events weeks apart into one "same days" cluster
  (window and basis are shown). Secondary to C4-12.
- b4-portfolio full run at this HEAD (30 clients, 6 shared, 5 trials): 30/30 shared found,
  0 missed, but 1 unrelated client swept into a cluster across the 5 trials; 0 null clusters;
  boundary steps 30/30; 0 false boundary changes in 40 null series.
- b4-key-stability at this HEAD: claims reproduce (D1/D4/D5/D8 stable, D4 engine id unstable).

## Bench (synthetic, this machine: 1 CPU, 2 GB)

sim/c4-portfolio-bench.mjs: 200 clients x 6 periods x 25 findings (30 000 findings, seeded, gated
shape): portfolioView (clientTrend + repeatProblems + marketWideSteps + persistence with real
compare over 200 clients) = 1.24 s, retained heap delta ~11 MB. No cliff at the declared 200-client
target. This is one machine and synthetic findings: a relative measurement, not a promise.

## What was NOT done

- No fix is proposed in code: fixes are the architect's. Fix directions are named per test comment.
- No golden change, no threshold change, no engine change. Only additive: one test file, one bench
  script, this notes file.
- D3 and D9 keys: no crisp break found (notes above). D3's marketplace comes from the Fee Preview
  row; D9's tier names change with the pack but the pack banner covers it.
