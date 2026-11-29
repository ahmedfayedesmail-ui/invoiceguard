# Amazon fee rules: sourced corpus, gaps and what each engine capability needs

Researched 2026-11-29. Read-only public research. Every number below is read from an Amazon-owned page or file on that date. Nothing is a recalled value. Third-party blogs and calculators were not used for any figure.

The packs are in `sfa/src/rulepack/packs/<marketplace>/<fee-type>.json` (schema 2.7 for tier tables, see `rulepack-schema-proposal.md` for the other kinds). Raw numbers that schema 2.7 cannot hold are in `docs/research/data/`.

## 1. What shipped (active packs)

| Marketplace | Fee type | Pack file(s) | Source | Confidence |
|---|---|---|---|---|
| UK | FBA standard fulfilment, envelopes, small and standard parcel, peak | `uk/fba-fulfilment-standard-uk-peak` | Rate Card Europe eff. 2 Nov 2026, p6-7 | high |
| UK | same, non-peak (15 Jan to 14 Oct 2026) | `uk/fba-fulfilment-standard-uk-nonpeak` | same, p6-7 | medium (expires 2026-10-14, held for current files by design) |
| UK | Low-Price FBA | `uk/fba-fulfilment-low-price` | same, p5 | high |
| DE | FBA standard, CEP column and "DE only" column, peak and non-peak | `de/fba-fulfilment-standard-{cep,deonly}-{peak,nonpeak}` | same, p6-7 | high / medium |
| DE | Low-Price FBA, both columns | `de/fba-fulfilment-low-price-{cep,deonly}` | same, p5 | high |
| FR, IT, ES | FBA standard (card has no peak table for these stores) | `<mk>/fba-fulfilment-standard` | same, p6 | high |
| FR, IT, ES | Low-Price FBA | `<mk>/fba-fulfilment-low-price` | same, p5 | high |
| UK, DE, FR, IT, ES | Referral fee by category, per-item minimum, media closing fee, heavy oversize minimum | `<mk>/referral-fee` | same, p28-30 | high |
| US | Referral fee by category, per-item minimum, media closing fee | `us/referral-fee` | https://sell.amazon.com/pricing | medium (page has no date) |
| UK, DE, FR, IT, ES | Monthly storage, storage utilisation surcharge, aged inventory surcharge | `<mk>/storage-monthly`, `storage-utilisation-surcharge`, `aged-inventory-surcharge` | same, p21 | high (aged-inventory day boundary medium) |
| UK, DE, FR, IT, ES | Fuel and logistics surcharge 2% of fulfilment fees from 2026-11-02 (was 1.5%) | `<mk>/fuel-logistics-surcharge` | same, p5, p6, p12 | high |
| US | Fuel and logistics surcharge 3.5% of fulfilment fees from 2026-04-17 | `us/fuel-logistics-surcharge` | Amazon Seller Forums post (News_Amazon) and the 2026-11-05 Amazon letter | high |
| US | SAFE-T 30 days from 2026-02-16; FBA warehouse lost or damaged 60 days; shipment to Amazon 9 months; customer returns 60 days to 18 months; removals 18 months | `us/claim-windows` | Amazon staff posts in the Seller Forums | high for SAFE-T, medium for the FBA windows |

Primary-source URLs:
- Rate Card Europe, 2 Nov 2026: https://m.media-amazon.com/images/G/02/sell/images/261014-FBA-Rate-Card-EN.pdf (PDF created 2026-10-15, 33 pages, read as text and as rendered pages 5, 6, 21, 28 to 30).
- US referral fees: https://sell.amazon.com/pricing
- US surcharge: https://sellercentral.amazon.com/seller-forums/discussions/t/7cbc0233-ee5b-4359-978a-dee7cad5c6f4
- US 2027 letter (2026-11-05): https://sellingpartners.aboutamazon.com/update-to-us-referral-and-fulfillment-by-amazon-fees-for-2027
- US 2026 letter (2025-10-15): https://sellingpartners.aboutamazon.com/update-to-u-s-referral-and-fulfillment-by-amazon-fees-for-2026
- SAFE-T window: https://sellercentral.amazon.com/seller-forums/discussions/t/d95b0e44-60fc-4c16-b690-3626c9a3c43c and https://sellercentral.amazon.com/seller-forums/discussions/t/7dc3a61b-a21f-48a6-8242-bafb286f5f53
- US FBA reimbursement windows: https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04
- UK reimbursement policy PDF (Dec 2024): https://m.media-amazon.com/images/G/01/rainier/help./_PC__Kiwi_Comms_redlined_policy_UK_clean_version.pdf
- US inbound placement options: https://m.media-amazon.com/images/G/01/Amazon_Global_Logistics/Documents_and_1-Pagers/AGL_1-pager_US_09.12.2025.pdf

