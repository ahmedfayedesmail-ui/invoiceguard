# SFA v2 architecture

Status: design of record for branch `feat/sfa-v2` (base `feat/settlement-fee-auditor` @ 0d12bfc). Author: Integration Lead. Date: 2026-11-29.
Scope: everything under `sfa/`. Nothing here touches `main`, production config, or any server.

## 0. Non-negotiables (every workstream, every PR)

1. Zero network. No `fetch`, XHR, WebSocket, beacon, `import()` of a URL, remote font/script/image. CSP keeps `connect-src 'none'`. Any CSP change is made only by Integration and needs the network test to stay green.
2. No runtime dependencies. No build step the client cannot run free. Source files are the shipped files (ES modules, served as static files). Dev-only dependency allowed: `puppeteer-core` (already present).
3. Never invent fee rules. Every rule, dictionary entry, tier or rate must come from a seller-loaded, dated, sourced input, or from a source listed in `docs/SCHEMA-VERIFIED.md`. A new check without a cited source is held, not shipped.
4. Honesty invariant: money is `claimable` only if (a) it is arithmetic on rows of the seller's own files, (b) the file is complete and reconciles, (c) no hold applies. Estimates (D9 and anything like it) never enter totals. Every finding carries formula, row refs, assumptions and a "does not prove" line. The report states that it does not prove Amazon owes money.
5. Synthetic data only. No real seller file enters the repo, tests or logs.
6. Test suite stays green at every merge. Mutation suite must catch every mutation.

## 1. Target module map

```
sfa/
  src/
    index.js            public API facade (the only import path the web layer and tools use)
    contracts/          shared shapes, error codes, schemaVersion, report validator
    ingest/             bytes/text -> normalized rows (settlement, fee preview, declared dims)
    engine/             orchestration + rules D1..D9 + derived series
      rules/            one file per rule
      derive/           shared derived data (fee lines, series, steps)
    gate/               the single place that decides claimable / held / estimate and totals
    safety/             pattern guard, text sanitizing, limits
    rulepack/           seller-loaded tier table validation and lookup
    report/             findings CSV, markdown, evidence pack, case text
    runtime/            worker protocol, chunked reading, progress, cancel
    engine.js parse.js export.js rulepack.js   legacy facades, re-export only (kept until Wave 4)
  web/                  static page (CSP, UI, styles, worker entry, demo data, static pages)
  gen/ corpus/ fixtures/  synthetic data and generators
  tools/                eval, mutation runner + manifests, benchmarks, checks
  test/                 per-workstream test dirs, plus frozen legacy tests
  docs/
```

Layering (imports may only point down this list; a violation is a bug):
`contracts` < `safety` < `ingest`, `rulepack` < `engine/derive` < `engine/rules` < `engine` < `gate` < `report` < `index` < `runtime` < `web`.
`engine/rules/*` never import each other; they share only `derive/*` and `contracts`. `report` and `web` never recompute money or claimability; they read what `gate` set.

## 2. Contracts between modules

All objects are plain JSON-safe data (structured-clone safe, so they cross a Worker boundary). Shapes are written as JSDoc typedefs in `src/contracts/types.js` (Integration owns). Field names below are the ones the v1 code already uses; v2 adds fields, it does not rename.

### 2.1 ingest -> engine
`parseSettlement(text, opts) -> SettlementParse`
- ok: `{ ok:true, rows:Row[], summaries, reconcile:Reconcile[], stats, notes:string[], missingOptional:string[], convention }`
- error: `{ ok:false, error:ErrCode, message:string, missing?:string[] }`
- `Row` = `{ line, settlementId, type, orderId, orderItemCode, shipmentId, adjustmentItemId, sku, amountType, desc, amount:number, qty:number|null, currency, marketplace, day:'YYYY-MM-DD'|null, t:number|null, ... }`. `line` is the 1-based line in the source file; it is the row reference used everywhere downstream.
- `Reconcile` = `{ settlementId, status:'ok'|'ok_after_duplicate_collapse'|'mismatch'|'no_summary'|'unreadable_total', expected?, actual? }`
- `parseFeePreview(text) -> {ok:true, rows:PreviewRow[], badRows, convention, columnsPresent, columnsAbsent} | {ok:false,error,message}`
- `parseDeclared(text) -> Declared[] | null` (moves out of `web/app.js` into `ingest/`).
- `ErrCode` (closed set): `EMPTY TOO_LARGE ENCODING OLD_FORMAT_XML OLD_FORMAT_V1 NOT_TSV MISSING_COLUMNS DUPLICATE_COLUMN BLANK_HEADER NO_ROWS NO_INPUT`. New codes are added to `contracts/errors.js` by Integration on request.
- Rule: unreadable input is counted and reported, never guessed. A parser never throws on hostile content; it returns `ok:false` or counts the cell in `stats`.

