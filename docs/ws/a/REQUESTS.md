
## From research (R), 2026-11-29: schema 2.7 additions that would make EU fee types auditable
Data is already verified in docs/research/data/eu-oversize-and-selected-categories.json (168 rows, two extractors). Until these land, the engine refuses these fee types (docs/research/engine-rules.md rules 15 and 16).
1. Base-plus-step band: base fee up to a shipping weight above 0, then a per-step amount. Needed for oversize (per kg above 0.76 or 15.76 kg and so on) and selected-category parcels (base for the first 100 g plus per additional 100 g). Auditable once landed: selected-category parcel fees (UK, DE, FR, IT, ES and others, p8, p9, p14).
2. Step rounding rule field (per started unit vs pro rata). Amazon's card does not state it. Research cannot supply it, so the engine must tolerate both or mark it unknown. Without it oversize per-kg lines are auditable only to within one step.
3. Tier chosen by box dimensions and UNIT weight, band by shipping weight. Selected categories use unit weight only. Needed for selected categories.
4. A selector for fee category (selected-category list on card p8) so the pack applies only to those SKUs. Needs the seller's SKU-to-category map or Fee Preview product-group. Auditable once landed and a category source exists.
5. validFrom per tier, so peak and non-peak rows can coexist in one pack.
6. Per-store currency columns in one pack (UK GBP, PL PLN, SE SEK, others EUR).