Why the Seller Central help pages are not cited: `sellercentral.amazon.com/help/hub/reference/...` pages return an empty JavaScript shell to a plain fetch, and the instructions bar using Amazon accounts or the logged-in site. So the US FBA fulfilment size-tier table, the US FBA fulfilment fee table and the US storage table, which live only on those pages, were not read from Amazon. See section 3.

## 2. Things the packs cannot say, and the traps in them

1. **Fees shown are before the surcharge.** The rate card prints fulfilment fees without the 2% surcharge. Amazon does not say in any document read whether the settlement shows the surcharge as its own line or inside the fulfilment fee line (corrected 2026-11-29; the earlier text said its own line and had no source). Compare a settlement unit fee with the card fee both without and with the surcharge, and do not assume one. Amazon says its US Fee Preview and Revenue Calculator were updated to include the US 3.5% surcharge; whether the European Fee Preview includes the 2% is not stated.
2. **Peak.** UK and German parcels, and UK large and extra-large envelopes, cost more from 2026-10-15 to 2027-01-14. A settlement dated in that window needs the `-peak` pack. Schema 2.7 has only `expiresOn`, so the loader cannot choose by posting date. The non-peak packs expire 2026-10-14 and are held for any file that runs past that date.
3. **Low-Price FBA.** A product at or below the price cap, in an eligible category and small and light, pays the Low-Price fee. The cap and category list are on card p5. A pack cannot test price or category. The engine would need the SKU price and a seller-confirmed eligibility flag.
4. **Parcel weight rule.** Parcels (except the clothing, footwear, grocery and similar categories listed in card footnote 4) are charged on the greater of unit weight and dimensional weight (L x W x H cm / 5000). Envelopes, special oversize and Low-Price FBA use unit weight. Those named categories have their own table (base for the first 100 g plus a per-100 g step), which is not shipped because schema 2.7 cannot hold "base for first 100 g plus step above 100 g" starting mid-band.
5. **Germany has two columns.** The fee depends on whether the seller takes part in the Central Europe Programme. Both packs exist. The engine cannot tell which one applies unless the seller says so or the Fee Preview fee matches one column.
6. **Oversize.** Verified for the UK in `data/uk-oversize-fba-fulfilment.json`. Not loadable: tier by unit weight, band by shipping weight.
7. **Add-ons not modelled.** 0.10 GBP or EUR per unit for lithium battery and dangerous goods items; Pan-EU oversize surcharge; Pan-EU low-inventory cost coverage fee; EFN fees.
8. **Fee category assignment.** Amazon assigns each SKU a referral fee category. A settlement has no category column and the Fee Preview has `product-group` only. A seller-supplied SKU-to-category map is needed before any referral rule can be applied.
9. **A published rate is not a verdict.** A charge that differs from the card is a lead to check, not proof of an Amazon error (Amazon can apply a different category, a different tier from its own measurement, or a different period).

## 3. UNVERIFIED list (not shipped as active data)