### 2.2 engine
`runAudit(input, params?) -> AuditReport`
- `input` = `{ settlements: string[] | {name,text}[], feePreview?, declared?, rulePack?, asOf?, surcharge?:{descPattern,ratePct,startDate,source}, claimWindow?:{days,asOf,source} }`
- Rule module contract (`engine/rules/dN-*.js`): `export const rule = { id:'D1', run(ctx) -> RuleResult }` where `ctx` is read-only `{ rows, fee, series, derived, preview, declared, packV, input, params }` and `RuleResult` = `{ findings:Finding[], explained:Explained[], unchecked:Unchecked[], notRun?:{rules:string[],reason:string}, notes?:string[], dataQuality?:string[] }`. A rule never sets `claimable`; it proposes `money` and an `evidenceClass` (`'arithmetic' | 'estimate'`). Rules are pure and deterministic.
- Rule order (declared in `engine/index.js`, one list): D1, D2, D4, D3, D9, D5, D6, D7, D8. `derived` carries D1's `steps` and `lastSegOf` for D2/D4.
- `Finding` = `{ id, rule, kind, sku, firstDay, lastDay?, currency, money:number|null, extraMoney?, units, orders, title, formula, assumptions:string[], refs:{file,line}[], refsTotal, refsTruncated, confidence, doesNotProve, evidenceClass, claimState, claimable }` (+ rule-specific fields kept from v1).

### 2.3 gate (held / not claimable states)
`applyGate(findings, ctxFlags) -> { findings, totalsByCurrency, totalsNote, reliable, completenessChecked }`. This is the only code that writes `claimState`, `claimable`, `unreliable`, `unverified`, and the only code that builds totals.

`claimState` (closed set, v2 adds the field; `claimable` stays as a derived boolean for old consumers):
| state | meaning | in totals |
|---|---|---|
| `claimable` | arithmetic on rows of a complete, reconciling file | yes |
| `estimate_only` | needs a seller-loaded table (D9) | never, shown as `extraMoney` |
| `unreliable_file` | a file's settlement lines do not add to its own total | no |
| `unverified_file` | no readable summary row, completeness unknown | no |
| `listing_only` | no money figure by design (D3, D7, some D8) | n/a |

Invariants (tested, mutation-guarded): `claimable === (claimState==='claimable')`; `totals == sum(money of claimable findings)` per currency; no `estimate_only` finding has `money` set; amounts are never added across currencies.

Held at rule level (not findings) appear in `AuditReport.unchecked` (`{rule, sku?, reason}`) and `health.rulesNotRun` (`{rules[], reason}`). Whole-run hold: `{ ok:false, error, message }` with `findings: []`. Held reasons are plain sentences for the seller, never codes.

### 2.4 AuditReport (engine/gate -> report, web, runtime)
`{ schemaVersion:2, ok, reliable, completenessChecked, dataQuality:string[], findings, explained, unchecked, health:{files,rejected,rulesRun,rulesNotRun,notes,dictionary,blindSpots,dataQuality,coverage}, params, totalsByCurrency, totalsNote }`. Validated by `contracts/validate-report.js`; every module test may call it.

### 2.5 report
Pure functions of `(AuditReport, settlementTexts)`: `findingsCsv(report)`, `reportMarkdown(report)`, `evidencePack(report, finding, texts) -> {csv, text}`. All output text passes `safety/sanitize` (`clean`, `csvCell`: formula neutralizing, control and bidi characters removed). They must print the "does not prove" line and the not-claimable note for any non-`claimable` state, and never print "Calculated difference" for a non-claimable finding.

