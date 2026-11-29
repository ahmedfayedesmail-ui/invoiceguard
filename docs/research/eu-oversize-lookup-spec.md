# Spec: EU and UK oversize and selected-category fulfilment fee lookup

Status: SPEC ONLY. Schema 2.7 is unchanged. Whoever implements it writes a small lookup that reads the verified data, outside the pack schema. Do not load these rows as rulepack packs.

Source: Amazon FBA Rate Card Europe, effective 2 November 2026 (https://m.media-amazon.com/images/G/02/sell/images/261014-FBA-Rate-Card-EN.pdf), published 2026-10-14. Pages 6 and 7 (oversize), 8 and 9 (selected categories, local and pan-European), 14 (European Fulfilment Network). Read 2026-11-29, two extractors, 168 of 168 rows agree (data/eu-oversize-and-selected-categories.json, key verificationBlock). UK oversize alone also in data/uk-oversize-fba-fulfilment.json.

## Inputs
- store: UK, DE, FR, IT, ES (pilot order: ES, DE, then the rest). Column key per store below.
- sides_cm: three sides. Sort them: longest, median, shortest.
- unit_weight_kg.
- category: is the item in the selected-category list (card page 8, footnote 3)? A seller-given or Fee Preview-given category. Never guessed by the engine. If unknown, see edge case E1.
- program: DE only: CEP (Central Europe Programme) or DE-only. UK uses UK. FR, IT, ES use their own columns.
- charge_date: for the date caveat (E6).
- peak: whether charge_date is inside 2026-10-15 to 2027-01-14 (UK and DE columns only; none in FR, IT, ES).

Column keys in the data: UK, CEP, DE_only (DE for oversize), FR, IT, ES. Selected categories use DE_nonCEE for the DE-only column.

## Output
fee (store currency: GBP for UK, EUR otherwise), the tier name, the shipping weight used, the table used (page, effective date), and a status: computed, held_conflict, or not_auditable with the reason. The fee excludes the fuel and logistics surcharge (separate line, 2% from 2026-11-02, packs/<mkt>/fuel-logistics-surcharge.json) and the 0.10 lithium or hazmat add-on (footnote 1; 0.10 in GBP and EUR).

## A. Oversize (non-selected-category items too large for a parcel tier)
Tier table (page 6; fields in the data file: boxCm, unitWeightOverKg, unitWeightMaxKg, dimWeightMaxKg, baseFeeUpToShippingWeightKg, baseFee[col], plusPerKgAbove[col]):

| Tier | Longest, median, shortest max (cm) | Unit weight | Dim weight max (kg) | Base covers shipping weight up to |
|---|---|---|---|---|
| Small oversize | 61, 46, 46 | up to 1.76 kg | 25.82 | 0.76 kg |
| Standard oversize light | 101, 60, 60 | up to 15 kg | 72.72 | 0.76 kg |
| Standard oversize heavy | 101, 60, 60 | over 15 and up to 23 kg | 72.72 | 15.76 kg |
| Standard oversize large | 120, 60, 60 | up to 23 kg | 86.4 | 0.76 kg |
| Bulky oversize | over 120, 60, 60 (card wording) | up to 23 kg | 126 | 0.76 kg |
| Heavy oversize | none stated | over 23 and up to 31.5 kg | 126 | 31.5 kg |
| Special oversize | longest over 175 cm or girth over 360 cm | over 31.5 kg | none | bands up to 30, 40, 50, 60 kg, then plusPerKgOver60 (FR, IT, ES, UK, DE_only only) |

Dimensional weight: length x width x height in cm / 5000 (UK page says this; other stores use the same card, data file field dimensionalWeightKg).

Shipping weight: the greater of unit weight and dimensional weight for oversize (excluding special oversize). Special oversize uses unit weight only (footnote 4).

Tier choice rule (what the card states): the tier is chosen by box size and UNIT weight. The fee band is chosen by SHIPPING weight. The two are different numbers, and a tier choice must never use dimensional weight.
Fee: if shipping weight is at or below baseFeeUpToShippingWeightKg, fee = baseFee. Above it, fee = baseFee + plusPerKgAbove x (shipping weight - baseFeeUpToShippingWeightKg), with the per-kg rounding rule of E3.

## B. Selected categories (card page 8, nonpeak; page 9 adds UK, CEP, DE_only peak; page 14 EFN)
Parcel tiers: Small Parcel 1 (35x25x7), 2 (35x25x9), 3 (35x25x12), unit weight up to 3.9 kg; Medium Parcel 1 (40x30x6), 2 (40x30x20), Large Parcel 1 (45x34x10), 2 (45x34x26), unit weight up to 11.9 kg.
Fee = baseFeeFirst100g for the first 100 g plus plusPerAdditional100g for each further 100 g. Shipping weight for these categories is UNIT weight only (footnote 4). Selected-category list is footnote 3 of the card (the list is also on page 8): Baby Strollers and Safety Equipment; Door, Window and Shower Accessories; Eyewear Protection; Footwear; Furniture Accessories; Grocery and Gourmet; Home adhesives and cable ties; Home Linen and Rugs; Luggage Accessories; Mattresses; Packing Material; Pet Clothing and Food; Printer and Scanner accessories; Reusable Work and Safety Gloves; Clothing and Accessories; Backpacks and Handbags.
Items above the Large Parcel 2 box or 11.9 kg in a selected category: the card gives no fee table for them on pages 8, 9, 14 in the data. See E2.

## Edge cases where the data does NOT decide (status not_auditable or held)
- E1 Category unknown: the engine does not know whether an item is a selected category (see HELD_REFERRAL_CATEGORY, same reason: Amazon assigns it per ASIN). Without it, parcel-size items cannot choose between this table and the standard parcel pack. Output not_auditable, or compute both and show both, never choose.
- E2 Selected-category items bigger than the largest selected parcel tier, and oversize selected-category items: not in the verified data. not_auditable.
- E3 Rounding: the card does not say whether "+x per kg" and "+x per 100 g" apply per started unit or pro rata. Compute both (rounded up to the started unit, and pro rata), show the range, and only call it computed if they agree to the cent.
- E4 Boundary equality: "up to" and "or less" are inclusive as written (for example 61 x 46 x 46 cm fits Small oversize). Dimensions are compared after sorting. Tolerance for measurement is not stated by Amazon: use none, and say that Amazon measures the packaged item.
- E5 Standard oversize large vs bulky: bulky is "over 120, 60, 60" while large is "120, 60, 60". An item that fails Small, Light and Heavy only because its longest side is over 101 cm but at most 120 cm goes to Large. An item with a side over the Large box goes to Bulky if unit weight is up to 23 kg, else Heavy. Where an item fits two rows (for example 15 kg, 100x60x60 cm: Light needs unit weight up to 15, Heavy needs over 15), use the stated weight cut and do not choose a row when unit weight is within the measurement uncertainty of 15 or 23 kg.
- E6 Date: this is the 2026-11-02 card. Charges dated before 2026-11-02 cannot be audited against it. Oversize and selected-category rates changed on 2025-12-15 (parcels) and 2026-02-01 (other changes, tiers not read). Refuse a claimable amount for older charges, or state the table used.
- E7 Conflict in the card (HELD): UK Small oversize per kg above 760 g is +0.25 on page 6 and +0.22 on page 7 (non-peak and peak). Every other UK, CEP and DE_only oversize cell is identical on pages 6 and 7. Data file key conflictsInAmazonCard. Compute with both and show both, or refuse this cell.
- E8 German FBA inventory outside the Central Europe Programme: footnote 5 says an additional 0.26 EUR per unit applies for units shipped from German fulfilment centres. The DE_only column exists separately, and the card does not say whether DE_only already includes the 0.26. Not decided: show the DE_only fee and say the add-on may apply.
- E9 Remote Fulfilment UK-EU columns (page 14) and page 15 were not read. Do not use those columns.
- E10 Peak: UK and DE only. Oversize peak values equal non-peak for every cell in the data except as E7. Selected-category peak differs (page 9), use that.
- E11 Clothing and accessories and the other footnote-4 categories: unit weight only for shipping weight, and the selected-category table, not the standard parcel table.
- E12 Currency: UK GBP; DE, FR, IT, ES EUR. Never compare across currencies.

## Test vectors (from the data, UK column, non-peak, all computed with the card's own numbers)
- 61 x 46 x 46 cm, 1.5 kg, dimensional weight 25.82 kg: tier Small oversize; shipping weight 25.82; fee = 3.49 + per kg x (25.82 - 0.76), per kg 0.25 or 0.22 (E7) and rounding E3, so the result is a range and the status is held_conflict.
- 90 x 55 x 55 cm, 10 kg: dimensional weight 54.45; tier Standard oversize light; fee = 4.35 + 0.15 x (54.45 - 0.76) with E3 rounding.
These vectors are for the implementer to check the lookup. They are not claims about any seller's charge.

## Rulings of 2026-11-29 (settle the spec; data files unchanged)

R1 Girth. Amazon's UK help page "2024 Fulfilment by Amazon fulfilment fee changes" (https://sellercentral.amazon.co.uk/help/hub/reference/external/GABBX6GZPA8MSZGW?locale=en-GB, undated excerpt, a 2024 page, glossary) defines girth as "longest side + 2 x width + 2 x height". The 2026 card gives no definition. Use it with sorted sides (longest + 2 x (median + shortest)). It matches the card boxes up to Standard oversize large (120 x 60 x 60 gives exactly 360, Light 101 x 60 x 60 gives 341, Small 245). It contradicts the Bulky row: the card's Bulky dimensional weight cap of 126 kg equals 175 x 60 x 60 / 5000, whose girth is 415. The card does not state a Bulky box; 175 x 60 x 60 is derived. So the card's Bulky and Special rows cannot both hold under that definition. Ruling: no item whose girth by this definition exceeds 360 cm may be priced as Bulky, Heavy or Special oversize. It is HELD (GIRTH_CONTRADICTION), both readings shown (Bulky/Heavy fee by shipping weight, and Special oversize fee by unit weight). This is narrower than "refuse outside the Bulky box": it also covers items inside the derived Bulky box. Items with girth at or below 360 and longest side at or below 175 are not affected.

R2 Dates. The card states an effective date (2 November 2026), no end date. validTo 2027-01-14 is my choice: the end of the peak window (UK, DE). No Amazon-owned page announcing 2027 EU or UK fulfilment fees was found (search 2026-11-29; the only 2027 Amazon page found is the US letter of 2026-11-05). Keep the boundary: charges after 2027-01-14 are refused with reason "peak window ended, next rate card not read". Charges before 2026-11-02 are refused too (E6). The UK and DE non-peak columns are unreachable inside 2026-11-02 to 2027-01-14 because all of it is peak. That is correct. FR, IT, ES have no peak: their window is 2026-11-02 to 2027-01-14 as well, by my choice, not by an Amazon end date.

R3 Special oversize. Bands: the card rows are "<= 30 kg, <= 40 kg, <= 50 kg, <= 60 kg" in ascending order, so "over the previous, up to and including this" is the table's own structure. The 2024 page used "<" and a different table: use the card. "> 60 kg: +x/kg" has the same layout as every other tier's "> threshold: +x/kg" row (base for the lower band plus the per-kg amount above the threshold); the 2024 page calls it "per incremental kg". So fee = the 60 kg band fee + plusPerKgOver60 x (unit weight - 60). The card does not state the rounding of that kg: E3 applies (compute both). Special oversize has no CEP column (blank on the card).
Also: the card's Special oversize criteria read "unit weight > 31.5 kg, longest side > 175 cm or girth > 360 cm", which is three alternatives.

R4 Selected-category tier. The card lists the boxes and unit weight limits and does not state an assignment algorithm. First fit in card order (Small 1, 2, 3, Medium 1, 2, Large 1, 2) with box and unit weight is the standard reading. I checked 54,920 combinations (grid of sorted sides and weights, UK, ES, FR, IT, CEP): in every case where two or more tiers fit, first fit equals the cheapest fitting tier, so the order is cost-consistent. State in output that the rule is a reading.

R5 E4 and E5. E4 governs the arithmetic: limits are inclusive, no tolerance, because Amazon publishes none. The E5 sentence about measurement uncertainty is a display warning, not a decision rule: when a declared value is exactly on a cut (for example 15.0 kg, 101 cm), say so and say Amazon measures the packaged item. An optional tolerance input defaulting to 0 is acceptable; with 0 it never refuses. Do not invent a tolerance.

R6 supplement.json review (feat/sfa-v2-oversize): effectiveFrom, peak window and stores, 0.26 note (with the card's silence), excludedAddOns (surcharge 2%, 0.10 add-on), divisor 5000, tier order, all match the card, packs and spec. Two lines are not on the card: (a) validTo is my choice (R2); the file says "peak window end", which is accurate, but the card has no end date. (b) girth.note calls 175 x 60 x 60 "the card's own Bulky box": the card does not state it, it is derived from the 126 kg cap and longest side 175. Replace the girth block with R1.

R7 UK Small oversize. Pages 6 and 7 are the only places the cell appears. I searched the card text for other mentions and the Amazon UK help page; nothing resolves it. HELD stays.


Status note: R1 and the girth and bulky-box logic are specified but not implemented in the integrated engine (no girth, 360 or bulky-box code at feat/sfa-v2, per A). They become reachable only when the oversize lookup is built and integrated.
