# Workstream F change requests (from the security audit; each is a todo test in test/f-safety/)

1. Integration: add `"test:security": "node --test --no-warnings test/f-safety/*.test.js"` to package.json (`npm test` only globs `test/*.test.js`, so these tests do not run in it today).
2. E (web): remove or reword the "Network requests made" counter and its card text (S-1). Remove the `window.__report` and `window.__netAfterLoad` hooks from production (S-8).
3. D (report): neutralise markdown from file data in `report.md` (S-2) and keep whole-cell negative numbers unchanged in evidence CSV (S-7).
4. A (engine): `totalsByCurrency` must not be keyed by file data on a plain object (S-3); validate `runAudit` input and `declared` (S-5).
5. B (ingest): `Object.hasOwn` in dictionary lookup (S-4); caps on Fee Preview rows and fields, and an aggregate size cap across files (S-6).
6. Mutation runner (F, after wave0): fail when an anchor matches zero or more than one time.
7. Integration/B/C (S-6b): add an aggregate input cap. Several files each under 150 MB are accepted with no total limit (four 100 MB inputs are all read). Add `LIMITS.maxTotalBytes` in `src/safety/limits` and refuse the set with `TOO_LARGE` and a plain message, in `runAudit` and in the web reader before reading bytes. Test: `test/f-safety/hostile-files.test.js` S3.16 (todo).
8. D (review of src/report/text.js, branch feat/sfa-v2-report): markdown escaping is blessed (rendered through a CommonMark engine with raw HTML on: no img, link, script or svg from 19 hostile strings in 4 contexts). Four gaps, tests in test/f-safety/sanitizer-contract.test.js (todo until fixed): R1 `clean()` keeps U+061C, U+2060-2064, U+00AD, U+180E, U+3164, U+034F, U+FE0F, so a formula hidden behind one is not prefixed; R2 `csvCell` returns a numeric string with a decimal comma unquoted, so "-11,00" splits into two cells and shifts every column after it in a comma-decimal file (structure bug, high value); R3 NUMERIC rejects thousands forms ("-1.234,56", "(12.50)", "12.50-") so they get an apostrophe and the evidence differs from the source line; R4 `clean()` keeps U+0085, U+2028, U+2029 (row breaks in some readers). One implementation only: when src/safety exists, text.js re-exports it.
9. Mutation manifests (all owners): the runner now fails before running tests if an anchor is found 0 or more than 1 times, the replacement equals the anchor, the file is missing or outside sfa/, the mutated file does not parse, ids repeat, or no mutations load. It also runs the unmutated copy first and aborts if that fails. Run `node tools/mutate.mjs --check` after any code move (about 1 second).

## S-18 (E): real file names in evidence-N.csv. See patches/S-18-neutral-source-names-for-E.patch.md. Test: S2.2.
## S-19 (D): findings.csv `id` column prints the raw finding id, which embeds the fee description from the file ("D1:SKU:<fee description>:..."). report.md and case text are clean (C11 proves the placeholder path). Use a safe id there: titleText-style tokens, or `<rule>-<8 hex of a hash of the id>`. Test: C11 (names the files that carry it).
## S-20 (D, totals.js:84): `b.claimable = {...}` is a display bucket, not a finding, but it matches the gate-owned field name and trips the G2 ownership scan. Rename to `claimableSum` (or similar). I do not allow-list it: a name clash with a gate field is how a later edit gets confused.

## S-24 (D, src/report/text.js titleText): D7 type scrub is bypassed by parentheses in the file text
The D7 branch scrubs `\(([^()]*)\)`. A transaction or amount-type value that contains its own parentheses
(for example `ZQ (a) <img src=x> ItemFees`) leaves the outer group unmatched, so the raw text reaches the
"What I found:" line of case-text-N.txt (and any other titleText caller). A value with a link in it,
`[x](http://..)`, does the same. Seen with amount-type; the same path carries transaction-type.
Fix: do not parse the type out of the title. Have D7 put the type in its own field (for example
`f.txType`) and let titleText replace that exact string, as it does for sku and description. Fallback if the
field is not available: for D7, take everything between the first ` (` after the closing quote and the LAST `) total `
as the type, and replace the whole span.
Test: export-injection.test.js S6.1 for amount-type (red until fixed; a normal test, not todo).

## S-25 (E web/ui/validate.js and web/app.js; engine load.js dq text; D blindspots/report): file values shown as free text on hold lines
Seen on integration 8eafb47 + F, in a real browser and in the bundle:
- settlement-id: "Does NOT add up: <id> lines add to ..." (validate.js), the run-time dq lines "file 1: 1 settlement(s) do NOT add up ... (<id>: ...)" (load.js), and in the bundle findings.csv, report.md and report.json code FILE_RECONCILE:file 1:<id>. Unbounded (about 560 chars kept).
- currency and marketplace: the import chip line (infoMeta, from validate.js currencies/marketplaces), unbounded.
- marketplace in report.md and report.json code CLAIM_STEPS_NOT_RESEARCHED:<name> (D).
Fix: one helper, `plainToken(v, max=40)`: returns v only when it matches /^[A-Za-z0-9][A-Za-z0-9._ -]{0,39}$/ and passes the instruction-word deny list; else null. Currency: /^[A-Z]{3}$/ else "a currency code we do not recognise". Marketplace: a plainToken, else "a marketplace name we do not recognise". Settlement id: plainToken, else "settlement N of file M" (order, not value). Keep the raw value in evidence-N.csv only.
Tests: export-injection.test.js S6.2 (id, marketplace in the bundle) and refusal-surface.ui.test.js S7.1 (import chips, dq lines). Both normal tests, red until fixed.