### 2.6 runtime (new) and web
- `runtime/protocol.js`: messages `{type:'run', id, input}` -> `{type:'progress', id, stage, done, total}` ... -> `{type:'result', id, report}` | `{type:'error', id, message}`; `{type:'cancel', id}`. Stages: `read decode parse rules gate`.
- `web/worker/audit.worker.js` (module worker, same origin, no blob URL) runs `src/index.js` `runAudit`. The page falls back to main-thread run if `Worker` is unavailable.
- Web calls only `src/index.js` and `src/runtime/*`. It renders from `AuditReport`; all strings from files go through `textContent` or `clean`.
- **Declared scale limit** (measured by C: engine is linear, about 10 us/row audit and 4 us/row parse, memory-bound at about 2.2 KB per row; 1M rows runs out of memory on a 2 GB machine): 500k rows, 100 MB per file, 100 MB aggregate per audit; main-thread fallback capped at 50k rows. Above the limit the page refuses with a plain message before reading, it never freezes. `LIMITS` in `safety/limits` carries these numbers; v1's 150 MB / 1M rows is superseded.
- Performance budgets (checked by `tools/bench`, relative not absolute, never a flaky wall-clock assert in the test suite): 500k rows without freezing the UI thread; progress at least every 250 ms; cancel responds under 1 s.

### 2.7 Rule pack schema v2 (decided once; engine, ingest, gate and UI all consume exactly this)
Nothing is built in. A pack is a seller-loaded JSON file. `rulepack/validate` returns `{ok:true, pack}` (normalized) or `{ok:false, reason}`; any defect holds the whole pack and the checks that need it.
```
{ "schemaVersion": 2,                       // 1 or missing = v1 (one "fee" per tier), still accepted
  "id","label",
  "source": "link or document name",       // required
  "reviewedOn":"YYYY-MM-DD", "expiresOn":"YYYY-MM-DD",   // required; held after expiry
  "currency":"EUR",                         // required in v2
  "marketplacePattern":"...",               // required, safePattern rules
  "units": {"dim":"cm|in","weight":"kg|g|lb|oz"},   // declared once; loader converts to cm and kg
  "tiers": [ {                              // smallest first, first fit wins
      "name","maxLongestCm"|"maxLongest", "maxMedian", "maxShortest", "maxWeight",   // limits in pack units
      "sourceRef": "optional page or table id",
      "fee": 2.91,                          // v1 form: one fee for the whole tier, OR
      "feeBands": [ { "overWeight":0, "upToWeight":0.4, "fee":2.91,
                      "perExtra": {"stepWeight":0.5, "fee":0.16}  // optional: add fee per started step above overWeight
                    }, ... ]
  } ] }
```
Rules: a tier has exactly one of `fee` or `feeBands`. Bands are ascending and contiguous (`overWeight` of band n+1 equals `upToWeight` of band n), the first starts at 0, the last `upToWeight` equals the tier's `maxWeight`; `upToWeight` is inclusive, `overWeight` exclusive, float noise tolerance 1e-6. All fees finite and >= 0. Existing v1 checks stay (source, dates, expiry, tier order, marketplace binding, 50 tier cap); add a cap of 200 bands per pack.
Lookup (the only fee lookup in the codebase): `lookupFee(pack, sidesCm, weightKg) -> {ok:true, tier, band|null, fee, basis:'tier_fee'|'band_fee'|'band_fee_plus_steps'} | {ok:false, reason}`. Outside all tiers or all bands is `ok:false` with a plain reason, never a nearest guess. `tierOf` stays for tier-only use.
Consumers: D9 compares `lookupFee` for Fee Preview dimensions against declared dimensions; result is always `estimate_only`. The UI shows pack id, source, reviewedOn, expiresOn and the tier and band used. Proposals from the rules workstream (`docs/research/rulepack-schema-proposal.md`) are reconciled to this shape by Integration at merge; the schema changes only through this section.


