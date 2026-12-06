# Known follow-ups (engine, workstream A)

## Bundled-table selection into D9 (not wired this phase, by Main's ruling)

State today: `selectPack(packs, {day, marketplace})` in src/engine/pack-select.js is a tested unit and is not called by D9. `coverage.run` reports `packSelection: seller_supplied_only`, which is true today. Tier tables in D9 come only from what the seller supplied.

Proposal for the next phase:
- D9 calls `selectPack` per series with the series day and marketplace.
- `PACK_NONE`, `PACK_NO_DAY`, `PACK_NO_STORE`: no table is used, the SKU stays unchecked with `whatWouldUnlockIt` saying which input is missing.
- `PACK_CONFLICT`: hold only the affected SKU as unchecked, and show the code with the table ids in `coverage.packs`. Nothing is picked silently.
- DE and UK peak and non-peak tables have disjoint periods, so a day inside one period selects one table. A day outside every period is `PACK_NONE`.
- Money derived from a bundled table stays never-claimable, as with all money from our own packs.
- Needs a mutation per code and a golden diff before merge.

## Known limit: D8 and the cross-file overlap check compare a subset of columns

The settlement parser reads 15 of the 24 documented columns. Eight are not read: settlement-start-date, settlement-end-date, deposit-date, merchant-order-id, adjustment-id, fulfillment-id, merchant-order-item-id, promotion-id (checked against the tree, synthetic data only; no real V2 file exists).

Two places compare on a subset of fields:
- D8 (src/engine/rules/d8-duplicates.js): type, order, item code, shipment, adjustment item, SKU, amount type, description, amount, day, quantity, currency.
- The cross-file overlap check `sig()` in src/engine/derive/load.js: order, item code, SKU, type, amount type, description, amount, day.

Neither includes adjustment-id, merchant-order-id or merchant-order-item-id. Two real lines that differ only in those columns (for example two refund events with the same amount and day and a blank merchant-adjustment-item-id) are treated as the same by D8 and sig().

Bounded consequence:
- D8: findings are claimState listing_only (reason LISTING_ONLY). No claim money and no totals move. The title now says "the same values in the fields compared" and the assumptions list names the fields.
- sig(): a line can be left out of the figures when the same values sit in an earlier file. That removes a line from the figures and is recorded in the dropped list. It cannot add claim money.
- The parser's exact-duplicate collapse compares the whole raw line, so all 24 columns count there, and it only collapses when the settlement's own total shows it.
Not a money or state defect. No key change this phase. A later phase could add adjustment-id and merchant-order-item-id to both keys when they are present and non-blank, with a golden diff.
