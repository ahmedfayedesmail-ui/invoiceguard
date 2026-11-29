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
