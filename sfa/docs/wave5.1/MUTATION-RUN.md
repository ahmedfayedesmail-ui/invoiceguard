# Mutation run on the final head (wave 5.1, round 8)

Mandate item 7: the 363 mutations are RUN on the final head, not only checked for anchor integrity. The table below is filled as the
run completes; every number in it comes from `tools/mutate-scoped.mjs report` on the state file, never from an estimate.

## How it is run

- Head under mutation: the code of `85159f6e` (docs commits after it change no source file). The mutation copy is a real git worktree at
  `$HOME/mutroot/root`, so the two f-safety tests that shell out to git are green on the unmutated copy and stay in the kill set.
- Baseline: 388 of 388 test files run on the unmutated copy, **red: none**. Nothing is excluded from the kill set for being red. The
  three exclusions the runner states itself still apply (the manifest-integrity guard, the manifest guard, and `vidr-parity`, which imports
  from outside `sfa/`).
- Command: `MUT_STATE=$HOME/mut-state3.json MUT_COPY=$HOME/mutroot/root/sfa node tools/mutate-scoped.mjs run <budgetSec>`, resumable. The `report` command threw a TDZ error (`EXCL_REASONS` read above its declaration); fixed in `1b5ca045`, tooling only, no test or source file touched.
- A kill is a named behaviour test going red. A hash-only guard going red is recorded as **weak**, never as caught. A mutation that makes a
  file hang is recorded as **timeout**, never as caught.

## Surviving mutations and their root causes

A survivor is either a missing test (added test-first, with the failing-before run recorded) or a documented equivalent mutant: a mutation
that cannot change any reachable behaviour.

### 101 — "S-3 totals assigned by key again" (equivalent)

`src/gate/apply.js`: `put` builds the totals maps with `Object.defineProperty` so a key from file data can never reach the prototype
chain; the mutation replaces it with plain assignment `o[k] = v`.

Why it is equivalent: the only keys `put` receives are currency codes, and a currency code is only ever a three-letter uppercase code by
the time it gets here. `src/engine/derive/steps.js:44` sets `currency: null` unless `/^[A-Z]{3}$/.test(cur)`, and `apply.js` holds every
finding with `currency == null` in `heldNoCurrency` before any totals are built. `__proto__` and `constructor` are therefore unreachable
keys, and for a three-letter key `o[k] = v` and `Object.defineProperty(o, k, {...})` behave the same way. The guard stays as defence in
depth for a future caller, and it is not claimed as tested by a kill.

### 115 — "aggregate input cap off" (equivalent: the anchor only disables the redundant per-file branch)

`src/engine/derive/load.js:71` refuses with `totalBytes > AGGREGATE_MAX_BYTES || fileBytes.some((b) => b > AGGREGATE_MAX_BYTES)`. The anchor
`> AGGREGATE_MAX_BYTES)` matches the **second** clause only, so the mutation turns the per-file branch into `> Infinity)` and leaves the aggregate
total check in place. The label is therefore wrong about what the mutation does: the aggregate cap is never switched off.

Why it is equivalent: `totalBytes` is the sum of `fileBytes`, so every `b` is at most `totalBytes`. A file over the cap always pushes the total over
it too, and the first clause then refuses with the same `TOO_LARGE` error, the same message and the same "nothing was checked" state. The per-file
branch is a redundant guard (it also covers the single-file case, where the total equals that file). The behaviour the label names is covered by
`test/c-runtime/aggregate-cap.test.js`: two files each inside the cap whose sum passes it are refused with `TOO_LARGE` before any parsing, and that
test is green on the unmutated copy and stays green under this anchor, which is why this is recorded as a survivor rather than a kill. If a mutation
of the real aggregate check is wanted later, the anchor has to be `totalBytes > AGGREGATE_MAX_BYTES ||`; it is not changed mid-run, because that
would move the count off 363.

### 1000 — "round4 page: a held card shows its amount as plain money again" (survived in the runner; killed by a browser test run by hand)