### 2.7a Amendments to 2.7 (decided 2026-11-29, binding)
The pack stays declarative and sourced. The engine, not the pack, resolves weight and pack selection.
1. **Documentary keys** are accepted and ignored by the numbers: `validFrom, validTo, publishedOn, accessedOn, sourceUrls, confidence, feeType, notes, schemaKind`. Unknown other keys are ignored with a validator note, never held, never used in a calculation. Numeric fields stay strictly validated.
2. **Validity window**: optional `validFrom` (YYYY-MM-DD). The pack is held when `asOf < validFrom` or `asOf > expiresOn` (or `validTo` when present and earlier). Peak and non-peak packs are separate packs with separate windows.
3. **Base plus step** ("base for first 100 g, then a step"): a band may carry `perExtra: {stepWeight, fee, startsAfter?}`; `startsAfter` defaults to the band's `overWeight`. Fee = band fee + fee x ceil((w - startsAfter) / stepWeight) for w above `startsAfter`.
4. **Oversize / dimensional weight**: the tier is chosen by unit weight; the price is looked up by `pricingWeightKg`. `lookupFee(pack, sidesCm, unitWeightKg, {pricingWeightKg?})`. The engine computes `pricingWeightKg = max(unit, dimensional)` only when the pack gives a sourced `dimWeightDivisor` for that tier; an oversize tier without one is held with a reason. No divisor is built in.
5. **Pack selection** [PARTLY IMPLEMENTED: the unit `selectPack` exists in `src/engine/pack-select.js` (mutations 174, 175) and is NOT wired into D9 by decision; bundled-table selection into D9 is a known follow-up]: a pack carries `appliesTo: {marketplacePattern, programme?, category?, priceMin?, priceMax?, cep?}`. Input may be `rulePack` (one) or `rulePacks` (many). `selectPack(packs, {marketplace, asOf, programme, price, category, cep}) -> {ok:true, pack} | {ok:false, reason, candidates}`. Zero or more than one match is held (`AMBIGUOUS_MATCH`, `needs_review`) and the UI asks the seller to pick; the engine never picks between two.
6. **No verified table, no check** [NOT IMPLEMENTED in the engine: `NEEDS_TABLE` exists only as a report-side state and error code (`src/report/state.js`, `src/contracts/errors.js`); no engine file emits it, checked by grep on this head]: for a marketplace with no loaded valid pack (today: US tiers) D9 returns held with reason `NEEDS_TABLE`, listed in `unchecked`/`rulesNotRun`, never skipped silently.

### 2.8 Report-type detection
`ingest/detect.js`: `detectReportType(bytesOrText) -> { type, confidence, encoding, delimiter, header:string[], missing:string[], message }`.
`type` (closed set): `settlement_v2`, `fee_preview`, `declared_dimensions`, `rulepack_json`, `settlement_v1_removed`, `settlement_xml_removed`, `unknown`.
`confidence`: `certain` (all required columns for that type found), `probable` (some required columns found, or two types match), `none`. Detection reads the header and first 4 KB only, never the file name, never the whole file. `probable` and `unknown` are the "needs human review" case: the page asks the seller which slot the file belongs to and does not auto-run. `*_removed` types carry the migration message. The web layer routes a dropped file to a slot from this result; parsers still validate independently. The schema table in `src/data/report-schemas.js` (B) is the source for required columns, per-field provenance and the hold/warn/refuse decision of each report type.

### 2.9 Per-row provenance
Every number the report shows traces to source lines. `Ref = { source:'settlement'|'fee_preview'|'declared'|'rulepack', file:int, fileName:string, line:int }`; `file` is the 0-based index in the input list, `line` the 1-based physical line in that file (v1 refs have only `file`, `line`; `source` defaults to `settlement`, `fileName` is added in v2 by the engine). `Row` carries `file` and `line`. A `Finding.refs` lists the lines its money is computed from (capped, with `refsTotal`, `refsTruncated`). A derived value (a level, a median, a rate) cites the refs of the rows it came from and its `formula` text names them. Exports quote the original line verbatim next to its Ref. Parsers never renumber lines (blank and summary lines keep their numbers). v1 `refList` in the engine stamps one file index on every row; v2 must use each row's own `file` (fix owned by A, test required).

