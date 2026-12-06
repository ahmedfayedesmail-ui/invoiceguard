# NS numeric safety: money totals above Number.MAX_SAFE_INTEGER (Round 6)

Role: NS numeric-safety builder. Base 01f3721c + N2 patch (tip 3394787 locally, N2 tip c9425e0).
Scope: engineering numeric safety only. No new fee rule, no threshold change, no customer data.
Validation level of every number in this file: **Synthetic Technical** only.

## The rule (architect ruling, 12:05)

One consistent fail-closed representation for an unsafe aggregate or unsafe input:

- A total cell that cannot be held exactly becomes `{ minor: null, count: n, unsafe: true }`
  (same flag name as N2's workspace bucket). `money` (major units) is `null`, never a rounded float.
- Never formatted as zero. Never enters a sign-off amount or a money rank. Null/unsafe sorts last.
- Where text is shown: "Total unavailable: exceeds exact numeric range" (money.js `UNSAFE_TOTAL_TEXT`).
- A single finding whose figure cannot be held exactly is not a "total": it keeps the existing
  per-item wording ("too large to hold exactly", portfolio-queue BAD_AMOUNT_TEXT) and its bucket
  becomes unsafe (the sum is unknown once one input is unknown).
- Gate state and hold rules unchanged; detection thresholds unchanged; individual safe findings stay visible.
- Safe-path output is byte-identical to before (no new keys, same key order): golden files unchanged.

## Audit: every totals reducer and money-printing consumer

| # | Site | What it does today | Risk | Fix |
|---|---|---|---|---|
| A1 | src/gate/apply.js `bump` | `m[field] += v` plain Number; `toMinor` null input adds 0 but still counts | aggregate crosses 2^53 silently rounds; unsafe input silently dropped | accumulate fail-closed; unsafe input or overflow -> bucket `{minor:null,count,unsafe:true}`, `money:null` |
| A2 | src/gate/apply.js legacy `totalsByCurrency` | `fromMinor(m.claim)` float | rounded legacy float | value `null` when unsafe |
| A3 | src/report/totals.js `add`/`addClaimable` (deriveTotals) | `bucket.minor += minor` plain Number; null input skipped | same as A1 in the findings-derived path | same fail-closed accumulation; null input marks bucket unsafe and is counted |
| A4 | src/report/totals.js `resolveTotals` | `Number.isSafeInteger(cell.minor) ? minor : toMinor(cell.money)` | persisted unsafe minor falls back to the rounded `money` float | unsafe minor or `unsafe:true` -> `{minor:null,count,unsafe:true}`, no float fallback |
| A5 | src/report/totals.js mismatch checks | `?? 0` comparisons, formatMinor(null)='' | spurious mismatch / blank text when one side unsafe | unsafe-vs-unsafe agrees; unsafe-vs-safe is a named mismatch; legacy/heldNoCurrency guards |
| A6 | src/report/totals.js `totalsForExport` | `fromMinor(b.minor)` null -> 0 | unsafe exported as 0.00 | carries `{money:null, minor:null, count, unsafe:true}` |
| A7 | src/report/summary.js headlines + parts | `formatMinor(minor)` -> '' for unsafe | blank figure in the headline | prints UNSAFE_TOTAL_TEXT for unsafe bucket/part |
| A8 | src/report/report-md.js totals line | `formatMinor(...)` -> '' | blank totals in report.md | prints UNSAFE_TOTAL_TEXT |
| A9 | src/report/findings-csv.js totals rows | `formatMinor(b[bucket].minor)` -> '' | blank total cell in CSV | amount '' + note 'Total unavailable: exceeds exact numeric range' |
| A10 | src/package/accounting-csv.js totals rows | `decimalOf(v?.minor ?? 0)` | unsafe prints 0 | amount '' + note; never 0 |
| A11 | src/package/client-report.js findings table | `toMinor(f.money)` null -> `formatMinor` '' -> " EUR" | blank amount beside currency | prints 'too large to hold exactly' wording; headline inherits A7 |
| A12 | src/office/signoff.js `packagePlan` totals | `t[k] = (t[k] ?? 0) + minor` plain Number | sign-off amount crosses 2^53 | safe: unchanged raw number; unsafe: `{minor:null,count,unsafe:true}`; signoff-view prints UNSAFE_TOTAL_TEXT |
| A13 | src/office/portfolio-queue.js `totalsByCurrency` | `b.minor += r.valueMinor` plain Number | ranked page totals cross 2^53 | fail-closed cell; portfolio-view fig() prints UNSAFE_TOTAL_TEXT |
| A14 | src/office/queue.js `queueTotals` | `(t[cur][state] ?? 0) + minor` plain Number | same | same as A12 (raw number when safe) |
| A15 | web/ui/model.js `summarise`/`moneyMap` | reads gate cell `.money` float; `moneyText(null)` -> '0.00' | rounded float shown; null shown as 0.00 | unsafe cell -> 'Total unavailable: exceeds exact numeric range'; never 0.00 |
| A16 | web/ui/claim.js `cellsText` | drops non-safe-integer minor cells silently | unsafe currency vanishes from the line | shows UNSAFE_TOTAL_TEXT for that currency |
| A17 | web/ui/claim.js `claimableLines`/`firstNumberText` | `minorText(x.minor)` '' ; unsafe claimable filtered out of `curs` | blank / "no amount confirmed" when claimable is unavailable | names the unavailable total explicitly |
| A18 | web/ui/filing.js filing parts | moneyText(null) '' | blank part figure | shows UNSAFE_TOTAL_TEXT for unsafe part |
| A19 | src/office/compare.js `totals` + deltas | `c.total += r.moneyMinor`; `b-a` plain Number | cross-period totals/delta cross 2^53 | fail-closed: total/delta `null` + `unsafe:true`; compare-view prints UNSAFE_TOTAL_TEXT |
| A20 | src/report/integrity.js export gate | per-finding unsafe money is already fatal for claimable/needs_review (MONEY_NOT_IN_MINOR_UNITS) | covered; kept | no change; tests pin that an unsafe aggregate does not slip past TOTALS checks |
| A21 | src/office/repost-scan.js | BigInt totals already (formatMinorBig) | none found | no change |
| A22 | web/workspace/app.js, src/workspace/workspace.js | N2 builder owns; byCurrencyOf fail closed | out of my ownership | not touched |

Not totals (per-finding figures, already null-safe via toMinor -> ''): evidence.js, findings-csv per-row money cells, queue/portfolio row values ('—'), queue-screen.js.

## Slices

- [ ] S1 money.js helpers + gate (A1-A6) + red-first tests
- [ ] S2 report printers (A7-A11) + tests
- [ ] S3 office totals (A12-A14, A19) + views + tests
- [ ] S4 web UI (A15-A18) + browser check if Chrome usable
- [ ] S5 full sequential test run of touched dirs + consolidated patch

## Slice 5 (RNS review findings, A23-A28)
| # | Site | Was | Now | Test |
|---|------|-----|-----|------|
| A23 | office/portfolio.js repeatProblems totalMinor / estimateMinor | Number sum, rounded above 2^53, fed rank() | null + totalUnsafe / estimateUnsafe; null sorts last | NS-A23, RNS-D1 |
| A24 | portfolio.js minorOf / estimateMinorOf (contracts toMinor Math.round) | unsafe integer admitted | non-safe -> not admitted; group flagged unavailable | NS-A24, RNS-D2 |
| A25 | office/closing.js matchedMinor / findingValueMinor / row amounts | Number reduce | null + matchedUnsafe; unsafe row amount is not a proposal | NS-A25 |
| A26 | web/ui/claim.js sum() | Number(minor ?? 0): unsafe filing part counted 0, caveat dropped | unsafe part counts as present | NS-A26 |
| A27 | contracts/validate-report.js total cross-check | loose Math.round sums | comparison skipped when either side is not a safe integer (gate already fails closed) | covered by d-report |
| A28 | fee-history, finding-key, compare.js levelOf toMinor | per-unit levels, not totals | reviewed, not a money total: unchanged (no sum, level used for ratio only) | n/a |
portfolio.clientTrend: a per-rule sum that would cross 2^53 is not stored (cell keeps its last safe value, no rounded figure).
| A27 note | contracts/validate-report.js | The total cross-check passes silently when either side is not a safe integer. The validator relies on the gate failing closed (fail-closed bucket) for that case; it does not itself report the unavailable total. Direct test NS-A27b (mutant without the guard is red). |
| A29 | office/portfolio.js clientTrend | per-rule sum crossing 2^53 | cell removed, row.unsafeCells + result unsafeCells/unsafeNote (UNSAFE_TOTAL_TEXT); excluded from abnormal | NS-A29 |
ZIP end-to-end: NOT DEMONSTRATED. Both exporters refuse (bundle ExportIntegrityError: cited rows do not back the amount; package with excerpt: ExcerptError PREFLIGHT, MONEY_NOT_REPRODUCIBLE). test/ns-safety/zip-e2e.test.js pins those refusals only.
Pre-existing: test/contracts floor tests (2) fail at the N2 final tip too (floor file lacks ns-safety/n2-packet entries; architect's gate).
