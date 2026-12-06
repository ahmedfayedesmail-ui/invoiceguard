# B3 case workflow: notes (round 6)

Scope: decisions overlay, stale detection, sign-off state machine, package plan, hash-chained log, cross-checked store, Queue screen. Code: `src/office/*`, `web/office/*`, tests `test/office/*`.
Validation level: Synthetic Technical only. No Financial Logic claim, no real-file claim, no Commercial evidence.

Decisions made (architect may override):
- Reason is required for ALL five actions (mandate wording). Spec 5 says accept may be one click. Single switch: `REASON_REQUIRED` in `src/office/decisions.js`.
- findingKey = sha256(gate finding id + currency + rule). Money, rows and state are not in the key; they are in the fingerprint. A finding whose id changes between runs shows as removed plus added (spec 4.3 caveat).
- Stale = fingerprint (money, extraMoney, units, currency, claimState, rows, row count, reason codes) differs. A rule-version change alone does not stale a decision; it is flagged `ruleVersionChanged`.
- Sign-off snapshot hash covers runId, ruleVersion, finding fingerprints and every decision event (notes too) on this run's findings. So a new run id invalidates, as the spec says.
- Claim-hold blocker is cleared by deferred, dismissed or filed_outside (spec names only deferred).
- Package plan includes only accepted claimable and needs-review items. Estimates, held items, listing and advisory items are excluded whatever was decided (listing items in a package: not done).
- Expired-pack blocker (spec 4.6) NOT implemented: findings carry no expiry field. D9 estimates are outside the package anyway.
- Entries: only `log.jsonl` and `clients/<cid>/{decisions,signoffs}.jsonl`. `isOfficeEntry(path)` lets the workspace store pass the right subset. `fromEntries` refuses anything else.
- Chain limit: tamper-evident against accidents; a whole-chain rewrite, or all three files cut back consistently, is not detectable (tests state this).
- `prevHash` link check in `verifyChain` is equivalent to the hash check (prevHash is inside the hashed body): mutation survivor, equivalent.

Not done: Import/Compare/Sign-off screens, workspace file integration (B2), package ZIP build, multi-user merge, encryption.
