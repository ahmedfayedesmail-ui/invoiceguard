# The peer package against its two variants

Three sets of the same 28 scenarios run through the same adapter and the same engine: the clean package we already had,
the `duplicates` variant and the `missing_references` variant. Every number that moved is listed below with its value in
the clean set and in the variant, and every diagnostic or refusal code that appeared, changed or disappeared is listed with
its count. Nothing here says which answer is right: it says what our engine did.

- Archives received 2026-12-07. `duplicates` sha256 `042a17ef6272922e1a70230552a14596d20c4488db359608a503cdfdda0e61b1`, 19853 bytes. `missing_references` sha256 `afcce14d4a49d378611202a97019564c16560716c61372ccce88ff2b74f521a1`, 19872 bytes. Each extracts to 85 files: the 28 scenario triples plus `VARIANT.json`.
- Re-verified on receipt by hashing every file against the clean package: `duplicates` differs in exactly four files, the `events.json` of s01, s03, s11 and s13. `missing_references` differs in exactly five: the `entities.json` of s01, s02 and s03, and the `events.json` of s04 and s05.
- `manifest.json` and `VARIANT.json` were not opened. The variant name is taken from the archive and directory name, and the only files read are `entities.json` and `events.json`.
- **Not blind:** `s01_partial_payment` and `s18_conflicting_status` are marked NOT BLIND. Prose in their manifests refers to what the other side's expected answers record, so their comparison cannot be called blind on our side.
- Two diagnostics were added after the first run of this table, and this table is the second run: `CONTENT_IDENTICAL_EVENTS` (identical activity, instant, precision and object links under different ids) and the declaration pair `OBJECT_DECLARED_NOT_REFERENCED` / `OBJECT_REFERENCED_NOT_DECLARED`, which fires only for an input that carries a declaration list.

Rows that moved: 79, of which 43 in `duplicates` and 36 in `missing_references`. Scenarios absent from the table did not move at all, and that is the majority.