`web/app.js` `amountEl`: the mutation disables the early return for a held card. The runner survived it because its kill set is the 388 non-browser
test files (`findTests(..., { browser: false })`), and the only test that reads this page code is a browser test, `test/e-web/held-card-dom.test.js`.
Run by hand on the mutated copy (real Chrome, 2.6 s) that test goes **red** ("vacuous: no held card on this run", the held card no longer shows
"Not counted: "), and it is green on the unmutated copy. So this is a gap in the runner's scope, not a missing test. It is counted as **survived in
the runner**, not as caught, and not as an equivalent mutant. The same gap is expected for other mutations of `web/app.js` that only a browser test sees.

### 2001 — "S-2 a route runs its handler with no session" (survived first; missing test added test-first; then caught)

`src/server/authz.js:210`: the mutation switches `if (!session)` off. Root cause of the survival: with the check off, `registry.orgFor(null)` throws a
`RegistryError`, and the next branch refuses with the same 401 and the same body, so every existing test passed. The only difference was the audited rule and
reason (`session-identity` / `NO_SESSION_ORG` instead of `no-session` / `session-invalid`) and a `sessions.revoke(token)` call, and no test pinned either. This is
a real missing test, not an equivalent mutant: the audit trail would have named the wrong cause for an unauthenticated request.
Fix: `test/server/authz.test.js` Z-S2. Failing first: on the mutated copy it goes red ("a request with no cookie was audited as session-identity"); on the
unmutated tree 14/14 pass. No source file changed.

### 2005 — "S-6 the server source is served to the browser" (survived first; missing test added test-first; then caught)

`src/server/http.js` `sharedPath`: the mutation switches off the first `src/server` check, the one on the requested path that compares in one letter case.
Root cause of the survival: a second check on the resolved path refuses `src/server` with the same error, so every test for the lowercase spelling still passed.
The second check is case-sensitive, so the first one is the only guard for `/src/Server/...` on a case-insensitive volume (the round 8 INFO finding), and no test
covered that spelling. A real missing test, not an equivalent mutant.
Fix: `test/server/http.test.js` S-6, using real directories spelled `Server` and `SERVER` as a stand-in for a case-insensitive volume (the test cannot create
one; this is a stand-in, not a run on macOS). Failing first on the mutated copy ("was not refused as the server source"); 26/26 green unmutated. No source file changed.

### 2006 — "S-7 a client grant does not check the client exists" (survived first; missing test added test-first; then caught)

`src/server/admin.js` `grantOnClient`: the mutation switches off the route's own "is this a client of this organization" check. Root cause of the survival:
the grant engine (`grantRole`) also refuses a missing client, under a different name (`grant-refused`), so the one existing test, which goes through `grant`
and not `grantOnClient`, still passed. Nothing pinned the client route's own answer (`unknown-client`, same words for a wrong code, another organization's code, or
a non-string). A real missing test, not an equivalent mutant.
Fix: `test/server/admin.test.js` S-7. Failing first on the mutated copy ("a grant on \"nope-9\" was not refused as unknown-client"); 16/16 green unmutated.
No source file changed.

### 2009 — "S-9 redemption ignores a name already used in the organization" (survived first; missing test added test-first; then caught)

`src/server/invites.js` redeem: the name check at redemption was switched off. Root cause: `create` already refuses a taken name, so no test put an account in
the way after the invitation was made. A real missing test. Fix: `test/server/invites.test.js` S-9 (invite, then add the same name directly, then redeem: refused
`name-taken`, one account only). Failed first on the mutated copy; 19/19 green unmutated. No source file changed.

### 2018 — "S-18 every organization reads the first organization's store" (survived first; missing test added test-first; then caught)

