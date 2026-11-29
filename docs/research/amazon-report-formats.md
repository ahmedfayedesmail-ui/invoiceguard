# Amazon report formats for fee auditing

Date accessed for every source below: 2026-11-29. Companion module: `sfa/src/data/report-schemas.js` (machine-readable, same facts, per-schema provenance).

## 0. How to read this document

Evidence grades used throughout:

- **A (Amazon)**: read on an Amazon page on the access date. Only A claims are stated as fact.
- **B (secondary)**: a third party (vendor guide, GitHub issue, forum). Reported as "a third party says", never as fact. Several B sources agree on some points; that is noted, but agreement between third parties is still not Amazon documentation.
- **UNVERIFIED**: no source found. Listed in section 9 and marked `verified:false` in the module.

Amazon publishes, for the settlement report: column names only. It publishes **no data types, no nullability, no required/optional split, no sign convention, no encoding, no date format, no value lists** for `transaction-type`, `amount-type`, `amount-description`. Amazon's own SP-API sample guide also says schemas change without notice and parsers must not assume fixed columns or order (source 12).

Source note: the tool runtime flagged `developer-docs.amazon` (without `.com`) as a possible look-alike host, because a fetched page there came from that host. The Amazon pages cited below are the `developer-docs.amazon.com` copies, fetched directly. Where a `developer-docs.amazon` page also appeared in search results, I re-fetched the same path on `.com` (the settlement changelog) and cited only that. Nothing in this document depends on the `.amazon` host.

### Sources

| # | URL | Grade | Used for |
|---|---|---|---|
| 1 | https://developer-docs.amazon.com/sp-api/docs/report-type-values | A | report list, 90-day default retention |
| 2 | https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement | A | settlement V2 columns, tab-delimited, local number format |
| 3 | https://developer-docs.amazon.com/sp-api/changelog/update-removal-of-xml-settlement-report-and-flat-file-settlement-report-date-changed-to-november-11-2026 | A | V1 and XML removal 2026-11-11, V1 to V2 mapping |
| 4 | https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba | A | FBA report column lists, store groups, limits |
| 5 | https://developer-docs.amazon.com/sp-api/docs/report-type-values-order | A | order report columns |
| 6 | https://developer-docs.amazon.com/sp-api/docs/report-type-values-inventory | A | listings, Referral Fee Preview |
| 7 | https://developer-docs.amazon.com/sp-api/docs/report-type-values-tax | A | sales tax, VAT report columns, CSV vs TSV |
| 8 | https://github.com/amzn/selling-partner-api-samples/discussions/588 | A (Amazon solutions architect, GitHub) | encoding, BOM, schema evolution, customised reports |
| 9 | https://developer-docs.amazon.com/sp-api/docs/retrieve-a-report | A | download example reads charset from the Content-Type header |
| 10 | https://pay.amazon.com/help/202070210 | A | Seller Central path: Reports, Payments, All Statements, Download |
| 11 | https://www.skusum.com/amazon-settlement-report-explained.html | B | summary row, V1 column pairs, sign, account-level rows |
| 12 | https://www.myprofit.co/guides/amazon-settlement-report-explained | B | worked sale and refund rows, observed descriptions |
| 13 | https://booksready.org/amazon-settlement-report-converter | B | date formats by region (US ISO, EU dotted), decimal comma |
| 14 | https://github.com/xieyi138-star/amazon-settlement-parser | B | observed value lists (its own claim that Amazon publishes none is not something we verified), Order_Retrocharge |
| 15 | https://payoutcheck.online/guides/amazon-settlement-report-v2 | B | claims about `posted-date-time` UTC and quantity |
| 16 | https://gotrellis.com/resources/reports/amazon-fba-fee-preview-report | B | Fee Preview row grain, region-wide rows, naming conflict |
| 17 | https://github.com/amzn/selling-partner-api-models/issues/1145 | B | EU Fee Preview has no country column (2021 issue) |
| 18 | https://github.com/amzn/selling-partner-api-models/issues/545 | B | Japanese listings report garbled (2024 issue) |
| 19 | https://github.com/saleweaver/python-amazon-sp-api/issues/1981 | B | JP ledger report decoded as ISO-8859-1 / windows-31j (2026) |
| 20 | https://stackoverflow.com/questions/79861412/how-to-correctly-aggregate-get-v2-settlement-report-data-flat-file-v2-to-match-a | B | summary PDF vs file period boundaries (PDT/PST) |
| 21 | https://github.com/amzn/selling-partner-api-models/issues/2036 | B | Date Range report is Seller Central UI only |

