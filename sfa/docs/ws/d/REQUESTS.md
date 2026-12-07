# Workstream D (report and evidence engine) - change requests

Requests to other owners. Nothing here is done by D; each item names the owner, the contract it comes from, the evidence, and what D needs back.

## 1. Engine (workstream A): `refList` stamps one file index on every cited row

Contract: ARCHITECTURE-V2.md 2.9 (`Ref {source, file, fileName, line}` - a ref must point at the file the line is in).

Evidence: `src/engine.js:41`

```js
function refList(rows, file, max) { const all = rows.map((r) => ({ file, line: r.line })); ... }
```

Every caller passes `rows[0].file`, so a finding that spans several uploaded files cites all of its rows as living in the first one.

Reproduction (synthetic, generator seed 41, `periodDays: 14`, one `referral` fault): the D5 finding cites 50 rows, all with `file: 1`; the generator's own fault ledger places those rows in files 1, 2 and 3, and only 5 of the 50 match. Any multi-file audit therefore produces refs that point at the wrong file, and an evidence export built from them quotes the wrong line.

Fix (one line, engine owner): pass each row's own file index, e.g. `rows.map((r) => ({ file: r.file ?? file, line: r.line }))`.

What D does meanwhile: `src/report/integrity.js` refuses a multi-file export whose refs all point at one file (fatal `REF_NOT_FOUND`), and `test/d-report/d-roundtrip.test.js` has a test that characterizes the refusal. That test must be flipped to a passing multi-file trace test when the fix lands.

## 2. Integration: regenerate the golden master for the new exports

Contract: `test/integration/golden.test.js` ("a mismatch is a behavior change ... regenerate with `node tools/golden.mjs`").