`src/server/api.js` `storeFor`: the mutation returns the default store for every organization. Root cause: the only partition test (API-ORG-PART-1) wrote as the FIRST
organization, whose store is also the default one, and the second organization was refused before the store. A real missing test. Fix: `test/server/api.test.js`
API-ORG-PART-2 (a decision made in the second organization lands in its own store and not the first one's). Failed first on the mutated copy; 35/35 green unmutated. No source file changed.

### 1001 — "round4 page: a held card shows the claim checklist again" (survived in the runner; killed by a browser test run by hand)

Page code in `web/app.js`. The runner's kill set is the non-browser test files, which never load the page. Browser-killed, counted separately from the headline:
`node --test test/e-web/held-card-dom.test.js` on the mutated copy goes red ("the page shows a held finding as not counted, with no ask, route, claim download or raw code"); green unmutated.

## Result table (final run, headline definition: caught = a non-browser kill-set test goes red)

| manifest | total | caught | survived | not run | hang-rerun |
|---|---|---|---|---|---|
| a-engine.mjs | 113 | 111 | 2 | 0 | 1 |
| b-ingest.mjs | 116 | 116 | 0 | 0 | 0 |
| c-runtime.mjs | 0 | 0 | 0 | 0 | 0 |
| d-report.mjs | 7 | 7 | 0 | 0 | 0 |
| e-web.mjs | 0 | 0 | 0 | 0 | 0 |
| f-safety.mjs | 9 | 9 | 0 | 0 | 0 |
| h-deadlines.mjs | 31 | 31 | 0 | 0 | 0 |
| integration.mjs | 4 | 4 | 0 | 0 | 0 |
| round2.mjs | 36 | 34 | 2 | 0 | 1 |
| server.mjs | 21 | 21 | 0 | 0 | 0 |
| w2-unread.mjs | 15 | 15 | 0 | 0 | 1 |
| w3-source.mjs | 11 | 11 | 0 | 0 | 0 |
| all | 363 | 359 | 4 | 0 | 3 |

Totals: 363 run, 359 caught, 4 survived (101 and 115 equivalent with code-read reasons; 1000 and 1001 page code, see above), 0 timeout, 0 weak.
Browser-killed, reported separately and not in the 359: 1000 (`node --test test/e-web/held-card-dom.test.js`) and 1001 (same command). 
Survivors closed test-first (missing test added, red on the mutant, then caught): 2001, 2005, 2006, 2009, 2018. Hang reruns (excluding only `test/e-web/ux-fixes.test.js`, not counted as a kill): 108, 963, 977.
The kill set excludes three files, with reasons stated at the top of this file (the integrity runner and guard, and one parser-parity test that needs files outside `sfa/`).
Test-first tests were added after code head 85159f6e, so the run covers code head 85159f6e plus test/doc commits.

## Hang notes (runner behaviour, not a kill)

- 108 ("zero-net D1 listed as claimable again"): `test/e-web/ux-fixes.test.js` gives no result in 112 s on the mutated copy (60 s on the unmutated one), so the runner records `timeout` and stops before the rest of the kill set. It was rerun with that single file excluded (`MUT_EXCLUDE`) and is **caught** by `test/final-review/d1-zero-net.test.js`, a real behaviour test. The hang itself is not counted as a kill. Any further mutation that hangs a file is handled the same way and listed here.
- 963 ("final review QA: the duplicate hold no longer skips D8"): `test/e-web/ux-fixes.test.js` again gave no result in 110 s on the mutated copy, so the runner recorded `timeout`. Rerun with that single file excluded (`MUT_EXCLUDE`, `MUT_FIRST=963`) it is **caught** by `test/final-review/d8-keeps-own-state.test.js`, a behaviour test. The hang is not counted as a kill.
- 977 ("round2 B: the report.md Money line drops the double-counted label"): `test/e-web/ux-fixes.test.js` again gave no result in 110 s, so the runner recorded `timeout`. Rerun with that single file excluded (`MUT_EXCLUDE`, `MUT_FIRST=977`) it is **caught** by `test/final-review/held-duplicate-text.test.js`, a behaviour test. The hang is not counted as a kill.