## OPEN DEPLOYMENT IMPROVEMENT (not blocking the build; Main 10:08): send the policy as a real HTTP header
The page carries its policy only as a <meta> tag. A meta policy ignores frame-ancestors and sandbox, and it is only as strong as the file that serves it.
When a host that can set headers is chosen, send, as a response header on every page:
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'
The methodology page is the same without script-src. Not done and not tested here: no deployment config is touched in this program.
Also open: the "refuse every network connection" sentence is replaced by the tested wording (S5.1 and claims-and-supply-chain.test.js:14 to be updated by F when it lands, then verified in the browser).

## S-27 (A / QA): red-team files instruct the reader; pin the scenarios by hash
Patch: docs/ws/f/patches/S-27-redteam-pin.patch (git am, based on feat/sfa-v2-a a67b85c). It rewrites line 1 of redteam.test.js, line 1 of redteam/scenarios.mjs and one line of redteam/README.md as plain ownership statements, and adds test/a-engine/redteam-pin.test.js, which holds the sha256 of scenarios.mjs. Verified on that base: 16 pass, 0 fail, 1 todo.
QA re-pin instruction: when QA legitimately changes scenarios.mjs, run `sha256sum sfa/test/a-engine/redteam/scenarios.mjs` and replace PINNED in redteam-pin.test.js in the same commit. Until then the test fails on purpose. Any other edit to the file fails the test, which is the control the old sentence only claimed.

## S-28 (to A, gate): export the reason codes as a constant
src/gate/apply.js emits reason codes as string literals (HELD_CONFIDENCE_UNSPECIFIED, HELD_CURRENCY_UNKNOWN, HELD_PACK_DERIVED, HELD_UNLINKED_REVERSAL, NEEDS_REVIEW, ZERO_AMOUNT, UNRELIABLE_FILE, UNVERIFIED_FILE, plus the BASE_REASON codes: HELD_LOW_BASELINE, LISTING_ONLY, ESTIMATE_ONLY, HELD_REFERRAL_CATEGORY, ADVISORY_COST). Please export one frozen `GATE_REASON_CODES` (array or object of values) and build every reasons.push from it, the same way CONFIDENCE_CODES is handled. F's G5 takes its closed set from that export when present; G5a stays red until it exists. G5a also fails if a code literal in the gate source is missing from the constant.

## S-29 (to A, windows): the multi-marketplace window text prints marketplace values
src/engine/derive/windows.js (the `markets.length !== 1 || unknown` branch) puts `markets.join(', ')` into f.window.text. `markets` comes from the rows' marketplace column. Not reached by F's two multi-marketplace fixtures (every row alternating between two hostile names; D1/D2/D4/D5/D7/D8 findings all end up single-market or without a claim type), so no output leak is shown today. It is still file text in a sentence. Apply the prose rule: print each market only if it matches [A-Za-z0-9._:-] and is at most 64 characters, else "marketplace N". F will add a test once the branch is reachable or the text is tokenised.
S-29 status (10:55): NOT COVERED BY ANY TEST. The branch is unreachable with F's two hostile multi-marketplace fixtures, so a green suite says nothing about it. If a later change makes it reachable, add a fixture and a test; until then treat it as an unproven code path.

## S-30 (owner D): the unverified-route guard is a deny-list (security finding, ranked high)
Predicate must be routeStatus === 'loaded' from the registry (allow-list). Today the guard is membership in EU_STORES (src/report/eu.js:10), used at src/report/next-step.js:73, :82 and :123-124 and src/report/claim-checklist.js:77, :98.
Effect: any store not in that list (NL, SE, PL, BE, IE, other, and a blank marketplace) prints a real action, a claim_type, "What I am asking for" / "Attached:" text in paste_text and case-text-N.txt, and an attach column that tells the seller to attach their whole uploaded settlement file (MANIFEST.txt) plus evidence-N.csv. Nothing withheld this except list membership. A blank marketplace is the worst case.
Also: D4 (Fee Preview) findings carry no marketplace, so marketOf is empty and even ES prints the attach column (reproduced on integration 3fb9c24).
submission-N.csv is not affected (hasSubmission is routeStatus loaded, bundle.js:33).
Test: test/f-safety/route-allowlist.test.js (control Amazon.com; ES DE IT FR UK NL SE PL BE IE blank unknown). Red on 3fb9c24: ES, NL, SE, PL, BE, IE, blank, unknown. DE, IT, FR, UK pass.
S-30 addendum: test/f-safety/route-allowlist.test.js now has S9b. It runs nextStep for every rule in ACTIONS (D1-D9, read from the source so a new rule is covered) against ES DE IT FR UK NL SE PL BE IE, unknown tokens and blank, and a fail-closed case with no marketplace input at all (undefined, null, empty, and no ctx). Red on 3fb9c24 for every store outside ES/DE/IT/FR/UK and for the missing-marketplace case. Fix must make an absent marketplace select the restrictive branch. Note: with the marketplace passed in, ES passes at nextStep level; the ES hole in S9 comes from the run path, where D4 findings reach nextStep with no marketplace.
