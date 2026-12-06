# C5 round 6: red team vs B5 packages and exports

Branch: c5/redteam-packages on top of local/sfa-round4 @ 27b288b. Tests: test/i-package/redteam-c5.test.js (11 tests).
All synthetic. Red-first: every C5-* test except C5-F failed on the base commit; C5-F was strengthened after probing
showed the refusal came from the wrong check (reproduction mismatch, not precision) - see below.

## Holes found and patched

| Test | Hole | Patch |
|---|---|---|
| C5-A | Multi-currency report: `buildBundle` ran preflight on the raw finding order, then reordered by currency for the export. Reproduction records kept raw-array ranks, so `accounting-findings.csv` `figure_rebuilt_from` and the MANIFEST "finding N" lines pinned one finding's check onto another finding's row whenever the currency grouping changed the order. | bundle.js: build the export view before preflight, so preflight ranks are the export ranks. |
| C5-B | Excerpt reproduction lookup `excerptReproduction[String(f.id)]` walked the prototype chain: a finding id of `__proto__` or `constructor` with no record in the excerpt read an inherited property as a stored check and bypassed the EXCERPT_NO_REPRODUCTION refusal. | integrity.js: `Object.hasOwnProperty` lookup. |
| C5-C | Duplicate finding ids: excerpt reproduction is keyed by id, so two findings with one id shared one record (last writer wins at excerpt creation). Only a warn before; an excerpt-grade package cannot say which figure the record belongs to. | integrity.js: DUPLICATE_FINDING_ID is fatal for excerpt-backed books (still a warn for whole-file builds, where every figure is recomputed). |
| C5-D | `cellFor` numeric fast-path wrote any string matching `-?\d+([.,]\d+)?` raw and unquoted. A text cell equal to `1,5` (e.g. a crafted doesNotProve) split a plain-locale row into 27 cells on a 26-column header. | accounting-csv.js: fast-path only when the value cannot contain the locale delimiter. |
| C5-E | Claimable money of 1e18 EUR: `toMinor` returns null, the row printed a blank amount with kind `none`, and the totals dropped the figure with no issue raised. The filing split even counted it (count 1, amount 0.00). | integrity.js: fatal MONEY_NOT_IN_MINOR_UNITS for claimable/needs_review money that cannot be written as exact minor units. |
| C5-F | Claimable money of 10.005 EUR with an exact reproduction: packaged as 10.01 (1001 minor), `figure_rebuilt_from: cited rows`, no word about the half-cent rounding. | integrity.js: fatal MONEY_SUB_MINOR when claimable/needs_review money has sub-minor precision (float-noise tolerant). Estimates get the warn ESTIMATE_NOT_IN_MINOR_UNITS instead. |
| C5-G | A needs_review finding with money 777 and currency "euro" (unreadable): blank amount in the findings CSV and no row anywhere in the totals CSV - held money the package never mentioned. | accounting-csv.js: a `held_no_currency` row (currency `(unreadable)`, no figure, never a zero) naming the count and reason. |
| C5-H | Tampered excerpt reproduction fields reached MANIFEST.txt raw: `declared` was printed unsanitised, so a crafted record injected whole lines (a forged hash line, arbitrary text) into the manifest. | excerpt.js: validateExcerpt now validates reproduction entries (known status set, numeric declared/recomputed, short string note). manifest.js: status/rule/declared/recomputed printed through clean/number guards (byte-identical for legitimate values). |
| C5-K | validateExcerpt checked files but never the reproduction map: a string, an unknown status, a numeric note, a text `declared` all passed. | excerpt.js: same validation as C5-H. |

## Demonstrated, wording patched (no code defence exists)

- **C5-J** (passes on base only with the new wording): the stored reproduction statuses in an excerpt are unsigned.
  Editing the workspace excerpt JSON flips a `mismatch` to `exact` and the package builds, presenting the figure as
  snapshot-verified. No signature can exist here (no keys, local-only). The only defence is telling the reader:
  GRADE_TEXT.excerpt now states the carried result is not signed and a change to the stored excerpt is undetectable
  from the package. Flagged for the architect: same consideration applies to the whole workspace file design
  (ACCOUNTING-WORKFLOW section 4.7 says tamper-evident, not tamper-proof - consistent).
- **C5-I**: re-drop accepts a file that differs only by a leading BOM, because SourceBook strips the BOM before
  hashing (the audit itself is BOM-insensitive, so acceptance is consistent). But the refusal text claimed "any
  change, even a re-save, changes the hash", which was false for a BOM change. Reworded to name the one ignored
  difference. Note: MANIFEST "HOW TO CHECK" step 3 tells the reader to hash their own file and compare; for a file
  whose original had a BOM, sha256sum of the raw file will NOT match the recorded hash (the hash is of the bytes the
  audit read, BOM stripped). Same class of overclaim; left for the architect since MANIFEST.txt wording is shared
  with the single-client bundle.

## Not found (attacked, held)

- es locale: semicolon cells are quoted, decimal-comma amounts agree with amount_minor (existing tests plus C5-D for the split vector).
- Formula injection beyond the numeric fast-path: csvCell neutralisation holds for every text cell in both locales.
- HTML report: only inert tags, CSP meta present, typed names (client/preparedBy/office) escaped and URL-stripped; no verdict wording in client-report.md/html or PACKAGE.txt (existing banned-phrase test re-run against the new wording).
- Totals: per-currency only, parts add to claimable, estimates never in an amount column (existing tests re-run).
- Package determinism (same inputs, same bytes) and manifest hash completeness (existing tests re-run).
- CRLF / trailing-newline / one-character re-drop changes: refused by hash (existing tests re-run).

## Validation

- test/i-package: 40/40 (29 pre-existing + 11 new).
- Full sweep, sequential, SFA_SKIP_UI=1: d-report 349/349, c-runtime 59+1skip, f-safety 272/272 relevant,
  office 58+1skip, g-quality/property 32/32 relevant, g-quality fuzz+harness 41/41, a-engine 217/217,
  b-ingest 123/123, h-* 117/117, e-web 43/43 relevant, w*/final-review/b1-chunked 160/160, root files 78/78,
  contracts+integration 70/72.
- Pre-existing failures, identical on base 27b288b (verified in a worktree): contracts gate-floor test/b1-chunked
  "counts are not numbers", and f-safety G2 ownership scan naming src/ingest/stream-audit.js (totalsByCurrency).
  Not caused by this patch.
- Browser tests NOT run: puppeteer-core is not installed in this sandbox (claims-page.test.js fails on import,
  e-web/UI tests skip under SFA_SKIP_UI=1). The HTML inertness checks that run without a browser did run.

## Golden / gate impact

None expected: goldens digest src/export.js surfaces (findingsCsv, reportMarkdown, evidencePack), which this patch
does not touch. For legitimate reports every output byte is unchanged: new preflight fatals fire only on figures no
valid engine output carries, the CSV fast-path change only affects text cells equal to `N,N`, the totals CSV gains a
row only when held-no-currency money exists, and the manifest guards are byte-identical for valid values. Changed
user-facing wording: GRADE_TEXT.excerpt (one added sentence, reason: unsigned-snapshot disclosure) and the
FILE_MISSING_OR_CHANGED refusal text (reason: overclaim). integration golden.test.js passed unchanged.