Evidence: on `feat/sfa-v2-report`, 24 of 24 golden cases differ in exactly three digests - `csv`, `md`, `evidence` - while `report` (the engine's own AuditReport) and `findings` (count) are byte-identical for every case. So the engine output did not move; the export bytes did, on purpose: findings.csv carries the claim state, reason codes, next step and three separate total columns; report.md carries the per-finding claim state and next step; the evidence CSV quotes whole original lines under the source file's own header.

Request: after review, run `node tools/golden.mjs` on the merged branch and commit the regenerated `test/integration/golden.json`. D does not regenerate a shared golden file unilaterally.

Knock-on: `tools/mutate.mjs` runs the whole non-browser suite against each mutant, so while the golden master is red every mutation reads as "caught" for the wrong reason. Mutation results are only meaningful after the regeneration.

## 3. Engine (workstream A): `Ref.fileName` is not populated

Contract: 2.9 lists `fileName` on a ref; 2.12 requires the evidence export to name the file a row came from.

Current state: the engine's refs carry `file` (an index into `health.files`) and `line` only. D resolves `fileName` from the uploaded sources in `src/report/sources.js` (`SourceBook`), so the exports do name the file - but the ref the engine hands to a consumer is incomplete, and any other consumer has to do the same lookup.

Request: either populate `fileName` on each ref in the engine, or confirm in the architecture doc that the index plus the `health.files` order is the contract and the name is derived. D's `report.json` emits both (`file`, `fileName`).

Proposed field (what D needs, and what it already consumes):

```js
Ref = { source, file, fileName, line }
```

- `fileName: string` is the file's own name as the seller uploaded it - the same string the UI shows and the same one `health.files[i].fileName` carries. It is not a label invented by the export.
- `file` stays the 0-based index inside `source` for compatibility. When both are present `fileName` is authoritative; `file` is kept so a consumer that only has the index still works.
- It is a plain string, never an object, so it survives the runtime boundary unchanged: the report crosses into the UI and into the export as JSON, and nothing on that path may re-key or rename it.
- If the engine cannot name a file, omit the key rather than send `null`; D then falls back to the source book built from the uploaded files in `health.files` order.
- D's side is already implemented and waiting: `normaliseRef` prefers `ref.fileName`, `lineAt` reads the row out of the file the ref names, `preflight` makes a name/index disagreement fatal (`REF_FILE_DISAGREES`), and evidence blocks are grouped by the resolved name. The day the engine supplies the field, the exports use it with no change on D's side.

## 4. Contracts owner: `contracts/currency.js` minor-unit table is JPY only

Contract: 2.11 requires integer minor units per currency and a totals shape that never adds across currencies.

Current state: `src/contracts/currency.js` knows JPY as the zero-decimal case and defaults everything else to 2. That is wrong for KWD/BHD/OMR/JOD/TND (3 decimals) and for ISK, CLP, VND, KRW and the other zero-decimal currencies. D ships a working exponent table and integer conversion in `src/report/money.js` (`exponentOf`, `toMinor`, `fromMinor`, `formatMinor`, `sumMinor`, all via decimal strings, no float multiplication), with tests for JPY and KWD.

Request: adopt `report/money.js` as the single implementation behind `contracts/currency.js`, or send D the canonical table so the two cannot drift. Until then there are two exponent tables in the tree and only D's is exercised.

## 5. Gate owner: claim state is a bridge in D until `src/gate/**` lands

Contract: 2.6 fixes the claim-state set; wave 0 shipped `src/contracts/validate-report.js` but no gate.

Current state: `src/report/state.js` derives the state from the fields the engine already sets (`claimable`, `confidence`, `unreliable`, `money`/`extraMoney`) in `claimStateOf`, and maps reason codes in `reasonCodesOf`. This is the temporary bridge main approved.

Request: when the gate lands, publish the exact field names it sets (state plus reason codes) and D replaces the bridge with a read of that field. Until then, no export claims a state the gate decided.

## 6. Safety (workstream F): who owns the text sanitiser

Current state: there is no `src/safety/**` in wave 0, so D owns the sanitiser it needs: `src/report/text.js` (`clean`, `csvCell`, `mdText`). It removes control and bidi characters, prefixes formula-looking text with an apostrophe without touching numeric values, and escapes HTML and Markdown so a crafted SKU or description cannot become markup in report.md.

Request: if F ships a shared sanitiser, D will call it and delete the local one; if not, this file is the single sanitiser and F should review it rather than add a second.

## 7. Note for the record: the frozen v1 tests S8 and the CSV shape

`test/hardening.test.js` S8 (frozen) asserts that findings.csv contains `,TOTAL,` and `double count`, and that report.md contains a `## Total` section with the EUR figure and the same caveat. D keeps all four: findings.csv still writes a row whose `rule` is `TOTAL` for each currency and bucket, the totals note still carries the engine's "can double count" sentence, and report.md prints the per-currency totals without thousands separators. The v2 columns are additive; no v1 column changed meaning.

## 8. Engine (workstream A): D4 states a figure its own refs do not rebuild

Contract: 2.12 (every number in the bundle must come back from the rows it cites), safety S-12.

Evidence (synthetic fixture, generator seed 41, periodDays 56): finding `D4:SYN-SKU-002:2026-09-21` states 415.95 EUR. Its cited rows rebuild to 465.30, and it carries no `grossMoney`, so the 49.35 gap is not accounted for by anything in the file it cites. D1 on the same SKU states `grossMoney: 465.30`, which is exactly what its rows rebuild, so D1 is accepted as `needs_uncited_rows` (a warning) while D4 is a `mismatch` (fatal).

What D does meanwhile: the export refuses D4 (`MONEY_NOT_REPRODUCIBLE`), because a wrong-but-buildable bundle is worse than a refusal. `test/d-report/d-safety-regressions.test.js` pins the refusal, and the bundle tests use a report without D4 so the rest of the pipeline keeps its coverage.

Request: set `grossMoney` on D4 the way D1 does, or cite the reversal lines that net the figure down. Either restores D4 to the bundle without weakening the rule.

## EU layer (from R's JSON)
- EU windows, documents, strings and the surcharge schedule are read from `src/report/eu-data.js`, a generated copy of R's four JSON files (commit named in its header). `d-eu.test.js` asserts the copy equals the JSON when it is in the tree. Re-generate when R changes the files.
- To A / Integration: the APRL gate needs the finding to carry `aprl: true`, `returnDate` (YYYY-MM-DD) and `returnOutcome` (`lost_in_transit`, `refused`, `damaged`...). Without `aprl: true` the report shows R's banner as information and suppresses nothing.
- To A: D5 is a referral claim only when `finding.category` is known; otherwise no suggestion.
- Window anchor: only a refund posted-date is in a settlement. The report uses `finding.firstDay` as the anchor only when every candidate for that claim type anchors on it; otherwise it says the date is unknown. The as-of date is `opts.asOf` or `finding.deadline.asOf`; no clock is read.

## Classification (settled with Main)
- `rows_computed` and `seller_statement` are shown as action_required. `rows_computed` carries `prefilled: true` when the engine has a figure: that is the whole expression of "figure we can prefill, the seller confirms". No new producedBy value.
- The report layer never classifies by requirement wording. A wrong classification is fixed in R's packs. If R finds the referral category-belief line needs a second attribute, it is a separate flag, not a producedBy value.

## Held vs blocked (three numbers: ready, blocked, held)
- Model (Main): claimable total = ready only. Blocked (real money, needs a seller action first) and held (not claimed, analysis cannot support it) are named beside it and never added into it. All four outputs carry the same figures in integer minor units.
- Built today: ready and blocked, from `submitState`. Held is NOT built: it must not be read from the wording of a reason code.
- To A: emit a distinct, machine-readable field for held (for example `finding.held: true` or a `claimState` value) that the report can read without parsing text. D adds `held` to totals, report.json, findings.csv, report.md and the case text once it exists.
- Safe title subset (approved, to be confirmed with F): a quoted description of letters, spaces and hyphens only, about 40 characters at most, no digits, no instruction word from F's list, prints as itself.

## Requests added 2026-11-29 (D to A, the engine owner)

1. D7 `amountType` field. The D7 title is `N line(s) "<desc>" (<amount-type>) total <money>[, N without an order or SKU]`, and the report matches that exact shape to keep file text out of case-text (S-24). Please add `amountType` (the raw file value) to the D7 finding. D will then substitute it like sku and drop the shape match. Until then, do not change the title format without telling D: a changed shape falls back to a generic withheld title (safe, but less useful).
2. `coverage.rulesPeriod {from, to}`, sent by the engine. D prints it and a "dated before" line.
3. `coverage.perRule[].clean` as a boolean (today `cleanOrEmpty` is a string or null).
4. `coverage.belowThreshold.byCurrency.<CUR> {minor, count}`: the total of differences that fell below the reporting threshold. Absent prints as "not stated". A has said no such sum exists yet; D must not estimate it.
5. D1 calendar field: `calendar.state` plus a code per cause. D renders the engine's text for that code verbatim and adds no fee-step wording of its own. A strong sentence only if the amount matches a published cell; otherwise "may be that change, but the amount does not match any published fee we hold".
6. Held-reason codes: name the reason codes for a held fee step so D can assert them exactly.

## To R (claim-data.js, eu-data.js): fields instead of wording

D reads these from the sentence text today. A control made of prose stops working when the prose is reworded, so each needs a field.

1. `windowConflict: boolean` on a checklist pack. Today claim-checklist.js `windowConflicts` tests whether the window text starts with "conflict".
2. A tag on the rejection reason that says a second claim for the same charge is declined (for example `rejections[].kind = 'duplicate_claim'`). Today `duplicateClaimWarning` searches the rejection text for three phrases.
3. `anchorInSettlement: boolean` per window anchor. Today windows.js `anchorInSettlement` searches the anchor text for "posted-date" and "not in a settlement".

## To A: signals instead of wording

1. `health.rulesNotRun[].whatWouldUnlockIt` (optional string). D prints it verbatim; without it D prints one generic sentence and no longer guesses an unlock from the reason text.
2. `reversalRows` (already requested). D deletes the refund/reversal and fee-basis text matching in comparison.js once it lands.