### 2.10 Hold, not-claimable and needs-review states (three levels)
| level | where it shows | shape |
|---|---|---|
| run held | whole audit refused | `{ok:false, error:ErrCode, message}`, no findings |
| rule held | a rule or SKU could not run | `unchecked[] {rule, sku?, reason}` or `health.rulesNotRun[] {rules[], reason}` |
| finding state | a finding exists but money is restricted | `claimState` plus `reasons: {code, text}[]` |
`claimState` closed set: `claimable`, `needs_review`, `estimate_only`, `unreliable_file`, `unverified_file`, `listing_only`. `needs_review` is arithmetic on the seller's own rows but a condition needs a human decision before the figure is used (low baseline, fee-line rename in the series, `limited` confidence, ambiguous match). It is shown with its figure, never added to claimable totals, and counted in its own total. Reason codes (closed set, in `contracts/errors.js`): `BASELINE_NEAR_ZERO`, `SERIES_RENAMED`, `LOW_CONFIDENCE`, `AMBIGUOUS_MATCH`, `FILE_MISMATCH`, `NO_SUMMARY`, `NEEDS_TABLE`, `WINDOW_PASSED`, `NO_MONEY_BY_DESIGN`. Migration: Wave 2 splits the engine with v1 behavior unchanged (these cases stay `claimable` with their v1 warnings). Moving them to `needs_review` is a separate, flagged commit by A and F with updated golden master and eval numbers, so the behavior change is visible and reviewed on its own.

### 2.11 Multi-currency totals
`report.totals = { byCurrency: { [ISO]: { claimable:{money, count}, needsReview:{money, count}, estimate:{money, count} } }, note }`. `totalsByCurrency` (claimable money only) stays as a legacy alias. Rules: no conversion, no FX, no sum across currencies, ever. A finding has one currency (rules run per currency); findings with no currency (D3, D7 without amount) are never in totals. Sums are done in integer minor units (`contracts/currency.js` holds the exponent table, default 2, JPY 0) and converted back once, so there is no float drift. A file set with several currencies shows one line per currency and a note.

### 2.12 Evidence export format (`sfa-evidence.v2`)
Pure functions in `report/`, deterministic: they take a `generatedAt` argument and never read the clock.
- Per finding: `evidence-<n>.csv` with fixed leading columns `source,file_name,line` then the original cells of that line verbatim (header row from the source file), and `case-text-<n>.txt` (existing wording rules: independent tool, Amazon has not confirmed it, formula, rows, assumptions, "Limits of this evidence", the not-a-refund line; no "Calculated difference" unless `claimState==='claimable'`).
- Whole report: `findings.csv`, `report.md`, and `report.json` (AuditReport without raw file text, with `schemaVersion`).
- Bundle: a store-only ZIP built in pure JS (`report/zip.js`, no dependency, no compression) containing the files above, plus `MANIFEST.txt` with tool version, `generatedAt`, per-input SHA-256 (from `crypto.subtle`, offline) and per-file SHA-256 of every export file. Every export escapes spreadsheet formulas, strips control and bidi characters, and states which `claimState` each finding has. The download is a Blob in the page; nothing is uploaded.


### 2.13 submitState: arithmetic confidence and submit readiness are two fields, never merged (binding, 2026-11-29)
`claimState` (2.3) says how sure the arithmetic is. It says nothing about whether the seller can submit the case today. A second field does that:
- `submitState: 'ready' | 'blocked'` on every finding whose `claimState` is `claimable` or `needs_review`. Findings in other states carry `submitState: 'blocked'` with blocker `NOT_CLAIMABLE`, so the field is always present in v2.
- `submitBlockers: {code, text}[]`, closed set in `contracts/errors.js`: `HELD_CLAIM_ID_MISSING` (no Transaction Item ID or other required identifier), `HELD_CLAIM_ATTACH` (a required attachment is missing), `NOT_CLAIMABLE`. New codes only through Integration; each cites its source in `docs/research/claim-submission-requirements.md`.
- Invariants: `submitState==='ready'` iff `submitBlockers` is empty; a blocker never changes `claimState`, `money` or the claimable total; the gate (A) is the only writer of both fields; report and web only read them.
- Totals: `report.totals.byCurrency[cur].claimable` gains `blocked: {money, count}` (the part of the claimable money whose findings are `blocked`) and `ready: {money, count}`; `ready + blocked == claimable`. Every total line the seller sees prints both, for example "claimable 415.95, of which 118.00 is blocked until you add the Transaction Item ID". The UI, CSV, markdown, case text and bundle never imply that a hold gates or reduces the total, and never say "you can claim" about a `blocked` finding. A blocked finding is shown with its blockers next to its figure.
- Evidence export (2.12): `findings.csv` gets columns `claim_state, submit_state, submit_blockers`; `report.json` carries both fields; `case-text-<n>.txt` of a blocked finding begins with the blockers and what the seller must add; `MANIFEST.txt` lists the counts of ready and blocked findings.
- Field names for A (gate writes them) and D (report reads them): `submitState`, `submitBlockers`, `totals.byCurrency[cur].claimable.{ready,blocked}`. `validateReport` (I) is extended in the merge that lands the gate: blocked money inside `ready`, or a blocker with `submitState==='ready'`, is a contract failure.