| Item | Why it stayed out | What would verify it |
|---|---|---|
| US FBA fulfilment fee table and size tiers (small standard, large standard, large bulky, extra-large) | Only on JavaScript Seller Central help pages (`201112670`, `G201105770`). Secondary sites list numbers but are not primary. | A seller screenshot or export of the Seller Central page with its date, or the Fee and Economics Preview file, or an Amazon-hosted PDF rate card. |
| US referral changes effective 2027-01-15 ("items priced above $50", small and large standard-size) | The 2026-11-05 letter names them but the amounts are on a JS page. | Same. |
| US storage fees, US aged inventory, US low-inventory-level fee amounts | JS pages only. | Same. |
| FBA inbound placement service fee amounts (US and EU) | Amazon one-pager (2025-09-12) describes the structure: minimal shipment splits carry the fee; Amazon Managed Placement is a flat per-shipment rate with no separate placement fee; Seller Managed Placement has none; Ship to AWD covers placement. No amount was readable. | The Seller Central placement fee page or a settlement fee line with the shipment id. |
| Variable closing fee per US media item | Page says 1.80 USD per media item (shipped inside `us/referral-fee`). No variable-closing-fee table beyond that was read. | none needed for media; non-media variable closing fees are not published on pages read. |
| UK and EU FBA reimbursement and SAFE-T windows | Sources conflict. The Dec 2024 UK policy PDF says the eligibility claim window changes from 18 months to 60 days from 2025-01-09 (shipment to Amazon excepted). An Amazon staff post of April 2026 (Jameson_Amazon, UK) says lost inventory is claimable within 18 months and customer returns no sooner than 45 days after refund. The US staff post says 60 days. A seller-fulfilled SAFE-T window for UK or EU was not found. | The current Seller Central policy page for the store, with its date. |
| Start date of the previous 1.5% European surcharge | The card says "will increase from 1.5% to 2%" and gives no earlier date. | The Amazon announcement of the 1.5% surcharge. |
| 4.1% surcharge figure | No Amazon page states it. | none; treat as not a verified rate. |
| Referral minimum fee for Heavy Oversize and Heavy Bulky in a currency per store | The card says GBP 20 or EUR 20 and GBP 25 or EUR 25. Included. The card does not say how it combines with the percentage fee beyond "minimum". | Seller Central page for the category. |
| What each settlement `amount-description` string means | No value list found on the SP-API settlement report page or its removal notice (read 2026-11-29), in Amazon repo issue 5353, or in the Rate Card Europe PDFs. Seller Central help hub pages could not be read, so absence there is unknown (SCHEMA-VERIFIED.md section 1). | A real settlement report from a seller plus Amazon's fee descriptions. |
| Fee Preview columns for the European surcharge and peak | Not stated. | A real Fee Preview file. |
| Canada, Mexico, Japan, Brazil and other stores | Not researched in this pass. | Same method (rate card PDF for each store). |

## 4. The twelve capabilities: blocked by a missing verified rule?

Status words: usable today (no external rule needed or rule verified), partially blocked, blocked.

| # | Capability | Status | What blocks it | Evidence that unblocks it |
|---|---|---|---|---|
| 1 | Unusual FBA fee increases | usable today | Needs no external rule: it compares the seller's own fee history. The published change dates in `data/fee-change-events.json` now let the report say "this step matches an Amazon-announced change on this date" for UK, DE, FR, IT, ES (2025-12-15, 2026-01-05, 2026-11-02, peak 2026-10-15) and US (2026-01-15, 2026-04-17). | Nothing. A US fulfilment fee table would let it say whether the new level matches the published rate. |
| 2 | Actual fees versus Fee Preview | usable today | No external rule. Preview is an estimate up to 72 hours old. Unknown whether the European preview includes surcharge and peak. | A real European Fee Preview file with a known surcharge line. |
| 3 | Dimension and weight discrepancies, only from sourced data | partially blocked | Declared-versus-file dimension comparison (D3) is usable. The money side needs a tier table. UK, DE, FR, IT, ES envelope and parcel tables are verified and shipped. Blocked: US (no verified tier table), all oversize (schema), the clothing/footwear/grocery parcel table, and the Low-Price versus standard choice per SKU. | US tier table from a dated primary source; schema support for oversize and for selecting a pack by price and category. |
| 4 | Referral fee changes where a reliable source exists | partially blocked | Rate tables are verified for UK, DE, FR, IT, ES, US. The engine derives a rate from commission divided by principal and has no fee category. Threshold and marginal categories need the price per unit. | A seller-supplied SKU-to-fee-category map, and per-unit price (already derivable). Then the engine can compute the expected fee from the pack. |
| 5 | Classify obscure fees, no automatic accusation | partially blocked | Amazon publishes no list of settlement description strings. The rate card does name and define these fee kinds: fulfilment fee, fuel and logistics surcharge, storage, storage utilisation surcharge, aged inventory surcharge, low-inventory cost coverage fee (Pan-EU), Pan-EU oversize surcharge, returns processing, prep, disposal, referral, per-item minimum, closing fee. The mapping from a settlement string to one of them is not verified. | One or more real settlement files for each store, matched to the card definitions. |
| 6 | Duplicates, discounts, reversals, overlaps | usable today | No external rule. | Nothing. |
| 7 | Refunds and reimbursements without double counting | usable today | No external rule for netting. The UK policy PDF states a reimbursement can be reversed if the item is later found and returned to inventory, and that a valuation is estimated proceeds (sale price minus referral and fulfilment fees). The engine should treat a reimbursement as reversible. | Real reimbursement lines to confirm sign and description strings. |
| 8 | Claim deadlines where a reliable window exists | partially blocked | Verified: US SAFE-T 30 days from 2026-02-16 (high), US FBA windows (medium). Not verifiable: UK and EU windows (sources conflict), any marketplace's SAFE-T except US. The engine must keep the window as an input per claim type and event date, because Amazon counts from different events. Months are not converted to days. | Current Seller Central policy page for each store, with a date. |
| 9 | Compare several reports and periods | usable today | No external rule. Peak and surcharge dates in the events file explain period-to-period steps. | Nothing. |
| 10 | Link SKU and ASIN with trustworthy keys | usable today | No external rule. | Nothing. |
| 11 | Multiple currencies without summing mixed currencies | usable today | No external rule. Packs carry `currency`. | Nothing. |
| 12 | Missing, contradictory, unanalysable data | usable today | No external rule. | Nothing. |