The Seller Central help pages for Reimbursements, Monthly storage fees and FBA Customer Returns (sellercentral.amazon.com/help/hub/reference/external/...) returned only page chrome to the fetcher (no article text), so they are not used as sources.

## 1. Report types covered

Full column lists (names are Amazon's, grade A) are in the module. "Core" means a seller needs it for fee auditing; "link" means it is only useful to map SKU/ASIN/FNSKU.

| id (module) | reportType | Format | Role | Source |
|---|---|---|---|---|
| `settlement_v2` | GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2 | tab | core | 2, 3 |
| `settlement_v1_flat` | GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE | tab | removed 2026-11-11, refuse | 2, 3 |
| `settlement_xml` | GET_V2_SETTLEMENT_REPORT_DATA_XML | xml | removed, refuse | 2, 3 |
| `date_range_transactions` | GET_DATE_RANGE_FINANCIAL_TRANSACTION_DATA | csv (unverified) | Seller Central UI only, columns not verified | 21 |
| `fba_fee_preview` | GET_FBA_ESTIMATED_FBA_FEES_TXT_DATA | tab | core | 4 |
| `referral_fee_preview` | GET_REFERRAL_FEE_PREVIEW_REPORT | tab | core-adjacent | 6 |
| `fba_reimbursements` | GET_FBA_REIMBURSEMENTS_DATA | tab | core | 4 |
| `fba_customer_returns` | GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA | tab | core | 4 |
| `fba_shipment_sales` | GET_FBA_FULFILLMENT_CUSTOMER_SHIPMENT_SALES_DATA | tab | core | 4 |
| `fba_amazon_fulfilled_shipments` | GET_AMAZON_FULFILLED_SHIPMENTS_DATA_GENERAL (INVOICING and TAX have the same 49 columns) | tab | core, contains buyer PII columns | 4 |
| `all_orders_flat` | GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL and ..._BY_LAST_UPDATE_GENERAL (the second lacks `cpf`) | tab | core | 4 |
| `fba_promotions` | GET_FBA_FULFILLMENT_CUSTOMER_SHIPMENT_PROMOTION_DATA | tab | core, NA only | 4 |
| `fba_storage_fees` | GET_FBA_STORAGE_FEE_CHARGES_DATA | tab | core | 4 |
| `fba_ltsf` | GET_FBA_FULFILLMENT_LONGTERM_STORAGE_FEE_CHARGES_DATA | tab | core | 4 |
| `fba_overage_fees` | GET_FBA_OVERAGE_FEE_CHARGES_DATA | tab | core | 4 |
| `fba_inventory_planning` | GET_FBA_INVENTORY_PLANNING_DATA | tab | adjacent (aged inventory surcharge estimates) | 4 |
| `fba_removal_order_detail` | GET_FBA_FULFILLMENT_REMOVAL_ORDER_DETAIL_DATA | tab | core (removal-fee) | 4 |
| `fba_removal_shipment_detail` | GET_FBA_FULFILLMENT_REMOVAL_SHIPMENT_DETAIL_DATA | tab | adjacent | 4 |
| `fba_inbound_performance` | GET_FBA_FULFILLMENT_INBOUND_NONCOMPLIANCE_DATA | tab | adjacent (fee-total) | 4 |
| `ledger_detail`, `ledger_summary` | GET_LEDGER_DETAIL_VIEW_DATA, GET_LEDGER_SUMMARY_VIEW_DATA | tab | adjacent (inventory reconciliation), 18 months of detail | 4 |
| `fba_myi_inventory`, `afn_inventory`, `merchant_listings_all` | GET_FBA_MYI_*_INVENTORY_DATA, GET_AFN_INVENTORY_DATA, GET_MERCHANT_LISTINGS_* | tab | link tables (SKU/FNSKU/ASIN) | 4, 6 |
| `sales_tax_us` | GET_FLAT_FILE_SALES_TAX_DATA | tab | adjacent (tax rows), cannot be requested via API | 7 |
| `vat_calculation` | SC_VAT_TAX_REPORT | **comma** | adjacent (VAT rows) | 7 |
| `vat_transactions` | GET_VAT_TRANSACTION_DATA | tab | adjacent (VAT rows) | 7 |

Deliberately not parsed (no fee-audit value or XML only): XML All Orders, XML order reports, unshipped and pending orders, Easy Ship, stranded inventory, restock, GST India reports, vendor and brand analytics reports. They are in source 1 to 7. A file of an unlisted type must be reported as unknown, never guessed.

Report-type grain and limits (grade A, source 4): Fee Preview content is updated at least every 72 hours and can be requested once per day per seller; Referral Fee Preview may be up to 24 hours old (source 6); the Amazon Fulfilled Shipments report holds up to one month per request; Long-Term Storage Fee Charges expects start and end one month apart; settlement reports "cannot be requested or scheduled" (source 2); default retention is 90 days when a report type states none (source 1). A third party (14) says Seller Central keeps about the last 90 days of settlements; Amazon's page does not say.

## 2. Settlement Flat File V2 in detail

### 2.1 Columns (A, source 2), 24, tab-delimited

`settlement-id, settlement-start-date, settlement-end-date, deposit-date, total-amount, currency, transaction-type, order-id, merchant-order-id, adjustment-id, shipment-id, marketplace-name, amount-type, amount-description, amount, fulfillment-id, posted-date, posted-date-time, order-item-code, merchant-order-item-id, merchant-adjustment-item-id, sku, quantity-purchased, promotion-id`

Column order in files: the page lists these in this order, but Amazon's sample guide (8) says never rely on element order. Detect by header name.

### 2.2 What Amazon says (A)

- Price and fee columns are condensed into `amount-type`, `amount-description`, `amount`. "Amount values always populate in a single `amount` column."
- Amounts are shown "in local currency formats (for example `95,00` for EU instead of `95.00`)."
- V1 to V2 mapping (3): old price or fee type name to `amount-type`, type value to `amount-description`, amount to `amount`, old `transaction-type` to `transaction-type` **or** `amount-description`, other types to `amount-description` and "disjointed amounts may be consolidated". So a row classified only by `transaction-type` can miss account-level rows.
- Applies to all marketplaces. Seller Central sellers only.
- A third party (15) states Amazon lists `posted-date` and `posted-date-time`, UTC, and "a quantity on every row". The Amazon pages I fetched (2, 3) say none of this. Treat as UNVERIFIED.

### 2.3 Row model (B, 11, 12, 13, 14, 15 agree)

- First data row is a **summary row**: `settlement-id`, start, end, deposit date, `total-amount`, `currency` filled, amount fields blank. Every later row is one amount.
- `sum(amount)` over detail rows is expected to equal `total-amount` (B: 11, 12, 13). Not stated by Amazon.
- Account-level rows (subscription, storage, advertising, reserve) have empty `order-id` and `sku` (B: 11).
- One settlement per file is the normal case (B: 13). A file holding two settlements is not documented by Amazon.
- Sign: revenue positive, fees, refunds, promotions negative, a reversal opposite to what it reverses (B: 11, 12). Not documented by Amazon.
- Observed `amount-type` / `amount-description` pairs (all B, never Amazon): ItemPrice/Principal, Tax, Shipping, ShippingTax, GiftWrap; ItemFees/Commission, RefundCommission, FBAPerUnitFulfillmentFee, FBAPerOrderFulfillmentFee, FBAWeightBasedFee, VariableClosingFee, ShippingChargeback, GiftwrapChargeback; Promotion/Principal and Shipping; ItemWithheldTax/MarketplaceFacilitatorTax-Principal; Shipment-Fees/FBATransportationFee; other-transaction/Storage Fee, Subscription Fee, Current Reserve Amount, Previous Reserve Amount Balance, Refund Reimbursal; FBA Inventory Reimbursement/REVERSAL_REIMBURSEMENT, WAREHOUSE_LOST, WAREHOUSE_DAMAGE, MISSING_FROM_INBOUND, COMPENSATED_CLAWBACK; ServiceFee/Cost of Advertising; transaction-type values Order, Refund, other-transaction, ServiceFee, FBAFees, Liquidations, Transfer, Order_Retrocharge, Refund_Retrocharge (sources 12, 14). Source 14 shows the same description under several amount-types (`Shipping` under ItemPrice, Shipment-Fees, Promotion). **Rule: classify on the pair (amount-type, amount-description), never on description alone.** The current `dictionary.js` keys on description alone (see section 8).
- Unit convention: whether `amount` on a fee row is a line total or a per-unit figure is not stated by Amazon. Row-level evidence for FBA per-unit fees (12, 11) shows one `FBAPerUnitFulfillmentFee` row per order line with the line total (the example sale of one unit cannot distinguish). **UNVERIFIED for quantity above 1.** Quantity on fee rows: skusum (11) says `quantity-purchased` is "blank on fee rows that are not per unit", i.e. present on some fee rows. Unverified which.

### 2.4 Dates and timezones

- Amazon: column names only, no format (A, source 2).
- B (13): US files look like `2024-10-25 14:28:39 UTC`; UK and EU files look like `25.10.2024 14:28:39 UTC`. Single source. B (15) says `posted-date-time` is UTC. B (20): Seller Central summary PDFs use PDT/PST periods while file stamps are UTC, so month boundaries differ.
- Consequence: a posted day in the file is a UTC day, not necessarily the seller's local day, and not necessarily inside the settlement's start/end window. Do not assume otherwise (UNVERIFIED).
- Not verified for any marketplace beyond US, UK, DE as described in 13.

### 2.5 Currency and numbers

- One `currency` column. It is filled on the summary row (B: 11, 13). Whether it is repeated on every detail row is not stated by Amazon. Source 14 says there is no exchange-rate column; no FX is in the file.
- Amounts are locale formatted (A). Decimal comma is documented for EU with `95,00`. Thousands separators, JPY zero decimals, and Indian digit grouping: not documented. UNVERIFIED.
- Multi-currency: a single settlement report is one currency by structure (one `currency` on the summary row). A file whose rows disagree with the summary currency is internally inconsistent (section 7).

## 3. Fee Preview (A, source 4)

`GET_FBA_ESTIMATED_FBA_FEES_TXT_DATA`, tab-delimited. Column groups:

| Group | Columns |
|---|---|
| all stores | sku, fnsku, asin, amazon-store, product-name, product-group, brand, fulfilled-by, your-price, sales-price, longest-side, median-side, shortest-side, length-and-girth, unit-of-dimension, item-package-weight, unit-of-weight, currency, estimated-fee-total, estimated-referral-fee-per-unit |
| US only | product-size-tier, estimated-future-order-handling-fee-per-order, expected-future-fulfillment-fee-per-unit |
| US and UK | estimated-order-handling-fee-per-order |
| US and CA | estimated-variable-closing-fee, expected-fulfillment-fee-per-unit |
| US and MX | estimated-future-fee, estimated-future-pick-pack-fee-per-unit, estimated-future-weight-handling-fee-per-unit |
| MX | estimated-pick-pack-fee-per-unit, estimated-weight-handling-fee-per-unit |
| BR, IN, TR, SA, AE, EG, SG | estimated-fixed-closing-fee |
| EU | has-local-inventory, product-size-weight-band, expected-domestic-fulfilment-fee-per-unit, expected-efn-fulfilment-fee-per-unit-uk, -de, -fr, -it, -es, -se |

(The module's `availabilityNote` carries the store group per column.)

Units: `unit-of-dimension` and `unit-of-weight` are columns, so units are per row, not per file. Names say per-unit except `estimated-order-handling-fee-per-order`; `estimated-fee-total` is a total whose per-unit-ness is not stated (UNVERIFIED). No file date is in the report (B: 16). No referral percentage column; only `estimated-referral-fee-per-unit` and `your-price`.

Conflicts with third parties (B, 16): Trellis lists 31 columns with underscore names (`your_price`, `amazon_store`) and says rows cover the whole region regardless of `marketplaceIds`, and that only a US-requested file has all columns. Amazon's page uses hyphens. Source 17 (2021) says EU files give fees for all EU countries with no country column; Amazon now lists `amazon-store`. The module normalises hyphens, underscores and spaces for detection, so both spellings are recognised, but the underscore version is unverified.

`GET_REFERRAL_FEE_PREVIEW_REPORT` (A, source 6): `seller-sku, asin, item-name, price, estimated-referral-fee-per-item`. Note `per-item`, and `seller-sku` rather than `sku`.

## 4. Other reports: the fee-relevant facts

All column lists are in the module (grade A). Per-report notes (A unless marked):

- **Reimbursements**: `approval-date, reimbursement-id, case-id, amazon-order-id, reason, sku, fnsku, asin, product-name, condition, currency-unit, amount-per-unit, amount-total, quantity-reimbursed-cash, quantity-reimbursed-inventory, quantity-reimbursed-total, original-reimbursement-id, original-reimbursement-type`. Per-unit and total are separate columns; the currency column is `currency-unit`, not `currency`. Cash plus inventory quantities sum to total (naming only; unverified arithmetic).
- **Customer returns**: `return-date, order-id, sku, asin, fnsku, product-name, quantity, fulfillment-center-id, detailed-disposition, reason, status, license-plate-number, customer-comments`. No money columns. `order-id` here, `amazon-order-id` in other reports: same concept by name only (UNVERIFIED that the values are identical).
- **Customer shipment sales**: has `item-price-per-unit` and `quantity`: a per-unit price. The Amazon Fulfilled Shipments and orders reports use `item-price` with `quantity-shipped` or `quantity`: whether `item-price` is a line total or per unit is **not stated** (UNVERIFIED). Do not multiply or divide.
- **Storage fees**: `month_of_charge` (underscore names in this report, Amazon page), `estimated_monthly_storage_fee`, `currency`, ASIN-grain (`asin`, `fnsku`, no `sku`). Cannot be joined to settlement SKUs without a link table.
- **LTSF**: `snapshot-date, sku, fnsku, asin, ..., currency, volume-unit, country, qty-charged, amount-charged, surcharge-age-tier, rate-surcharge`.
- **Overage**: `charged_date, country_code, storage_type, charge_rate, storage_usage_volume, storage_limit_volume, overage_volume, volume_unit, charged_fee_amount, currency_code`. No SKU.
- **Removal order detail**: `removal-fee`, `currency`, SKU grain. **Inbound performance**: `fee-total`, `currency`.
- **Promotions**: `item-promotion-discount`, `item-promotion-id`, `promotion-rule-value`, NA only. Settlement has `promotion-id`; whether the two ID spaces are identical is UNVERIFIED.
- **Tax**: Sales Tax report (US, TSV, "cannot be requested or scheduled", generated from the Tax Document Library) has `Order_ID, Tax_Calculated_Date (UTC), Posted_Date, ASIN, SKU, Quantity, Currency, Display_Price, Total_Tax, Tax_Amount, ...`; the VAT Calculation report (`SC_VAT_TAX_REPORT`) is **comma-separated** with space-containing headers such as `OUR_PRICE Tax Inclusive Selling Price`; VAT Transactions is tab with `qty` and many `_vat_excl/_vat_incl` amount columns. Seller tax regimes differ by store (Amazon page lists store availability). Tax-inclusive vs exclusive columns are separate, never mix.
- **Customised reports** (8): sellers can customise listings, unshipped, and flat-file order reports per marketplace, so their column sets can be a subset or reordered.

## 5. Encoding, delimiters and structure quirks

Amazon (A, source 8, "Handle Content Encoding"):

- The `getReportDocument` response does not carry the character encoding. Encoding comes from the `charset` in the download's Content-Type. "Most reports are UTF-8, but some report types use Windows-1252, some (JP) use Shift-JIS/Windows-31J, and some UTF-8 reports begin with a BOM (Inventory reports)." If no charset, decode defensively: UTF-8 first, fall back to Windows-1252, strip a leading `EF BB BF`. "Encoding can differ by marketplace and can change over time."
- Amazon's download sample (9) throws if the Content-Type has no charset.
- Compression: GZIP optionally (8). Seller-Central downloads are already decompressed.
- Document formats: TSV for most flat files; CSV for some tax reports (8, 7).

A user who has a downloaded file has no Content-Type header. The browser therefore cannot know the charset; it must decide from the bytes (BOM, null pattern, UTF-8 validity) and report what it chose.

Third party (B): JP listings garbled (18); JP ledger detail is ISO-8859-1/windows-31j (19). Both are SP-API downloads, not necessarily Seller Central downloads. A user who opens and re-saves a file in Excel can change it to UTF-16 or ANSI (14 says do not re-save; Microsoft documents that Excel misreads UTF-8 without BOM, https://support.microsoft.com/en-us/excel/opening-csv-utf-8-files-correctly-in-excel, A for Microsoft).

Not documented anywhere I could read: quoted fields in settlement files, trailing totals rows, repeated header lines mid-file, zero-quantity rows, delimiter changes by locale. I found **no** Amazon or credible third-party statement for any of these in the settlement or Fee Preview reports. The module records no quirk for them. The auditor must still handle them defensively (section 7), because real-world files that were opened and re-saved can contain them, but that is a defensive rule, not a documented Amazon behaviour.

Excel damage to identifiers (B, https://csvundo.com/guides/amazon-flat-file-upload-errors, Excel drops leading zeros and rewrites long codes into scientific notation): relevant to SKUs like `00123` or `1E5`.

## 6. SKU, ASIN, FNSKU: how reports link

What each report carries (A, column lists):

| Report | seller SKU | FNSKU | ASIN | Marketplace/store |
|---|---|---|---|---|
| Settlement V2 | `sku` | no | **no** | `marketplace-name` |
| Fee Preview | `sku` | `fnsku` | `asin` | `amazon-store` |
| Referral Fee Preview | `seller-sku` | no | `asin` | no |
| Listings (all/active/inactive) | `seller-sku` | no | `asin1`, `asin2`, `asin3` | no |
| FBA Manage Inventory | `sku` | `fnsku` | `asin` | `store` |
| AFN Inventory | `seller-sku` | `fulfillment-channel-sku` | `asin` | no (by-country variant has `country`) |
| Reimbursements, Returns, LTSF | `sku` | `fnsku` | `asin` | no (LTSF has `country`) |
| Storage fees | no | `fnsku` | `asin` | `country_code` |
| Overage fees | no | no | no | `country_code` |
| Ledger | `MSKU` | `FNSKU` | `ASIN` | `Country`, `Store` |
| Shipments sales | `sku` | `fnsku` | `asin` | no |
| All orders | `sku` | no | `asin` | `sales-channel` |
| Tax reports | `SKU` | no | `ASIN` | `Marketplace` / store |

Findings:

1. A settlement row has a SKU but **no ASIN**. Any ASIN-keyed report (storage fees, overage) cannot be joined to settlement rows without a seller-SKU to ASIN link table from another report.
2. The same SKU can be listed in several stores and appear once per store in the Fee Preview (B, 16: "the same SKU listed in two stores is two rows"). Several SKUs can share one ASIN (B, 16). A SKU-only join is unsafe when the file holds more than one store. The current engine already holds this case (P2-1).
3. `marketplace-name` in the settlement file is free text whose values we did not find on the pages we read. `amazon-store` in Fee Preview values were also not found. The two cannot be assumed to share a vocabulary. UNVERIFIED. A mapping table is needed and must be seller-confirmed.
4. `sku` and `seller-sku` and `MSKU` all mean the merchant SKU by name (UNVERIFIED that bytes are identical across reports, including case, whitespace and non-ASCII normalisation).

**Safe join key** (recommendation, not an Amazon fact): `(marketplace slot, sku)` with byte-exact string equality after only a leading/trailing whitespace trim and BOM removal. No case folding, no Unicode normalisation, no ASIN-only joins. A match is accepted only when exactly one candidate row exists on the preview side for that key. If the SKU exists in several stores, require the seller to choose which store the settlement belongs to. If the SKU has a decoding replacement character (U+FFFD), a leading-zero-loss pattern, or scientific-notation shape, mark the join unreliable and hold the check.

## 7. Contradictory and missing data: what the auditor must do

Actions: **refuse** (no audit, say why), **hold** (the affected check or SKU does not run, shown in "not checked"), **warn** (check runs, caveat shown, figure not claimable until a human decides), **ignore-safe** (proven harmless, count it).

| # | Case | Basis | Action |
|---|---|---|---|
| 1 | XML, or V1 flat file (has price-type / item-related-fee-* columns, no amount columns) | A: removed 2026-11-11 | refuse with migration message |
| 2 | Header matches no known signature, or several | design, see detection | refuse (none) or hold for the seller to pick the slot (several) |
| 3 | Required columns missing (`amount-type`, `amount-description`, `amount`) | operational | refuse |
| 4 | Unknown extra columns | A (8): schemas evolve | warn, list the names, continue |
| 5 | Duplicate column names in the header | defensive | refuse for that file (cannot know which column is meant) |
| 6 | Encoding: BOM UTF-16, nulls | A (8) | decode by BOM; report encoding used |
| 7 | Bytes invalid as UTF-8 | A (8): fallback Windows-1252 | do not guess silently: decode as Windows-1252 only if the seller confirms, else hold SKU matching and warn on every non-ASCII SKU |
| 8 | Replacement characters in SKU or description cells | defensive | hold joins on those SKUs |
| 9 | Delimiter is not tab (comma or semicolon) | defensive | refuse with message to use the original download; do not split on comma |
| 10 | Quoted fields containing tab or newline | defensive | refuse or parse with a quote-aware reader; the current line-splitter cannot (section 8) |
| 11 | Summary row total does not equal the sum of detail rows | B (11, 12, 13) | warn as unreliable file; no claimable money from that settlement |
| 12 | More than one summary row for one settlement-id with different totals | defensive | hold that settlement |
| 13 | Same settlement-id in two files, or whole file uploaded twice | defensive | refuse the duplicate file, count rows once |
| 14 | Summary currency differs from a detail row currency, or more than one currency in one settlement | A: one currency column, no FX | hold that settlement; never convert or sum |
| 15 | Settlement and Fee Preview in different currencies | defensive | hold D3/D4 for those SKUs |
| 16 | Amount cell unreadable under the file's number convention (e.g. `12,50` read as dot convention) | A (2): local format | refuse the file if any amount is unreadable, or count and make the settlement unreliable; never drop silently |
| 17 | Mixed decimal conventions within one file | defensive | hold the file; do not guess per row |
| 18 | Amount-less row that is not the summary row | defensive | warn (listed) |
| 19 | Date cell unreadable or ambiguous (`03/04/2024`) | defensive | row stays, no date, hold date-dependent checks for it; count |
| 20 | Date outside the settlement start/end window | B (20): UTC vs PDT/PST boundaries | warn only if beyond a day on either side; else ignore-safe |
| 21 | Fee row has no quantity, and no sibling Principal row | A: quantity per fee row not documented | hold per-unit check for that row; count |
| 22 | Fee row quantity differs from its sibling Principal row quantity for the same order item | defensive | hold that item's per-unit figure |
| 23 | Zero or negative quantity, or quantity absent where fee is per unit | defensive | hold per-unit for that row |
| 24 | SKU empty on an order-level fee row | B (11): account-level rows have none | not an error for account-level; for item fee rows hold SKU checks |
| 25 | Same SKU in the Fee Preview with different store, currency or dimensions | B (16) | hold (already done as P2-1) |
| 26 | Fee Preview unit columns missing or not a known unit | A: units are columns | hold D3/D9 for the row; never assume a default unit |
| 27 | Fee Preview `estimated-fee-total` vs per-unit fees disagree | UNVERIFIED relationship | no check built on it |
| 28 | `amount-description` value not in the dictionary | A (8): new values appear | list as unclassified; never pattern-match to a fee class beyond an explicit sourced rule |
| 29 | Same description under two amount-types with different meaning | B (14) | classify on the pair |
| 30 | Refund rows: `Commission` positive, `RefundCommission` negative | B (12) | no sign inference from the word "fee" |
| 31 | File is truncated (last line shorter than header) | defensive | ignore the cut line, mark file unreliable |
| 32 | Blank lines, trailing blank line | defensive | ignore-safe, keep physical line numbers |
| 33 | Customised report with columns removed | A (8) | refuse if required columns are missing, else warn |
| 34 | Several reports in identical column layout (Fulfilled Shipments General/Invoicing/Tax; All Orders by date/by update) | A: identical lists | hold report-type claim; they can be used as "shipments", not as a specific variant |
| 35 | Hostile text in SKU or description cells | design | render as text only |

## 8. The three highest-risk parsing assumptions in the current code

Checked in `sfa/src/parse.js`, `dictionary.js`, `engine.js` at 0d12bfc. Items 1 and 2 were run against the code with a synthetic file.

1. **Dotted EU dates with a time and `UTC` suffix are rejected, and the fallback silently loses the time.** `parseDate` accepts `YYYY-MM-DD hh:mm:ss UTC`, but its dotted pattern `^(\d{1,2})\.(\d{1,2})\.(\d{4})(?: hh:mm(:ss)?)?$` has no `UTC` suffix. Run result: `25.10.2024 14:28:39 UTC` returns `bad:true`; `25/10/2024 14:28:39 UTC` also `bad:true`. The settlement parser then falls back to `posted-date` (day only). No `badDate` is counted because the fallback succeeded, so the report shows nothing. The time component is lost, so within-day ordering becomes an arbitrary sort and D1 step detection on a same-day boundary can be wrong. This format is B-sourced (13, one source) but it is the only documented EU example. Fix in ingest: accept an optional ` UTC`, keep seconds, and count "time unreadable, day used" in stats.
2. **Fee lines are classified by `amount-description` alone, and `FBA*` is treated as an FBA fee by prefix.** `classify()` ignores `amount-type`, and `/^fba/` marks any description starting with FBA (for example `FBACustomerReturnPerUnitFee` or `FBAInboundTransportationFee`, both B-sourced as other-transaction values in 14; checked by running `classify`: both return `fba_fee`) as `fba_fee`. `FBAPerOrderFulfillmentFee` can sit under both ItemFees and Shipment-Fees (14). Credits and non-sale fees can enter per-unit series. Combined with the per-unit step detector (`/perunit/` regex on the description) a returns fee or a reimbursement-like description can enter D1/D4. Also `Principal` is hard-coded as the quantity source in `engine.js` (`x.desc === 'Principal'`), regardless of amount-type (`Promotion`/`Principal` rows carry the same description). Fix: key on the (amount-type, amount-description) pair, sourced; unknown pairs are unclassified.
3. **Quantity and unit semantics are assumed, not documented, and encoding failure is soft.** (a) Per-unit fee = `amount / qty` with qty taken from the fee row or the sibling `Principal` row. Amazon does not state that fee rows carry a quantity or that a fee amount is a line total. (b) `decodeBytes` only knows BOMs and UTF-8. Amazon says some reports are Windows-1252 or Shift-JIS and the document carries no charset. A Windows-1252 file decodes with U+FFFD replacement characters; the parser counts them and prints a note but still runs, so SKUs with accents silently fail to match the Fee Preview (the SKU key is the raw string). (c) The line-splitter does `text.split(/\r\n|\n|\r/)` then `split('\t')`: no quote handling at all, so a quoted cell containing a tab shifts every later column on that row (amounts read from the wrong column), and one containing a newline splits a record in two.

Also noted, lower risk: `detectConvention` defaults to `dot` when no row has a decimal fraction, `parseFeePreview` does not normalise `_` headers and has no per-row marketplace match with the settlement, and `parseFeePreview` trusts `your-price` and fee columns with the file's first-seen convention only.

## 9. Not verified from any source (explicit list)

Everything here is `verified:false` or absent in the module.

- Data types, nullability, required vs optional for every column of every report.
- Value sets for `transaction-type`, `amount-type`, `amount-description`, and `marketplace-name`, `amazon-store`, `fulfillment-id` (AFN/MFN seen in B only).
- Sign convention of any amount column (B only for settlement).
- Whether settlement fee rows carry `quantity-purchased`, and whether fee `amount` is a line total or per unit (when quantity above 1).
- Settlement date and datetime formats per marketplace (B: 13 for US, UK/EU), timezone of `posted-date` and `deposit-date`, timezone of `posted-date-time` (B: UTC).
- Whether `currency` is repeated on every detail row; thousands separators; JPY/zero-decimal formats; Indian grouping.
- Whether the summary row is always first, whether one file ever contains several settlements.
- Encoding of Seller Central downloads (as opposed to SP-API downloads) per marketplace; whether Seller Central downloads carry a BOM.
- Quoted fields, trailing totals rows, repeated header rows, delimiter changes in settlement or Fee Preview: no source.
- Zero-quantity rows: no source.
- Non-ASCII SKUs: only the generic encoding warnings in source 8; no source on SKU normalisation or case rules.
- Fee Preview: underscore vs hyphen headers; whether rows span several stores per file; per-unit-ness of `estimated-fee-total`; 31 vs 41 columns.
- Date Range (Transaction) CSV report columns.
- Whether the same order-id/sku/promotion-id values are identical across reports.
- Column sets for reports that differ by marketplace beyond what the Amazon pages list; the pages are the only source of store availability.
- The Seller Central help articles for reimbursements, storage fees, returns (the fetch returned no article text).