## 3. Data flow, one audit end to end

1. Seller picks files. `web` reads each `File` (size check against `safety/limits`), decodes with `ingest/decode` (UTF-8, UTF-16 BOM). On failure of any input the page clears that input and all earlier results (v1 fix P1-1 kept).
2. `web` builds `input` and posts `run` to the worker (or calls `runAudit` directly).
3. `ingest` parses each settlement: header check, V1/XML rejection, number and date convention detection, row normalization, per-settlement reconciliation against the file's own summary rows, duplicate-collapse. Fee Preview and declared dimensions parse likewise.
4. `engine` builds `ctx`: classifies lines (`ingest/dictionary`), pairs fee reversals, derives fee lines and per-SKU series, runs D1 segmentation once.
5. Rules run in the fixed order, each returning a `RuleResult`. Rules that lack inputs return `notRun` with a reason.
6. `gate` assigns `claimState`, applies file reliability, claim-window deadlines, builds totals, sets `reliable` and `completenessChecked`.
7. `contracts` validates the report shape (dev/test only; cheap check in production).
8. `report` renders CSV/markdown/evidence on demand; `web` shows: data-quality first, then totals with the not-a-refund line, findings, "seen but not flagged", "could not be checked", report health.
9. Nothing is stored or sent. Closing the tab discards everything.

## 4. DIRECTORY OWNERSHIP TABLE