## 5. Can a seller use the tier-crossing detector today?

Not on the code as it stands at 0d12bfc. The current loader needs one fee per tier and four limits per tier. I loaded `uk/fba-fulfilment-standard-uk-peak.json` into `validatePack` and it is held: "A tier in the rule pack is missing its name, a limit, or its fee." The shipped packs use the architect's schema 2.7 (bands, `maxLongest`, `units`), which the v2 loader must accept.

Once the v2 loader and `lookupFee` exist, a UK, DE, FR, IT or ES seller can run it for envelope and small and standard parcel SKUs, as an estimate only, if:
- the seller picks the pack for the right period (peak or non-peak) and the right German column;
- the engine passes shipping weight as unit weight for envelopes and the greater of unit and dimensional weight for parcels;
- the SKU is not Low-Price eligible and is not in the clothing, footwear, grocery or similar list (otherwise the fee in the pack is for a different table);
- the SKU is not oversize.

A US seller cannot use it: no verified US size-tier table. Do not ship a US pack from third-party tables.

## Addendum 2026-11-29: US pages retried through search excerpts

Seller Central help pages are JavaScript shells to a fetch, but the live page text comes back in search excerpts. Re-read for the US:

| Item | Result | Status |
|---|---|---|
| Product size tier definitions | Help page 201105770 (undated, 2024 table) and Amazon Supply Chain Services card dated 2026-10-15 agree on small standard, large standard, large bulky, extra-large; the card adds small bulky (37 x 28 x 20 in) | Shipped as `us/size-tier-definitions` (definitions only), medium |
| Shipping weight rule | Help page GEVWP48HPBLEFJEY: dimensional weight = volume (in3) / 139, 2 in minimum side for bulky and extra-large; small standard and extra-large 150+ lb use unit weight | In the same pack, medium |
| US FBA fulfillment fee table, 2026 | The help page excerpt (201112670) shows the 2024 table (columns to 2024-04-15), garbled when flattened. The 2026 letter gives only averages (+0.08 USD per unit; standard-size changes by price band). Low-Price FBA page shows 2024-era rates (2.29 = 3.06 - 0.77; the 2026 letter says the discount is now 0.86) | **UNVERIFIED for 2026, not shipped** |
| US monthly storage base rate | Amazon Supply Chain Services card dated 2026-10-15: standard-size 0.78 Jan to Sep and 2.40 Oct to Dec; large bulky and extra-large 0.56 and 1.40; dangerous goods 0.99 / 3.63 and 0.78 / 2.43 per cubic foot. The card says storage is the same as FBA | Shipped as `us/storage-monthly`, medium. Utilization surcharge not read |
| US aged inventory surcharge | 2026 summary (Chinese-language Amazon page, effective 2026-01-15): over 15 months greater of 0.35 per unit or 7.90 per cubic foot; 12 to 15 months greater of 0.30 per unit or 6.90 per cubic foot | Shipped as `us/aged-inventory-surcharge-partial`, medium, two bands only |
| US surcharge 3.5% | Amazon forum post 2026-07-07: applies on top of holiday peak fees (peak 2026-10-15 to 2027-01-14, average +0.32 USD per unit over non-peak). MCF card also states 3.5% | Confidence raised to high |
| US peak fulfillment fee table 2026 | Not read; only the average increase is stated | Unverified |
| MCF fee cards (supplychain.amazon.com/docs/2026-peak-card) | Real 2026 MCF rates exist but are a different fee type from FBA fulfillment | Not shipped; out of scope for the twelve capabilities |

Effect on capability 3 for the US: the engine can check a SKU's size tier from dimensions and weight against Fee Preview's product-size-tier (classification only). It still cannot say what a tier change costs in dollars, because the 2026 US fulfillment fee table is unverified.