| scenario | variant | key | clean | variant |
| --- | --- | --- | --- | --- |
| `s01_partial_payment` **(not blind)** | duplicates | `diagnostics.DUPLICATE_EVENT_DROPPED` | (absent) | 1 |
| `s03_multi_settlement_payout` | duplicates | `diagnostics.CONTENT_IDENTICAL_EVENTS` | (absent) | 2 |
| `s03_multi_settlement_payout` | duplicates | `diagnostics.ROLE_MISSING` | 38 | 40 |
| `s03_multi_settlement_payout` | duplicates | `eventCoverage.eventsWithResolvedObjects` | 18 | 19 |
| `s03_multi_settlement_payout` | duplicates | `eventCoverage.objectReferences` | 38 | 40 |
| `s03_multi_settlement_payout` | duplicates | `eventCoverage.resolvedReferences` | 38 | 40 |
| `s03_multi_settlement_payout` | duplicates | `eventCoverage.sharedEvents` | 12 | 13 |
| `s03_multi_settlement_payout` | duplicates | `eventCoverage.totalEvents` | 18 | 19 |
| `s03_multi_settlement_payout` | duplicates | `metrics.activityCounts.bank_credit` | 1 | 2 |
| `s03_multi_settlement_payout` | duplicates | `metrics.eventCount` | 18 | 19 |
| `s03_multi_settlement_payout` | duplicates | `metrics.eventsPerObject.mean` | 2.235 | 2.353 |
| `s03_multi_settlement_payout` | duplicates | `metrics.multiObjectEvents.eventsWithMoreThanOneObject` | 12 | 13 |
| `s03_multi_settlement_payout` | duplicates | `metrics.multiObjectEvents.shareOfEvents` | 0.666667 | 0.684211 |
| `s03_multi_settlement_payout` | duplicates | `metrics.repetition.objectsWithRepeatedActivity` | 6 | 8 |
| `s03_multi_settlement_payout` | duplicates | `metrics.repetition.repeatCount` | 6 | 8 |
| `s03_multi_settlement_payout` | duplicates | `metrics.sharedEventCount` | 12 | 13 |
| `s03_multi_settlement_payout` | duplicates | `metrics.waitingTime.meanMs` | 190554285.714 | 173984347.826 |
| `s03_multi_settlement_payout` | duplicates | `metrics.waitingTime.sampleCount` | 21 | 23 |
| `s04_fees_and_discounts` | missing_references | `diagnostics.ISOLATED_OBJECT` | 3 | 4 |
| `s04_fees_and_discounts` | missing_references | `diagnostics.OBJECT_REFERENCED_NOT_DECLARED` | (absent) | 1 |
| `s04_fees_and_discounts` | missing_references | `diagnostics.ROLE_MISSING` | 31 | 32 |
| `s04_fees_and_discounts` | missing_references | `eventCoverage.eventsWithResolvedObjects` | 15 | 16 |
| `s04_fees_and_discounts` | missing_references | `eventCoverage.objectReferences` | 31 | 32 |
| `s04_fees_and_discounts` | missing_references | `eventCoverage.objectsWithEvents` | 10 | 11 |
| `s04_fees_and_discounts` | missing_references | `eventCoverage.resolvedReferences` | 31 | 32 |
| `s04_fees_and_discounts` | missing_references | `eventCoverage.totalEvents` | 15 | 16 |
| `s04_fees_and_discounts` | missing_references | `metrics.activityCounts.payout_created` | 1 | 2 |
| `s04_fees_and_discounts` | missing_references | `metrics.eventCount` | 15 | 16 |
| `s04_fees_and_discounts` | missing_references | `metrics.eventsPerObject.mean` | 3.1 | 2.909 |
| `s04_fees_and_discounts` | missing_references | `metrics.multiObjectEvents.shareOfEvents` | 0.733333 | 0.6875 |
| `s04_fees_and_discounts` | missing_references | `metrics.objectCount` | 10 | 11 |
| `s04_fees_and_discounts` | missing_references | `metrics.objectTypeCounts.Payout` | 1 | 2 |
| `s04_fees_and_discounts` | missing_references | `metrics.variantCount` | 8 | 9 |
| `s04_fees_and_discounts` | missing_references | `metrics.variantCountByObjectType.Payout` | 1 | 2 |
| `s04_fees_and_discounts` | missing_references | `objectSummaries.length` | 10 | 11 |
| `s04_fees_and_discounts` | missing_references | `objectTraces.length` | 10 | 11 |
| `s04_fees_and_discounts` | missing_references | `variants.length` | 8 | 9 |
| `s05_chargeback_after_settlement` | missing_references | `diagnostics.ISOLATED_OBJECT` | 3 | 4 |
| `s05_chargeback_after_settlement` | missing_references | `diagnostics.NON_CANONICAL_OBJECT_TYPE` | 4 | 5 |
| `s05_chargeback_after_settlement` | missing_references | `diagnostics.OBJECT_REFERENCED_NOT_DECLARED` | (absent) | 1 |
| `s05_chargeback_after_settlement` | missing_references | `diagnostics.ROLE_MISSING` | 29 | 30 |
| `s05_chargeback_after_settlement` | missing_references | `eventCoverage.eventsWithResolvedObjects` | 14 | 15 |
| `s05_chargeback_after_settlement` | missing_references | `eventCoverage.objectReferences` | 29 | 30 |
| `s05_chargeback_after_settlement` | missing_references | `eventCoverage.objectsWithEvents` | 11 | 12 |
| `s05_chargeback_after_settlement` | missing_references | `eventCoverage.resolvedReferences` | 29 | 30 |
| `s05_chargeback_after_settlement` | missing_references | `eventCoverage.totalEvents` | 14 | 15 |
| `s05_chargeback_after_settlement` | missing_references | `metrics.activityCounts.settlement_line_posted` | 3 | 4 |
| `s05_chargeback_after_settlement` | missing_references | `metrics.eventCount` | 14 | 15 |
| `s05_chargeback_after_settlement` | missing_references | `metrics.eventsPerObject.mean` | 2.636 | 2.5 |
| `s05_chargeback_after_settlement` | missing_references | `metrics.multiObjectEvents.shareOfEvents` | 0.714286 | 0.666667 |
| `s05_chargeback_after_settlement` | missing_references | `metrics.objectCount` | 11 | 12 |
| `s05_chargeback_after_settlement` | missing_references | `metrics.objectTypeCounts.SettlementLine` | 4 | 5 |
| `s05_chargeback_after_settlement` | missing_references | `objectSummaries.length` | 11 | 12 |
| `s05_chargeback_after_settlement` | missing_references | `objectTraces.length` | 11 | 12 |
| `s11_coincident_amount` | duplicates | `diagnostics.CONTENT_IDENTICAL_EVENTS` | (absent) | 2 |
| `s11_coincident_amount` | duplicates | `diagnostics.ISOLATED_OBJECT` | 2 | 1 |
| `s11_coincident_amount` | duplicates | `diagnostics.ROLE_MISSING` | 10 | 12 |
| `s11_coincident_amount` | duplicates | `eventCoverage.eventsWithResolvedObjects` | 6 | 7 |
| `s11_coincident_amount` | duplicates | `eventCoverage.objectReferences` | 10 | 12 |
| `s11_coincident_amount` | duplicates | `eventCoverage.resolvedReferences` | 10 | 12 |
| `s11_coincident_amount` | duplicates | `eventCoverage.sharedEvents` | 4 | 5 |
| `s11_coincident_amount` | duplicates | `eventCoverage.totalEvents` | 6 | 7 |
| `s11_coincident_amount` | duplicates | `metrics.activityCounts.payment_received` | 2 | 3 |
| `s11_coincident_amount` | duplicates | `metrics.eventCount` | 6 | 7 |
| `s11_coincident_amount` | duplicates | `metrics.eventsPerObject.max` | 2 | 3 |
| `s11_coincident_amount` | duplicates | `metrics.eventsPerObject.mean` | 1.25 | 1.5 |
| `s11_coincident_amount` | duplicates | `metrics.multiObjectEvents.eventsWithMoreThanOneObject` | 4 | 5 |
| `s11_coincident_amount` | duplicates | `metrics.multiObjectEvents.shareOfEvents` | 0.666667 | 0.714286 |
| `s11_coincident_amount` | duplicates | `metrics.repetition.objectsWithRepeatedActivity` | 0 | 2 |
| `s11_coincident_amount` | duplicates | `metrics.repetition.repeatCount` | 0 | 2 |
| `s11_coincident_amount` | duplicates | `metrics.sharedEventCount` | 4 | 5 |
| `s11_coincident_amount` | duplicates | `metrics.variantCount` | 3 | 5 |
| `s11_coincident_amount` | duplicates | `metrics.variantCountByObjectType.Invoice` | 1 | 2 |
| `s11_coincident_amount` | duplicates | `metrics.variantCountByObjectType.Payment` | 1 | 2 |
| `s11_coincident_amount` | duplicates | `metrics.waitingTime.meanMs` | 556620000 | 371080000 |
| `s11_coincident_amount` | duplicates | `metrics.waitingTime.objectsWithWait` | 4 | 5 |
| `s11_coincident_amount` | duplicates | `metrics.waitingTime.sampleCount` | 4 | 6 |
| `s11_coincident_amount` | duplicates | `variants.length` | 3 | 5 |
| `s13_consolidated_settlement` | duplicates | `diagnostics.DUPLICATE_EVENT_DROPPED` | (absent) | 1 |