Every path under `sfa/` has exactly one owner. A workstream edits only its own paths. A needed change in another path goes in `docs/ws/<ws>/REQUESTS.md` (the requester's own file); the client or Integration applies it. Only Integration merges.

Workstreams: **I** Integration, **A** Engine, rules and gate, **B** Ingest and parsing, **C** Runtime and performance, **D** Report and evidence, **E** Web UI/UX, **F** Safety, rulepack loader/validator and mutation runner, **G** Data, eval and quality corpus, **H** Docs, methodology and README, **R** Rules data (sourced packs) and research.

| Path | Owner | Notes |
|---|---|---|
| `src/index.js` | I | public facade |
| `src/contracts/**` | I | types, error codes and reason codes, `currency.js`, validator, `rulepack-v2.md` |
| `src/ingest/**` | B | parsers, decode, `detect.js`, dictionary (`dictionary.js` moves here) |
| `src/engine/**` (incl. `rules/`, `derive/`) | A | |
| `src/gate/**` | A | claimability and totals; rules and gate are one honesty surface, split by one hand |
| `src/safety/**` | F | safePattern, sanitize, limits |
| `src/rulepack/*.js` (loader, validator, `lookupFee`, `selectPack`) | F | implements section 2.7 |
| `src/rulepack/packs/**` | R | sourced pack DATA only (rules workstream) |
| `src/data/report-schemas.js`, `docs/research/amazon-report-formats.md` | B | report formats, per-field provenance, hold/warn/refuse table; feeds `ingest/detect.js` |
| `docs/research/**` (all other files) | R | |
| `src/report/**` | D | includes `zip.js`, bundle, evidence (section 2.12) |
| `src/runtime/**` | C | |
| `src/engine.js` (legacy facade) | A | re-export only |
| `src/parse.js`, `src/dictionary.js` (legacy facades) | B | re-export only |
| `src/export.js` (legacy facade) | D | re-export only |
| `src/rulepack.js` (legacy facade) | F | re-export only |
| `web/index.html` | E | CSP meta line is locked: change only via Integration |
| `web/app.js`, `web/ui/**`, `web/styles/**`, `web/i18n/**` | E | |
| `web/worker/**` | C | |
| `web/demo/**` | G | generated static demo data; `web` no longer imports `gen/` |
| `web/pages/**` (methodology, FAQ, how-to-get-files) | H | `web/methodology.html` moves here |
| `gen/**`, `corpus/**`, `fixtures/**` | G | |
| `tools/eval.mjs`, `tools/eval-lib.js`, `tools/freeze-corpus.mjs`, `tools/build-demo.mjs` | G | |
| `tools/mutate.mjs` (runner only) | F | |
| `tools/mutations/a-engine.mjs` | A | mutation manifest, anchors for A's code |
| `tools/mutations/b-ingest.mjs` | B | |
| `tools/mutations/d-report.mjs` | D | |
| `tools/mutations/f-safety.mjs` | F | safety, rulepack loader |
| `tools/mutations/a-gate.mjs` | A | gate anchors (create when gate moves) |
| `tools/mutations/c-runtime.mjs`, `e-web.mjs` | C, E | |
| `tools/bench/**` | C | |
| `tools/check-no-network.mjs` | F | static scan for network APIs and CSP |
| `tools/run-tests.mjs` | I | recursive runner |
| `test/a-engine/**` | A | |
| `test/b-ingest/**` | B | |
| `test/c-runtime/**` | C | |
| `test/d-report/**` | D | |
| `test/e-web/**` | E | browser tests, need Chrome |
| `test/f-safety/**` | F | |
| `test/g-quality/**` | G | eval gates |
| `test/*.test.js` (v1 files) | I | frozen legacy; edited only by Integration when a move forces an import change |
| `test/contracts/**`, `test/integration/**` | I | cross-module and golden-master tests |
| `docs/ARCHITECTURE-V2.md`, `docs/PROGRESS.md`, `docs/integration/**` | I | |
| `docs/ws/a/**` ... `docs/ws/h/**`, `docs/ws/r/**` | each owns its letter | notes, requests, change logs |
| `docs/SPEC-ADJUSTMENTS.md` | A | |
| `docs/SCHEMA-VERIFIED.md` | B | source list for dictionary and columns |
| `docs/EVAL-RESULTS.md`, `docs/EVAL-RESULTS-NOISY.md` | G | |
| `docs/PRICING-HYPOTHESIS.md` | H | commercial only, payments stay OFF |
| `README.md` | H | |
| `package.json`, `package-lock.json` | I | scripts: `test`, `mutate`, `eval`, `bench`, `check` |
| `CHANGELOG.md` | I | |

Merge rules that keep conflicts near zero:
- One owner per file means no two branches edit the same file. The only shared files (`package.json`, `src/index.js`, `README.md` edits, CSP) are Integration-only.
- New code goes into new files in the client's directory. Moving code between owners is done only in Wave 0 by Integration.
- Tests: each workstream adds `test/<letter>-*/` files only. Names are unique by directory.
- Mutation anchors live in the client's manifest next to the client's code, so a code move never breaks another workstream's manifest.
- Facades re-export from the new location, so v1 tests keep passing until Wave 4.

## 5. Integration order

- **Wave 0 (Integration, before any workstream branches rebase):** create the directory skeleton and facades; split `tools/mutate.mjs` into runner + per-owner manifests with unchanged anchors; add `tools/run-tests.mjs` (recursive, `SFA_SKIP_UI`), `contracts/`, golden-master test that freezes `runAudit` output on `corpus/regression-v1.json` and on 20 seeded generator runs. Tag `sfa-v2-wave0`. All workstreams branch from or rebase onto this tag. Gate: 78 tests and 38 mutations unchanged.
- **Wave 1 (leaf modules, no cross dependencies):** F (safety, rulepack, gate skeleton, network check), B (ingest split + parseDeclared), D (report), G (corpus, demo data, eval). Order inside the wave: F, B, D, G.
- **Wave 2:** A (rules split on top of the new ingest and gate; golden master must stay byte-identical), then C (runtime, worker; needs a stable `src/index.js`).
- **Wave 3:** E (UI on worker + new report), then H (docs, pages, README, methodology text matching the final behavior).
- **Wave 4:** remove legacy facades if no importer remains, final full run: tests, all mutations, eval clean and noisy, bench, network check, real Chrome UI test. Draft PR to `feat/settlement-fee-auditor` base is not opened against `main`; the client reviews.
After each merge: full non-UI suite, then the mutation manifests of the merged workstream, then UI test at the end of each wave.

## 6. Top five architectural risks

1. **Behavior drift while splitting the monolith.** `engine.js` is 320 dense lines with shared mutable state between rules (D1 steps feed D2 and D4, D3 feeds D9). Mitigation: golden-master snapshot before any move, fixed rule order in one list, `derived` produced once, byte-identical output required for the split.
2. **Mutation suite is anchored on source text and file paths.** Moving code silently turns mutations into no-ops or errors, which would fake "37/38 caught". Mitigation: per-owner manifests, runner fails if an anchor is not found exactly once.
3. **Honesty erosion by parallel work.** UI, report and new rules can each re-derive "claimable" or add a number next to a hold. Mitigation: one gate, `claimState` enum, report and web read only that, invariant tests and mutations at gate and report level.
4. **Scale and the worker boundary.** 150 MB / 1M rows means the file text, rows, series and a cloned report coexist in memory, and a worker plus strict CSP (`default-src 'none'`) can break silently. Mitigation: same-origin module worker (no blob), pass file bytes not rows, report only after gate, relative-time bench instead of wall-clock asserts (the 2 s scale test already flaked), Chrome test asserts worker runs with zero requests.
5. **Unsourced fee facts creeping in.** More features pull toward built-in tier tables, rates and dictionary guesses. Mitigation: rule 3 above, every dictionary or rule change cites `SCHEMA-VERIFIED.md` or loads from a dated, sourced, expiring seller pack; `check` fails on a new built-in numeric fee table.

## 7. Mutation id ranges (manifests must not collide; the runner fails on a duplicate id)
| ids | owner |
|---|---|
| 0 to 37 | legacy v1 mutations, kept by file: A 0-19, B ids 8, 13-16, 36, D 22-24, F 25-37 (as reported 2026-11-29; the runner is the authority and fails on a duplicate) |
| 38 to 41 | D (report, added after wave 0) |
| 100 to 199 | A (engine, rules, gate) |
| 200 to 299 | B (ingest; 200-219 used) |
| 300 to 399 | C (runtime) |
| 400 to 499 | D (report) |
| 500 to 599 | E (web) |
| 600 to 699 | F (safety, rulepack loader) |
| 700 to 799 | G (quality) |
| 800 to 899 | I (integration, contracts) |
Currency exponents live only in `src/contracts/currency.js` (ISO 4217: 0, 2 and 3 decimal currencies). `src/report/money.js` must import it. A second table is a bug.

## 8. Research and generated data: one home
- Prose research stays where it was delivered, repo-root `docs/research/` (amazon-report-formats.md, amazon-fee-rules.md, claim-submission-requirements.md, settlement-value-sets.md). It is the record of sources, not code. Per-workstream notes stay in `sfa/docs/ws/<letter>/`. No third location.
- The JSON under repo-root `docs/research/data/` is the **single source of truth** for sourced values (value sets, packs inputs). Nobody copies it. Code under `sfa/` consumes only a **generated artifact that is committed** (for example `src/ingest/value-sets.js`), whose header names its source file and generator command. The owning workstream (B for value sets, R for packs) adds a test that regenerates the artifact in memory and requires it to equal the committed file, so the two cannot drift.
- Moving the JSON under `sfa/` is not done mid-flight (it would conflict with R and B). It can be done in Wave 4 as one mechanical move if the client wants everything under `sfa/`.
- `SETTLEMENT_INPUT_OBJECTS` is not exported yet: the engine does not accept `{name, text, decode}` inputs until A lands it. A declares the flag when its code accepts them; the runtime then flips.
