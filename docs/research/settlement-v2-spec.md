# Flat File V2 settlement report: what Amazon publishes and what it does not (2026-11-29)

Machine-readable: docs/research/data/settlement-v2-spec.json (24 columns in Amazon's order, with sources). Report type GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2, tab-delimited. Amazon source: https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement (read 2026-11-29). Removal notice: https://developer-docs.amazon.com/sp-api/changelog/update-removal-of-xml-settlement-report-and-flat-file-settlement-report-date-changed-to-november-11-2026 (2026-03-09).

## Columns, in Amazon's list order
settlement-id, settlement-start-date, settlement-end-date, deposit-date, total-amount, currency, transaction-type, order-id, merchant-order-id, adjustment-id, shipment-id, marketplace-name, amount-type, amount-description, amount, fulfillment-id, posted-date, posted-date-time, order-item-code, merchant-order-item-id, merchant-adjustment-item-id, sku, quantity-purchased, promotion-id.

Amazon publishes only these names. For V2 it gives no meaning per column, no types, no nullability, no sign convention, no encoding, no date format and no version marker. It does say: price columns are condensed into amount-type, amount-description and amount; amount is always a single column; amounts are shown in local currency format, "95,00 for EU instead of 95.00".

## What identifies V2
Nothing Amazon documents: no version string, header comment or metadata block. The columns are the only signal. The importer rule in the JSON (identifyingV2.proposedRuleInferred) is my inference from the documented column sets: match by header name, require the three amount columns plus a few core columns, refuse the old format when it lacks them and has price-amount or item-related-fee columns, refuse XML by its first characters, and name the missing columns in the message.

## Differences from the old flat file
Removed in V2 (third-party lists, union): shipment-fee-type and amount, order-fee-type and amount, price-type and amount, item-related-fee-type and amount, misc-fee-amount, other-fee-amount, other-fee-reason-description, promotion-type and amount, direct-payment-type and amount, other-amount. New: amount-type, amount-description, amount. posted-date-time may be new (third-party mapping only). Amazon's own notice says old transaction-type maps to "transaction-type or amount-description" and that disjointed amounts may be consolidated.

## Amount and currency
Amazon says amounts use local currency format (decimal comma in the EU). It does not say anything about thousands separators, sign position or decimals. The decimal parser must handle "1.234,56", a trailing minus and a currency per file. No real EU V2 sample was found in public; the only EU decimal-comma evidence is Amazon's "95,00" example.

## Real-file warnings (observed, not Amazon-documented)
Amazon's SP-API models issue 5353 (US, 2026-08-10) shows column meaning depends on transaction-type: order-id holds an FBA shipment id on FBAFees rows and is empty on reversals, and fulfillment-id holds a currency code. The first row of a real file is reported to be a summary row with only the settlement fields, which double-counts if read as data. Find columns by name and treat identifier columns as references, not keys.

## Meanings
Per-column meanings in the JSON come from a forum copy of the OLD report's definitions. Unverified, third-party, not the V2 contract.
