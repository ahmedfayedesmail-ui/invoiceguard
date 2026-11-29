# Verified report schemas (checked 2026-11-28)

Everything here is SYNTHETIC-TESTED ONLY. No real seller file was used. "Verified" means read on an Amazon-owned page on the date above. Anything else is labelled UNOFFICIAL or UNVERIFIED and the engine treats it as absent unless the file itself proves it.

## 1. Settlement report: GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2
Official sources (fetched 2026-11-28):
- https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement
- https://developer-docs.amazon.com/sp-api/changelog/update-removal-of-xml-settlement-report-and-flat-file-settlement-report-date-changed-to-november-11-2026

VERIFIED
- Tab-delimited flat file. Replaces GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE and GET_V2_SETTLEMENT_REPORT_DATA_XML, removed 2026-11-11 for all marketplaces. No XML replacement.
- Attributes (24): settlement-id, settlement-start-date, settlement-end-date, deposit-date, total-amount, currency, transaction-type, order-id, merchant-order-id, adjustment-id, shipment-id, marketplace-name, amount-type, amount-description, amount, fulfillment-id, posted-date, posted-date-time, order-item-code, merchant-order-item-id, merchant-adjustment-item-id, sku, quantity-purchased, promotion-id.
- Price/fee columns are condensed into amount-type, amount-description, amount. Amounts use local number formats (the page's own example: "95,00" for EU instead of "95.00").
- The V1-to-V2 mapping table: price type / fee type name -> amount-type; price type value / fee type value -> amount-description; amount columns -> amount; transaction-type -> transaction-type or amount-description. "Disjointed amounts may be consolidated."
- Settlement reports cannot be requested or scheduled by the seller through the API; Amazon schedules them.

NOT FOUND on the pages above (the Seller Central help pages could not be read, so whether Amazon states these elsewhere is UNKNOWN; this is an absence in what we read, not a verified absence)
- The set of values of amount-type, amount-description and transaction-type.
- Whether fee rows carry quantity-purchased.
- The date format per marketplace.
- Retention limits.

UNOFFICIAL (third-party documentation; used only for a labelled, replaceable dictionary)
- Example values seen in vendor guides: amount-type ItemPrice / ItemFees / Promotion; amount-description Principal, Commission, FBAPerUnitFulfillmentFee. https://help.intentwise.com/amazon-settlement-report-v1-to-v2-mapping-guide , https://dataprep.dev/samples/amazon-settlement-report-sample , https://robnu.com/guides/amazon-settlement-report-v2-fields
- Engine consequence: the dictionary (src/dictionary.js) is data, marked unofficial. FBA fee lines are found by a pattern (description starts with "FBA"); any description not in the dictionary is listed as unclassified, never guessed. Quantity for a fee row is taken from the row itself, else from a sibling item row (same order-id and order-item-code). If neither exists the row is excluded and counted.

## 2. FBA Fee Preview: GET_FBA_ESTIMATED_FBA_FEES_TXT_DATA
Official source (fetched 2026-11-28): https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba

VERIFIED
- Tab-delimited. Content updated at least once every 72 hours. Can only be requested once per day per seller. FBA sellers only.
- All stores: sku, fnsku, asin, amazon-store, product-name, product-group, brand, fulfilled-by, your-price, sales-price, longest-side, median-side, shortest-side, length-and-girth, unit-of-dimension, item-package-weight, unit-of-weight, currency, estimated-fee-total, estimated-referral-fee-per-unit.
- US store only: product-size-tier, estimated-future-order-handling-fee-per-order, expected-future-fulfillment-fee-per-unit.
- US and UK: estimated-order-handling-fee-per-order.
- US and Canada: estimated-variable-closing-fee, expected-fulfillment-fee-per-unit.
- US and Mexico: estimated-future-fee (...), estimated-future-pick-pack-fee-per-unit, estimated-future-weight-handling-fee-per-unit.
- EU stores: has-local-inventory, product-size-weight-band, expected-domestic-fulfilment-fee-per-unit, expected-efn-fulfilment-fee-per-unit-uk, expected-efn-fulfilment-fee-per-unit-de.

CORRECTIONS TO THE W2 SPEC
- W2 listed "current-fee-category". It is NOT in the official attribute list. Treated as absent. The referral check therefore cannot cross-check a fee category.
- W2 listed "product-size-tier" as a general column. It is US-only. EU stores have product-size-weight-band instead. D3/D4 use whichever exists and disclose which.
- No referral RATE column exists; only estimated-referral-fee-per-unit and your-price. The engine derives a rate and labels it derived.
- "expected-fulfillment-fee-per-unit" is US/Canada; EU uses expected-domestic-fulfilment-fee-per-unit (plus two EFN columns). The engine picks the domestic column and says EFN sales are not compared.
- units for dimensions and weight come from unit-of-dimension and unit-of-weight; the engine converts or refuses if a unit is unknown.

## 3. Windows, rates, tier tables (updated 2026-11-29; supersedes the earlier "all UNVERIFIED" text)
- Fuel and logistics surcharge: PUBLISHED by Amazon. US 3.5% of fulfilment fees from 2026-04-17 (FBA and Remote Fulfillment with FBA) and 3.5% for MCF and Buy with Prime from 2026-05-02; EU 1.5% from 2026-04-17 and 2% from 2026-11-02. The 4.1% in the older W2 sources is not found on any Amazon page read. Events with sources: docs/research/data/fee-change-events.json.
- EU fulfilment tier tables (UK, DE, FR, IT, ES): held as packs, cross-checked on three cards. Coverage and limits: docs/research/pack-verification.md. No US tier table is held.
- Referral rate cards: category rates for the 2026-01-05 cuts are in the events file; the full referral card is not held (D5 stays held).
- Refund and claim windows: still UNVERIFIED as constants. US candidates are in the claim-windows data with their sources; ES and DE have no confirmed deadline. The engine takes the window as a seller input or states that it is unknown.
- The engine does not know the item's size tier from a settlement row. See docs/product/what-we-claim.md refusal 11.

## 4. Settlement report V2 detail (2026-11-29)
Full column set, differences from the removed formats, how V2 can be recognised (nothing Amazon documents; a header rule inferred by the researcher), and what is not documented about amount and date formats: docs/research/settlement-v2-spec.md and docs/research/data/settlement-v2-spec.json. This file's section 1 remains the verified statement of what Amazon publishes; the spec adds sources for observed behaviour. Accepted input is Flat File V2 only; the removed XML and V1 flat file are refused.

## Ingest status (2026-11-29, workstream B)
Parsers now follow `docs/ws/b/INGEST-RULES.md`. Nothing in this file became verified by that change. Date formats (including `dd.mm.yyyy hh:mm:ss UTC`, grade B, one third party), the Windows-1252 fallback, and the amount-type/amount-description pair names remain UNVERIFIED practice and are reported (counted or flagged) whenever they are relied on. Full field table and source grades: `docs/research/amazon-report-formats.md`.
