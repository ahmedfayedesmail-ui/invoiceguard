// Machine-readable Amazon report schemas for Settlement Fee Auditor v2.
// GENERATED from fetched Amazon documentation, then hand-curated. Date accessed: 2026-11-29.
// RULES: column NAMES are sourced from the Amazon page in each entry's provenance. The pages we read (listed in provenance) gave no data types, no nullability,
// no required/optional split, no sign convention and no value enumerations for settlement rows. The Seller Central help pages could not be read, so whether Amazon states them elsewhere is UNKNOWN.
// Every type/unit/nullable value here is therefore marked verified:false (typeVerified / unitVerified false, nullable 'unverified'). Never treat them as Amazon facts.
// A column Amazon did not list is NOT in this file. A header column not listed here is "unknown" and must be surfaced, never dropped.
// Detection is on the header row only; reports with identical column lists (see alsoReportTypes) cannot be told apart by header.
export const SCHEMAS_ACCESSED = '2026-11-29';
export const REPORT_SCHEMAS = [
 {
  "id": "settlement_v2",
  "reportType": "GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2",
  "label": "Settlement report, Flat File V2",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "rowModel": "one row per amount, plus a summary row",
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Column names, tab-delimited, Seller Central sellers only, cannot be requested or scheduled, local number formats (95,00 for EU)."
   },
   {
    "url": "https://developer-docs.amazon.com/sp-api/changelog/update-removal-of-xml-settlement-report-and-flat-file-settlement-report-date-changed-to-november-11-2026",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "V1 and XML removed 2026-11-11, all marketplaces; V1 to V2 field mapping."
   }
  ],
  "requiredColumns": [
   "amount-type",
   "amount-description",
   "amount",
   "transaction-type",
   "order-id"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published; Amazon publishes no required/optional split)",
  "columns": [
   {
    "name": "settlement-id",
    "key": "settlement-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "settlement-start-date",
    "key": "settlement-start-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "settlement-end-date",
    "key": "settlement-end-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "deposit-date",
    "key": "deposit-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total-amount",
    "key": "total-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "settlement-total",
    "appearsOn": "summary row (third-party: first data row)",
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "transaction-type",
    "key": "transaction-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-id",
    "key": "order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "merchant-order-id",
    "key": "merchant-order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "adjustment-id",
    "key": "adjustment-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipment-id",
    "key": "shipment-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "marketplace-name",
    "key": "marketplace-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "amount-type",
    "key": "amount-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "amount-description",
    "key": "amount-description",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "amount",
    "key": "amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified-line-amount",
    "signConvention": "unverified-by-amazon; third-party sources: revenue positive, fees/refunds/promotions negative",
    "numberFormat": "locale-dependent, Amazon page example 95,00 for EU",
    "nullable": "unverified"
   },
   {
    "name": "fulfillment-id",
    "key": "fulfillment-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "posted-date",
    "key": "posted-date",
    "type": "date",
    "typeVerified": false,
    "formatVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "posted-date-time",
    "key": "posted-date-time",
    "type": "date",
    "typeVerified": false,
    "timezoneClaim": "UTC (stated by Amazon changelog-adjacent third party only; Amazon page lists the column without format)",
    "formatVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-item-code",
    "key": "order-item-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "merchant-order-item-id",
    "key": "merchant-order-item-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "merchant-adjustment-item-id",
    "key": "merchant-adjustment-item-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-purchased",
    "key": "quantity-purchased",
    "type": "integer",
    "typeVerified": false,
    "note": "Whether fee rows carry a quantity is not stated on the pages we read (whether Amazon states it elsewhere is unknown); third-party sources say blank on fee rows that are not per unit.",
    "nullable": "unverified"
   },
   {
    "name": "promotion-id",
    "key": "promotion-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "settlement-id",
    "amount-type",
    "amount-description",
    "amount"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "order-id",
   "order-item-code",
   "sku",
   "shipment-id",
   "adjustment-id",
   "merchant-adjustment-item-id"
  ],
  "valueEnumerations": "NOT FOUND: the Amazon pages we read (the SP-API report-type page and docs) list no values for transaction-type, amount-type, amount-description. The Seller Central help pages could not be read, so whether Amazon lists them elsewhere is UNKNOWN; this is an absence in what we read, not a verified absence. Third-party observed values are in docs/research/amazon-report-formats.md section 4 and are labelled secondary."
 },
 {
  "id": "settlement_v1_flat",
  "reportType": "GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE",
  "label": "Settlement report, Flat File (V1, deprecated)",
  "status": "removed-2026-11-11",
  "relevance": "refuse",
  "format": "tab-delimited",
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Marked deprecated on the page."
   },
   {
    "url": "https://developer-docs.amazon.com/sp-api/changelog/update-removal-of-xml-settlement-report-and-flat-file-settlement-report-date-changed-to-november-11-2026",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Removal 2026-11-11."
   },
   {
    "url": "https://www.skusum.com/amazon-settlement-report-explained.html",
    "accessed": "2026-11-29",
    "publisher": "SkuSum (third party)",
    "note": "V1 column pairs. Amazon page lists no V1 attributes."
   }
  ],
  "columns": [
   {
    "name": "price-type",
    "key": "price-type",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "price-amount",
    "key": "price-amount",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "item-related-fee-type",
    "key": "item-related-fee-type",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "item-related-fee-amount",
    "key": "item-related-fee-amount",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "shipment-fee-type",
    "key": "shipment-fee-type",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "shipment-fee-amount",
    "key": "shipment-fee-amount",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "order-fee-type",
    "key": "order-fee-type",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "order-fee-amount",
    "key": "order-fee-amount",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "promotion-type",
    "key": "promotion-type",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "promotion-amount",
    "key": "promotion-amount",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "direct-payment-type",
    "key": "direct-payment-type",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "direct-payment-amount",
    "key": "direct-payment-amount",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "other-fee-reason-description",
    "key": "other-fee-reason-description",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "other-fee-amount",
    "key": "other-fee-amount",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "misc-fee-amount",
    "key": "misc-fee-amount",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   },
   {
    "name": "other-amount",
    "key": "other-amount",
    "type": "unverified",
    "typeVerified": false,
    "nullable": "unverified",
    "secondarySource": true
   }
  ],
  "requiredColumns": [],
  "detect": {
   "all": [
    "settlement-id"
   ],
   "any": [
    "price-type",
    "item-related-fee-type",
    "item-related-fee-amount",
    "price-amount",
    "order-fee-type",
    "shipment-fee-type",
    "other-fee-amount",
    "misc-fee-amount"
   ],
   "none": [
    "amount-type",
    "amount-description"
   ]
  },
  "joinKeys": [],
  "action": "refuse with migration message"
 },
 {
  "id": "settlement_xml",
  "reportType": "GET_V2_SETTLEMENT_REPORT_DATA_XML",
  "label": "Settlement report, XML (removed)",
  "status": "removed-2026-11-11",
  "relevance": "refuse",
  "format": "xml",
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Deprecated. No XML replacement (changelog)."
   }
  ],
  "columns": [],
  "requiredColumns": [],
  "detect": null,
  "detectByContent": "first non-space character is \"<\"",
  "joinKeys": [],
  "action": "refuse"
 },
 {
  "id": "date_range_transactions",
  "reportType": "GET_DATE_RANGE_FINANCIAL_TRANSACTION_DATA",
  "label": "Date Range (Transaction) report, Seller Central CSV",
  "status": "not-in-sp-api-report-list",
  "relevance": "unsupported-unverified",
  "format": "csv (unverified)",
  "provenance": [
   {
    "url": "https://github.com/amzn/selling-partner-api-models/issues/2036",
    "accessed": "2026-11-29",
    "publisher": "GitHub issue (third party)",
    "note": "Report exists in Seller Central UI, is not a requestable SP-API report. Column set NOT verified from an Amazon source."
   }
  ],
  "columns": [],
  "requiredColumns": [],
  "detect": null,
  "joinKeys": [],
  "action": "refuse by name if detectable; never guess columns"
 },
 {
  "id": "fba_fee_preview",
  "reportType": "GET_FBA_ESTIMATED_FBA_FEES_TXT_DATA",
  "label": "FBA Fee Preview",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "rowModel": "one row per SKU per store (third-party: region-wide regardless of marketplaceIds)",
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Attribute list by store group; updated at least every 72 h; once per day per seller."
   },
   {
    "url": "https://gotrellis.com/resources/reports/amazon-fba-fee-preview-report",
    "accessed": "2026-11-29",
    "publisher": "Trellis (third party)",
    "note": "Claims region-wide rows and 31 columns with underscore names. Conflicts with Amazon page naming; unverified."
   }
  ],
  "requiredColumns": [
   "sku"
  ],
  "requiredBasis": "sfa-operational; fee columns are store-dependent so none can be required globally",
  "columns": [
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "amazon-store",
    "key": "amazon-store",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "product-name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "product-group",
    "key": "product-group",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "brand",
    "key": "brand",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "fulfilled-by",
    "key": "fulfilled-by",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "your-price",
    "key": "your-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "sales-price",
    "key": "sales-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "longest-side",
    "key": "longest-side",
    "type": "decimal",
    "typeVerified": false,
    "unit": "dimension",
    "unitFrom": "unit-of-dimension",
    "unitVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "median-side",
    "key": "median-side",
    "type": "decimal",
    "typeVerified": false,
    "unit": "dimension",
    "unitFrom": "unit-of-dimension",
    "unitVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "shortest-side",
    "key": "shortest-side",
    "type": "decimal",
    "typeVerified": false,
    "unit": "dimension",
    "unitFrom": "unit-of-dimension",
    "unitVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "length-and-girth",
    "key": "length-and-girth",
    "type": "decimal",
    "typeVerified": false,
    "unit": "dimension",
    "unitFrom": "unit-of-dimension",
    "unitVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "unit-of-dimension",
    "key": "unit-of-dimension",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "item-package-weight",
    "key": "item-package-weight",
    "type": "decimal",
    "typeVerified": false,
    "unit": "weight",
    "unitFrom": "unit-of-weight",
    "unitVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "unit-of-weight",
    "key": "unit-of-weight",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "estimated-fee-total",
    "key": "estimated-fee-total",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "total-per-unit-unverified",
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "estimated-referral-fee-per-unit",
    "key": "estimated-referral-fee-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "All Amazon stores",
    "nullable": "unverified"
   },
   {
    "name": "product-size-tier",
    "key": "product-size-tier",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "US store only",
    "nullable": "unverified"
   },
   {
    "name": "estimated-future-order-handling-fee-per-order",
    "key": "estimated-future-order-handling-fee-per-order",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-order",
    "availabilityNote": "US store only",
    "nullable": "unverified"
   },
   {
    "name": "expected-future-fulfillment-fee-per-unit",
    "key": "expected-future-fulfillment-fee-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "US store only",
    "nullable": "unverified"
   },
   {
    "name": "estimated-order-handling-fee-per-order",
    "key": "estimated-order-handling-fee-per-order",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-order",
    "availabilityNote": "US and UK stores",
    "nullable": "unverified"
   },
   {
    "name": "estimated-variable-closing-fee",
    "key": "estimated-variable-closing-fee",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "availabilityNote": "US and Canada stores",
    "nullable": "unverified"
   },
   {
    "name": "expected-fulfillment-fee-per-unit",
    "key": "expected-fulfillment-fee-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "US and Canada stores",
    "nullable": "unverified"
   },
   {
    "name": "estimated-future-fee",
    "key": "estimated-future-fee",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "availabilityNote": "US and Mexico stores",
    "nullable": "unverified"
   },
   {
    "name": "estimated-future-pick-pack-fee-per-unit",
    "key": "estimated-future-pick-pack-fee-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "US and Mexico stores",
    "nullable": "unverified"
   },
   {
    "name": "estimated-future-weight-handling-fee-per-unit",
    "key": "estimated-future-weight-handling-fee-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "US and Mexico stores",
    "nullable": "unverified"
   },
   {
    "name": "estimated-pick-pack-fee-per-unit",
    "key": "estimated-pick-pack-fee-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "Mexico store",
    "nullable": "unverified"
   },
   {
    "name": "estimated-weight-handling-fee-per-unit",
    "key": "estimated-weight-handling-fee-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "Mexico store",
    "nullable": "unverified"
   },
   {
    "name": "estimated-fixed-closing-fee",
    "key": "estimated-fixed-closing-fee",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "availabilityNote": "Brazil, India, Turkey, Saudi Arabia, United Arab Emirates, Egypt, and Singapore stores",
    "nullable": "unverified"
   },
   {
    "name": "has-local-inventory",
    "key": "has-local-inventory",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "EU stores",
    "nullable": "unverified"
   },
   {
    "name": "product-size-weight-band",
    "key": "product-size-weight-band",
    "type": "decimal",
    "typeVerified": false,
    "availabilityNote": "EU stores",
    "nullable": "unverified"
   },
   {
    "name": "expected-domestic-fulfilment-fee-per-unit",
    "key": "expected-domestic-fulfilment-fee-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "EU stores",
    "nullable": "unverified"
   },
   {
    "name": "expected-efn-fulfilment-fee-per-unit-uk",
    "key": "expected-efn-fulfilment-fee-per-unit-uk",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "EU stores",
    "nullable": "unverified"
   },
   {
    "name": "expected-efn-fulfilment-fee-per-unit-de",
    "key": "expected-efn-fulfilment-fee-per-unit-de",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "EU stores",
    "nullable": "unverified"
   },
   {
    "name": "expected-efn-fulfilment-fee-per-unit-fr",
    "key": "expected-efn-fulfilment-fee-per-unit-fr",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "EU stores",
    "nullable": "unverified"
   },
   {
    "name": "expected-efn-fulfilment-fee-per-unit-it",
    "key": "expected-efn-fulfilment-fee-per-unit-it",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "EU stores",
    "nullable": "unverified"
   },
   {
    "name": "expected-efn-fulfilment-fee-per-unit-es",
    "key": "expected-efn-fulfilment-fee-per-unit-es",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "EU stores",
    "nullable": "unverified"
   },
   {
    "name": "expected-efn-fulfilment-fee-per-unit-se",
    "key": "expected-efn-fulfilment-fee-per-unit-se",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "availabilityNote": "EU stores",
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "sku",
    "fnsku",
    "asin",
    "estimated-fee-total"
   ],
   "any": [],
   "none": [
    "settlement-id"
   ]
  },
  "joinKeys": [
   "sku",
   "asin",
   "fnsku",
   "amazon-store"
  ],
  "storeDependentGroups": [
   "US",
   "UK",
   "CA",
   "MX",
   "EU",
   "BR/IN/TR/SA/AE/EG/SG"
  ]
 },
 {
  "id": "referral_fee_preview",
  "reportType": "GET_REFERRAL_FEE_PREVIEW_REPORT",
  "alsoReportTypes": [],
  "label": "Referral Fee Preview",
  "status": "current",
  "relevance": "core-adjacent",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-inventory",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": ""
   }
  ],
  "requiredColumns": [
   "seller-sku"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "seller-sku",
    "key": "seller-sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-name",
    "key": "item-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "price",
    "key": "price",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-referral-fee-per-item",
    "key": "estimated-referral-fee-per-item",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "seller-sku",
    "asin",
    "estimated-referral-fee-per-item"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "seller-sku",
   "asin"
  ]
 },
 {
  "id": "fba_reimbursements",
  "reportType": "GET_FBA_REIMBURSEMENTS_DATA",
  "alsoReportTypes": [],
  "label": "FBA Reimbursements",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "reimbursement-id",
   "amount-total"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "approval-date",
    "key": "approval-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "reimbursement-id",
    "key": "reimbursement-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "case-id",
    "key": "case-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "amazon-order-id",
    "key": "amazon-order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "reason",
    "key": "reason",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "condition",
    "key": "condition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "currency-unit",
    "key": "currency-unit",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "amount-per-unit",
    "key": "amount-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency-unit",
    "unitVerified": false,
    "basis": "per-unit",
    "nullable": "unverified"
   },
   {
    "name": "amount-total",
    "key": "amount-total",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency-unit",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "quantity-reimbursed-cash",
    "key": "quantity-reimbursed-cash",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-reimbursed-inventory",
    "key": "quantity-reimbursed-inventory",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-reimbursed-total",
    "key": "quantity-reimbursed-total",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "original-reimbursement-id",
    "key": "original-reimbursement-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "original-reimbursement-type",
    "key": "original-reimbursement-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "reimbursement-id",
    "amount-per-unit",
    "amount-total"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "sku",
   "fnsku",
   "asin",
   "amazon-order-id",
   "case-id",
   "reimbursement-id"
  ]
 },
 {
  "id": "fba_customer_returns",
  "reportType": "GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA",
  "alsoReportTypes": [],
  "label": "FBA Customer Returns",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "order-id",
   "sku",
   "quantity"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "return-date",
    "key": "return-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-id",
    "key": "order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity",
    "key": "quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fulfillment-center-id",
    "key": "fulfillment-center-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "detailed-disposition",
    "key": "detailed-disposition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "reason",
    "key": "reason",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "status",
    "key": "status",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "license-plate-number",
    "key": "license-plate-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "customer-comments",
    "key": "customer-comments",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "return-date",
    "detailed-disposition",
    "license-plate-number"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "order-id",
   "sku",
   "asin",
   "fnsku"
  ]
 },
 {
  "id": "fba_shipment_sales",
  "reportType": "GET_FBA_FULFILLMENT_CUSTOMER_SHIPMENT_SALES_DATA",
  "alsoReportTypes": [],
  "label": "FBA Customer Shipment Sales",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "amazon-order-id",
   "sku",
   "quantity",
   "item-price-per-unit"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "shipment-date",
    "key": "shipment-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fulfillment-center-id",
    "key": "fulfillment-center-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity",
    "key": "quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "amazon-order-id",
    "key": "amazon-order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-price-per-unit",
    "key": "item-price-per-unit",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "per-unit",
    "nullable": "unverified"
   },
   {
    "name": "shipping-price",
    "key": "shipping-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "gift-wrap-price",
    "key": "gift-wrap-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "ship-city",
    "key": "ship-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-state",
    "key": "ship-state",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-postal-code",
    "key": "ship-postal-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "points-granted",
    "key": "points-granted",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "(JP store only)",
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "shipment-date",
    "fnsku",
    "item-price-per-unit"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "amazon-order-id",
   "sku",
   "asin",
   "fnsku"
  ]
 },
 {
  "id": "fba_amazon_fulfilled_shipments",
  "reportType": "GET_AMAZON_FULFILLED_SHIPMENTS_DATA_GENERAL",
  "alsoReportTypes": [
   "GET_AMAZON_FULFILLED_SHIPMENTS_DATA_INVOICING",
   "GET_AMAZON_FULFILLED_SHIPMENTS_DATA_TAX"
  ],
  "label": "FBA Amazon Fulfilled Shipments (General; Invoicing and Tax variants share the same column list)",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": true,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "amazon-order-id",
   "sku",
   "quantity-shipped",
   "item-price"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "amazon-order-id",
    "key": "amazon-order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "merchant-order-id",
    "key": "merchant-order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipment-id",
    "key": "shipment-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipment-item-id",
    "key": "shipment-item-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "amazon-order-item-id",
    "key": "amazon-order-item-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "merchant-order-item-id",
    "key": "merchant-order-item-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "purchase-date",
    "key": "purchase-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "payments-date",
    "key": "payments-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipment-date",
    "key": "shipment-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "reporting-date",
    "key": "reporting-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "buyer-email",
    "key": "buyer-email",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "buyer-name",
    "key": "buyer-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "buyer-phone-number",
    "key": "buyer-phone-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-shipped",
    "key": "quantity-shipped",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-price",
    "key": "item-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "item-tax",
    "key": "item-tax",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "shipping-price",
    "key": "shipping-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "shipping-tax",
    "key": "shipping-tax",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "gift-wrap-price",
    "key": "gift-wrap-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "gift-wrap-tax",
    "key": "gift-wrap-tax",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "ship-service-level",
    "key": "ship-service-level",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "recipient-name",
    "key": "recipient-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-address-1",
    "key": "ship-address-1",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-address-2",
    "key": "ship-address-2",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-address-3",
    "key": "ship-address-3",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-city",
    "key": "ship-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-state",
    "key": "ship-state",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-postal-code",
    "key": "ship-postal-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-country",
    "key": "ship-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-phone-number",
    "key": "ship-phone-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "bill-address-1",
    "key": "bill-address-1",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "bill-address-2",
    "key": "bill-address-2",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "bill-address-3",
    "key": "bill-address-3",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "bill-city",
    "key": "bill-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "bill-state",
    "key": "bill-state",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "bill-postal-code",
    "key": "bill-postal-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "bill-country",
    "key": "bill-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-promotion-discount",
    "key": "item-promotion-discount",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-promotion-discount",
    "key": "ship-promotion-discount",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "carrier",
    "key": "carrier",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "tracking-number",
    "key": "tracking-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-arrival-date",
    "key": "estimated-arrival-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fulfillment-center-id",
    "key": "fulfillment-center-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fulfillment-channel",
    "key": "fulfillment-channel",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sales-channel",
    "key": "sales-channel",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "points-granted",
    "key": "points-granted",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "(JP store only)",
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "shipment-item-id",
    "quantity-shipped",
    "item-price"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "amazon-order-id",
   "amazon-order-item-id",
   "shipment-id",
   "shipment-item-id",
   "sku"
  ]
 },
 {
  "id": "all_orders_flat",
  "reportType": "GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL",
  "alsoReportTypes": [
   "GET_FLAT_FILE_ALL_ORDERS_DATA_BY_LAST_UPDATE_GENERAL"
  ],
  "label": "Flat File All Orders (by order date; by last update has the same columns minus cpf)",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: Sellers"
   }
  ],
  "requiredColumns": [
   "amazon-order-id",
   "sku",
   "quantity",
   "item-price"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "amazon-order-id",
    "key": "amazon-order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "merchant-order-id",
    "key": "merchant-order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "purchase-date",
    "key": "purchase-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "last-updated-date",
    "key": "last-updated-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-status",
    "key": "order-status",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-item-id",
    "key": "order-item-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fulfillment-channel",
    "key": "fulfillment-channel",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sales-channel",
    "key": "sales-channel",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-channel",
    "key": "order-channel",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-service-level",
    "key": "ship-service-level",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-status",
    "key": "item-status",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity",
    "key": "quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-price",
    "key": "item-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "item-tax",
    "key": "item-tax",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "shipping-price",
    "key": "shipping-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "shipping-tax",
    "key": "shipping-tax",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "gift-wrap-price",
    "key": "gift-wrap-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "gift-wrap-tax",
    "key": "gift-wrap-tax",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "item-promotion-discount",
    "key": "item-promotion-discount",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-promotion-discount",
    "key": "ship-promotion-discount",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-city",
    "key": "ship-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-state",
    "key": "ship-state",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-postal-code",
    "key": "ship-postal-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ship-country",
    "key": "ship-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "promotion-ids",
    "key": "promotion-ids",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "cpf",
    "key": "cpf",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "is-business-order",
    "key": "is-business-order",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "purchase-order-number",
    "key": "purchase-order-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "price-designation",
    "key": "price-designation",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "amazon-order-id",
    "order-item-id",
    "item-status",
    "quantity",
    "item-price"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "amazon-order-id",
   "order-item-id",
   "sku",
   "asin"
  ]
 },
 {
  "id": "fba_promotions",
  "reportType": "GET_FBA_FULFILLMENT_CUSTOMER_SHIPMENT_PROMOTION_DATA",
  "alsoReportTypes": [],
  "label": "FBA Promotions",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers; Amazon store availability: North America (NA)"
   }
  ],
  "requiredColumns": [
   "amazon-order-id",
   "item-promotion-discount"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "shipment-date",
    "key": "shipment-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-promotion-discount",
    "key": "item-promotion-discount",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-promotion-id",
    "key": "item-promotion-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "description",
    "key": "description",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "promotion-rule-value",
    "key": "promotion-rule-value",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "amazon-order-id",
    "key": "amazon-order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipment-id",
    "key": "shipment-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipment-item-id",
    "key": "shipment-item-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "item-promotion-id",
    "promotion-rule-value",
    "shipment-item-id"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "amazon-order-id",
   "shipment-id",
   "shipment-item-id"
  ]
 },
 {
  "id": "fba_storage_fees",
  "reportType": "GET_FBA_STORAGE_FEE_CHARGES_DATA",
  "alsoReportTypes": [],
  "label": "FBA Monthly Storage Fees",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "asin",
   "month-of-charge",
   "estimated-monthly-storage-fee",
   "currency"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product_name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fulfillment_center",
    "key": "fulfillment-center",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "country_code",
    "key": "country-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "longest_side",
    "key": "longest-side",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "median_side",
    "key": "median-side",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shortest_side",
    "key": "shortest-side",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "measurement_units",
    "key": "measurement-units",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "weight",
    "key": "weight",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "weight_units",
    "key": "weight-units",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item_volume",
    "key": "item-volume",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "volume_units",
    "key": "volume-units",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product_size_tier",
    "key": "product-size-tier",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "average_quantity_on_hand",
    "key": "average-quantity-on-hand",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "average_quantity_pending_removal",
    "key": "average-quantity-pending-removal",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated_total_item_volume",
    "key": "estimated-total-item-volume",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "month_of_charge",
    "key": "month-of-charge",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "storage_rate",
    "key": "storage-rate",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "storage_utilization_ratio",
    "key": "storage-utilization-ratio",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "storage_utilization_ratio_units",
    "key": "storage-utilization-ratio-units",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "base_rate",
    "key": "base-rate",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "utilization_surcharge_rate",
    "key": "utilization-surcharge-rate",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "avg_qty_for_sus",
    "key": "avg-qty-for-sus",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "est_vol_for_sus",
    "key": "est-vol-for-sus",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "est_base_msf",
    "key": "est-base-msf",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "est_sus",
    "key": "est-sus",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated_monthly_storage_fee",
    "key": "estimated-monthly-storage-fee",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "dangerous_goods_storage_type",
    "key": "dangerous-goods-storage-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "eligible_for_inventory_discount",
    "key": "eligible-for-inventory-discount",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "qualifies_for_inventory_discount",
    "key": "qualifies-for-inventory-discount",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total_incentive_fee_amount",
    "key": "total-incentive-fee-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "breakdown_incentive_fee_amount",
    "key": "breakdown-incentive-fee-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "average_quantity_customer_orders",
    "key": "average-quantity-customer-orders",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "month-of-charge",
    "estimated-monthly-storage-fee",
    "storage-rate"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "asin",
   "fnsku"
  ]
 },
 {
  "id": "fba_ltsf",
  "reportType": "GET_FBA_FULFILLMENT_LONGTERM_STORAGE_FEE_CHARGES_DATA",
  "alsoReportTypes": [],
  "label": "FBA Long-Term Storage Fee Charges",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": ""
   }
  ],
  "requiredColumns": [
   "sku",
   "qty-charged",
   "amount-charged",
   "currency"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "snapshot-date",
    "key": "snapshot-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "condition",
    "key": "condition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "per-unit-volume",
    "key": "per-unit-volume",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "volume-unit",
    "key": "volume-unit",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "country",
    "key": "country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "qty-charged",
    "key": "qty-charged",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "amount-charged",
    "key": "amount-charged",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "surcharge-age-tier",
    "key": "surcharge-age-tier",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "rate-surcharge",
    "key": "rate-surcharge",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "qty-charged",
    "amount-charged",
    "surcharge-age-tier"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "sku",
   "fnsku",
   "asin"
  ]
 },
 {
  "id": "fba_overage_fees",
  "reportType": "GET_FBA_OVERAGE_FEE_CHARGES_DATA",
  "alsoReportTypes": [],
  "label": "FBA Storage Overage Fees",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "charged-date",
   "charged-fee-amount",
   "currency-code"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "charged_date",
    "key": "charged-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "country_code",
    "key": "country-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "storage_type",
    "key": "storage-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "charge_rate",
    "key": "charge-rate",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "storage_usage_volume",
    "key": "storage-usage-volume",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "storage_limit_volume",
    "key": "storage-limit-volume",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "overage_volume",
    "key": "overage-volume",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "volume_unit",
    "key": "volume-unit",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "charged_fee_amount",
    "key": "charged-fee-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "currency_code",
    "key": "currency-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "overage-volume",
    "charged-fee-amount",
    "storage-type"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "country-code",
   "storage-type"
  ]
 },
 {
  "id": "fba_inventory_planning",
  "reportType": "GET_FBA_INVENTORY_PLANNING_DATA",
  "alsoReportTypes": [],
  "label": "FBA Manage Inventory Health (aged inventory surcharge estimates)",
  "status": "current",
  "relevance": "adjacent",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "sku",
   "asin",
   "snapshot-date"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "snapshot-date",
    "key": "snapshot-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "condition",
    "key": "condition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "available",
    "key": "available",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fc-transfer",
    "key": "fc-transfer",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "pending-removal-quantity",
    "key": "pending-removal-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-0-to-90-days",
    "key": "inv-age-0-to-90-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-91-to-180-days",
    "key": "inv-age-91-to-180-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-181-to-270-days",
    "key": "inv-age-181-to-270-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-271-to-365-days",
    "key": "inv-age-271-to-365-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "units-shipped-t7",
    "key": "units-shipped-t7",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "units-shipped-t30",
    "key": "units-shipped-t30",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "units-shipped-t60",
    "key": "units-shipped-t60",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "units-shipped-t90",
    "key": "units-shipped-t90",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "alert",
    "key": "alert",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "your-price",
    "key": "your-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "sales-price",
    "key": "sales-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "lowest-price-new-plus-shipping",
    "key": "lowest-price-new-plus-shipping",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "lowest-price-used",
    "key": "lowest-price-used",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "recommended-action",
    "key": "recommended-action",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "DEPRECATED healthy-inventory-level",
    "key": "deprecated-healthy-inventory-level",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "recommended-sales-price",
    "key": "recommended-sales-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "recommended-sale-duration-days",
    "key": "recommended-sale-duration-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "recommended-removal-quantity",
    "key": "recommended-removal-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-cost-savings-of-recommended-actions",
    "key": "estimated-cost-savings-of-recommended-actions",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "sell-through",
    "key": "sell-through",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-volume",
    "key": "item-volume",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "volume-unit-measurement",
    "key": "volume-unit-measurement",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "storage-type",
    "key": "storage-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "storage-volume",
    "key": "storage-volume",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "marketplace",
    "key": "marketplace",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-group",
    "key": "product-group",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sales-rank",
    "key": "sales-rank",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "days-of-supply",
    "key": "days-of-supply",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-excess-quantity",
    "key": "estimated-excess-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "weeks-of-cover-t30",
    "key": "weeks-of-cover-t30",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "weeks-of-cover-t90",
    "key": "weeks-of-cover-t90",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "featuredoffer-price",
    "key": "featuredoffer-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "sales-shipped-last-7-days",
    "key": "sales-shipped-last-7-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sales-shipped-last-30-days",
    "key": "sales-shipped-last-30-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sales-shipped-last-60-days",
    "key": "sales-shipped-last-60-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sales-shipped-last-90-days",
    "key": "sales-shipped-last-90-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-0-to-30-days",
    "key": "inv-age-0-to-30-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-31-to-60-days",
    "key": "inv-age-31-to-60-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-61-to-90-days",
    "key": "inv-age-61-to-90-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-181-to-330-days",
    "key": "inv-age-181-to-330-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-331-to-365-days",
    "key": "inv-age-331-to-365-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-365-plus-days",
    "key": "inv-age-365-plus-days",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "(not available in the US, DE, UK, FR, IT, and ES stores)",
    "nullable": "unverified"
   },
   {
    "name": "estimated-storage-cost-next-month",
    "key": "estimated-storage-cost-next-month",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "inbound-quantity",
    "key": "inbound-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inbound-working",
    "key": "inbound-working",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inbound-shipped",
    "key": "inbound-shipped",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inbound-received",
    "key": "inbound-received",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "no-sale-last-6-months",
    "key": "no-sale-last-6-months",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Total Reserved Quantity",
    "key": "total-reserved-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "unfulfillable-quantity",
    "key": "unfulfillable-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-to-be-charged-ais-181-210-days",
    "key": "quantity-to-be-charged-ais-181-210-days",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-ais-181-210-days",
    "key": "estimated-ais-181-210-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-to-be-charged-ais-211-240-days",
    "key": "quantity-to-be-charged-ais-211-240-days",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-ais-211-240-days",
    "key": "estimated-ais-211-240-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-to-be-charged-ais-241-270-days",
    "key": "quantity-to-be-charged-ais-241-270-days",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-ais-241-270-days",
    "key": "estimated-ais-241-270-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-to-be-charged-ais-271-300-days",
    "key": "quantity-to-be-charged-ais-271-300-days",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-ais-271-300-days",
    "key": "estimated-ais-271-300-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-to-be-charged-ais-301-330-days",
    "key": "quantity-to-be-charged-ais-301-330-days",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-ais-301-330-days",
    "key": "estimated-ais-301-330-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-to-be-charged-ais-331-365-days",
    "key": "quantity-to-be-charged-ais-331-365-days",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "estimated-ais-331-365-days",
    "key": "estimated-ais-331-365-days",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity-to-be-charged-ais-365-plus-days",
    "key": "quantity-to-be-charged-ais-365-plus-days",
    "type": "integer",
    "typeVerified": false,
    "availabilityNote": "(not available in the US, DE, UK, FR, IT, and ES stores)",
    "nullable": "unverified"
   },
   {
    "name": "estimated-ais-365-plus-days",
    "key": "estimated-ais-365-plus-days",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "(not available in the US, DE, UK, FR, IT, and ES stores)",
    "nullable": "unverified"
   },
   {
    "name": "historical-days-of-supply",
    "key": "historical-days-of-supply",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fba-minimum-inventory-level",
    "key": "fba-minimum-inventory-level",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fba-inventory-level-health-status",
    "key": "fba-inventory-level-health-status",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Recommended ship-in quantity",
    "key": "recommended-ship-in-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Recommended ship-in date",
    "key": "recommended-ship-in-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Last updated date for Historical Days of Supply",
    "key": "last-updated-date-for-historical-days-of-supply",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Exempted from Low-Inventory-Level fee?",
    "key": "exempted-from-low-inventory-level-fee?",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Low-Inventory-Level fee applied in current week?",
    "key": "low-inventory-level-fee-applied-in-current-week?",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Short term historical days of supply",
    "key": "short-term-historical-days-of-supply",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Long term historical days of supply",
    "key": "long-term-historical-days-of-supply",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Inventory age snapshot date",
    "key": "inventory-age-snapshot-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Inventory Supply at FBA",
    "key": "inventory-supply-at-fba",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Reserved FC Processing",
    "key": "reserved-fc-processing",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Reserved Customer Order",
    "key": "reserved-customer-order",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Reserved Staging",
    "key": "reserved-staging",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Total Days of Supply",
    "key": "total-days-of-supply",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "supplier",
    "key": "supplier",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "is-seasonal-in-next-3-months",
    "key": "is-seasonal-in-next-3-months",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "season-name",
    "key": "season-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "season-start-date",
    "key": "season-start-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "season-end-date",
    "key": "season-end-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Fulfillment Service and Programs",
    "key": "fulfillment-service-and-programs",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "inv-age-366-to-455-days",
    "key": "inv-age-366-to-455-days",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "Available for US, DE, UK, FR, IT, and Amazon ES stores",
    "nullable": "unverified"
   },
   {
    "name": "inv-age-456-plus-days",
    "key": "inv-age-456-plus-days",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "Available for US, DE, UK, FR, IT, and Amazon ES stores",
    "nullable": "unverified"
   },
   {
    "name": "quantity-to-be-charged-ais-366-455-days",
    "key": "quantity-to-be-charged-ais-366-455-days",
    "type": "integer",
    "typeVerified": false,
    "availabilityNote": "Available for US, DE, UK, FR, IT, and Amazon ES stores",
    "nullable": "unverified"
   },
   {
    "name": "estimated-ais-366-455-days",
    "key": "estimated-ais-366-455-days",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "Available for US, DE, UK, FR, IT, and Amazon ES stores",
    "nullable": "unverified"
   },
   {
    "name": "quantity-to-be-charged-ais-456-plus-days",
    "key": "quantity-to-be-charged-ais-456-plus-days",
    "type": "integer",
    "typeVerified": false,
    "availabilityNote": "Available for US, DE, UK, FR, IT, and Amazon ES stores",
    "nullable": "unverified"
   },
   {
    "name": "estimated-ais-456-plus-days",
    "key": "estimated-ais-456-plus-days",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "Available for US, DE, UK, FR, IT, and Amazon ES stores",
    "nullable": "unverified"
   },
   {
    "name": "qty-to-be-charged-ltsf-6-mo",
    "key": "qty-to-be-charged-ltsf-6-mo",
    "type": "integer",
    "typeVerified": false,
    "availabilityNote": "Brazil store only",
    "nullable": "unverified"
   },
   {
    "name": "projected-ltsf-6-mo",
    "key": "projected-ltsf-6-mo",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "Brazil store only",
    "nullable": "unverified"
   },
   {
    "name": "qty-to-be-charged-ltsf-12-mo",
    "key": "qty-to-be-charged-ltsf-12-mo",
    "type": "integer",
    "typeVerified": false,
    "availabilityNote": "Brazil store only",
    "nullable": "unverified"
   },
   {
    "name": "estimated-ltsf-next-charge",
    "key": "estimated-ltsf-next-charge",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "availabilityNote": "Brazil store only",
    "nullable": "unverified"
   },
   {
    "name": "weeks-of-cover",
    "key": "weeks-of-cover",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "Brazil store only",
    "nullable": "unverified"
   },
   {
    "name": "weeks-of-cover-estimated-excess-quantity",
    "key": "weeks-of-cover-estimated-excess-quantity",
    "type": "integer",
    "typeVerified": false,
    "availabilityNote": "Brazil store only",
    "nullable": "unverified"
   },
   {
    "name": "recommended-order-quantity",
    "key": "recommended-order-quantity",
    "type": "integer",
    "typeVerified": false,
    "availabilityNote": "Brazil store only",
    "nullable": "unverified"
   },
   {
    "name": "recommended-order-date",
    "key": "recommended-order-date",
    "type": "date",
    "typeVerified": false,
    "availabilityNote": "Brazil store only",
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "snapshot-date",
    "sku",
    "inv-age-0-to-90-days",
    "units-shipped-t30"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "sku",
   "fnsku",
   "asin"
  ]
 },
 {
  "id": "fba_removal_order_detail",
  "reportType": "GET_FBA_FULFILLMENT_REMOVAL_ORDER_DETAIL_DATA",
  "alsoReportTypes": [],
  "label": "FBA Removal Order Detail",
  "status": "current",
  "relevance": "core",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "order-id",
   "sku",
   "removal-fee",
   "currency"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "request-date",
    "key": "request-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-id",
    "key": "order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-source",
    "key": "order-source",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-type",
    "key": "order-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "service-speed",
    "key": "service-speed",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-status",
    "key": "order-status",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "last-updated-date",
    "key": "last-updated-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "disposition",
    "key": "disposition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "requested-quantity",
    "key": "requested-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "cancelled-quantity",
    "key": "cancelled-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "disposed-quantity",
    "key": "disposed-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipped-quantity",
    "key": "shipped-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "in-process-quantity",
    "key": "in-process-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "removal-fee",
    "key": "removal-fee",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "service-speed",
    "key": "service-speed",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "(available in EU stores)",
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "request-date",
    "order-type",
    "requested-quantity",
    "removal-fee"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "order-id",
   "sku",
   "fnsku"
  ]
 },
 {
  "id": "fba_removal_shipment_detail",
  "reportType": "GET_FBA_FULFILLMENT_REMOVAL_SHIPMENT_DETAIL_DATA",
  "alsoReportTypes": [],
  "label": "FBA Removal Shipment Detail",
  "status": "current",
  "relevance": "adjacent",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "order-id",
   "sku"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "request-date",
    "key": "request-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "order-id",
    "key": "order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipment-date",
    "key": "shipment-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "disposition",
    "key": "disposition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipped-quantity",
    "key": "shipped-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "carrier",
    "key": "carrier",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "tracking-number",
    "key": "tracking-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipment-status",
    "key": "shipment-status",
    "type": "string",
    "typeVerified": false,
    "availabilityNote": "(IN store only)",
    "nullable": "unverified"
   },
   {
    "name": "removal-order-type",
    "key": "removal-order-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "removal-order-type",
    "shipped-quantity",
    "tracking-number"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "order-id",
   "sku",
   "fnsku"
  ]
 },
 {
  "id": "fba_inbound_performance",
  "reportType": "GET_FBA_FULFILLMENT_INBOUND_NONCOMPLIANCE_DATA",
  "alsoReportTypes": [],
  "label": "FBA Inbound Performance (fees for inbound problems)",
  "status": "current",
  "relevance": "adjacent",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "fba-shipment-id",
   "fee-total",
   "currency"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "issue-reported-date",
    "key": "issue-reported-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "shipment-creation-date",
    "key": "shipment-creation-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fba-shipment-id",
    "key": "fba-shipment-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fba-carton-id",
    "key": "fba-carton-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fulfillment-center-id",
    "key": "fulfillment-center-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "problem-type",
    "key": "problem-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "problem-quantity",
    "key": "problem-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "expected-quantity",
    "key": "expected-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "received-quantity",
    "key": "received-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "performance-measurement-unit",
    "key": "performance-measurement-unit",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "coaching-level",
    "key": "coaching-level",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fee-type",
    "key": "fee-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fee-total",
    "key": "fee-total",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "problem-level",
    "key": "problem-level",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "alert-status",
    "key": "alert-status",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "fba-shipment-id",
    "problem-type",
    "fee-total"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "fba-shipment-id",
   "sku",
   "fnsku",
   "asin"
  ]
 },
 {
  "id": "ledger_detail",
  "reportType": "GET_LEDGER_DETAIL_VIEW_DATA",
  "alsoReportTypes": [],
  "label": "Inventory Ledger, Detailed View",
  "status": "current",
  "relevance": "adjacent",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": ""
   }
  ],
  "requiredColumns": [
   "msku",
   "event-type",
   "quantity"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "Date",
    "key": "date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "FNSKU",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ASIN",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "MSKU",
    "key": "msku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Title",
    "key": "title",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Event Type",
    "key": "event-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Reference ID",
    "key": "reference-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Quantity",
    "key": "quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Fulfillment Center",
    "key": "fulfillment-center",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Disposition",
    "key": "disposition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Reason",
    "key": "reason",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Country",
    "key": "country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Reconciled Quantity",
    "key": "reconciled-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Unreconciled Quantity",
    "key": "unreconciled-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Date and Time",
    "key": "date-and-time",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Store",
    "key": "store",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "event-type",
    "reference-id",
    "reconciled-quantity"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "msku",
   "fnsku",
   "asin",
   "reference-id"
  ]
 },
 {
  "id": "ledger_summary",
  "reportType": "GET_LEDGER_SUMMARY_VIEW_DATA",
  "alsoReportTypes": [],
  "label": "Inventory Ledger, Summary View",
  "status": "current",
  "relevance": "adjacent",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": ""
   }
  ],
  "requiredColumns": [
   "msku",
   "starting-warehouse-balance",
   "ending-warehouse-balance"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "Date",
    "key": "date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "FNSKU",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ASIN",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "MSKU",
    "key": "msku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Title",
    "key": "title",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Disposition",
    "key": "disposition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Starting Warehouse Balance",
    "key": "starting-warehouse-balance",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "In Transit Between Warehouses",
    "key": "in-transit-between-warehouses",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Receipts",
    "key": "receipts",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Customer Shipments",
    "key": "customer-shipments",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Customer Returns",
    "key": "customer-returns",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Vendor Returns",
    "key": "vendor-returns",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Warehouse Transfer In/Out",
    "key": "warehouse-transfer-in/out",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Found",
    "key": "found",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Lost",
    "key": "lost",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Damaged",
    "key": "damaged",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Disposed",
    "key": "disposed",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Other Events",
    "key": "other-events",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ending Warehouse Balance",
    "key": "ending-warehouse-balance",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Unknown Events",
    "key": "unknown-events",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Location",
    "key": "location",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Store",
    "key": "store",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "starting-warehouse-balance",
    "ending-warehouse-balance"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "msku",
   "fnsku",
   "asin"
  ]
 },
 {
  "id": "fba_myi_inventory",
  "reportType": "GET_FBA_MYI_UNSUPPRESSED_INVENTORY_DATA",
  "alsoReportTypes": [
   "GET_FBA_MYI_ALL_INVENTORY_DATA"
  ],
  "label": "FBA Manage Inventory (also ALL variant, includes archived)",
  "status": "current",
  "relevance": "link-table",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "sku",
   "fnsku",
   "asin"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "sku",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fnsku",
    "key": "fnsku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-name",
    "key": "product-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "condition",
    "key": "condition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "your-price",
    "key": "your-price",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "mfn-listing-exists",
    "key": "mfn-listing-exists",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "mfn-fulfillable-quantity",
    "key": "mfn-fulfillable-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-listing-exists",
    "key": "afn-listing-exists",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-warehouse-quantity",
    "key": "afn-warehouse-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-fulfillable-quantity",
    "key": "afn-fulfillable-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-unsellable-quantity",
    "key": "afn-unsellable-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-reserved-quantity",
    "key": "afn-reserved-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-total-quantity",
    "key": "afn-total-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "per-unit-volume",
    "key": "per-unit-volume",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-inbound-working-quantity",
    "key": "afn-inbound-working-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-inbound-shipped-quantity",
    "key": "afn-inbound-shipped-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-inbound-receiving-quantity",
    "key": "afn-inbound-receiving-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-researching-quantity",
    "key": "afn-researching-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-reserved-future-supply",
    "key": "afn-reserved-future-supply",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-future-supply-buyable",
    "key": "afn-future-supply-buyable",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-fc-transfer-quantity",
    "key": "afn-fc-transfer-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "afn-onhand-buyable-quantity",
    "key": "afn-onhand-buyable-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "store",
    "key": "store",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "sku",
    "fnsku",
    "asin",
    "afn-total-quantity"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "sku",
   "fnsku",
   "asin"
  ]
 },
 {
  "id": "afn_inventory",
  "reportType": "GET_AFN_INVENTORY_DATA",
  "alsoReportTypes": [],
  "label": "FBA Amazon Fulfilled Inventory",
  "status": "current",
  "relevance": "link-table",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-fba",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Availability: FBA sellers"
   }
  ],
  "requiredColumns": [
   "seller-sku",
   "asin"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "seller-sku",
    "key": "seller-sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fulfillment-channel-sku",
    "key": "fulfillment-channel-sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "condition-type",
    "key": "condition-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Warehouse-Condition-code",
    "key": "warehouse-condition-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Quantity Available",
    "key": "quantity-available",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "seller-sku",
    "fulfillment-channel-sku",
    "asin",
    "warehouse-condition-code"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "seller-sku",
   "fulfillment-channel-sku",
   "asin"
  ]
 },
 {
  "id": "merchant_listings_all",
  "reportType": "GET_MERCHANT_LISTINGS_ALL_DATA",
  "alsoReportTypes": [
   "GET_MERCHANT_LISTINGS_DATA",
   "GET_MERCHANT_LISTINGS_INACTIVE_DATA",
   "GET_MERCHANT_LISTINGS_DATA_BACK_COMPAT"
  ],
  "label": "All Listings (Active/Inactive/BackCompat variants share most columns)",
  "status": "current",
  "relevance": "link-table",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-inventory",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": ""
   }
  ],
  "requiredColumns": [
   "seller-sku"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "item-name",
    "key": "item-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-description",
    "key": "item-description",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "listing-id",
    "key": "listing-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "seller-sku",
    "key": "seller-sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "price",
    "key": "price",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "quantity",
    "key": "quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "open-date",
    "key": "open-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "image-url",
    "key": "image-url",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-is-marketplace",
    "key": "item-is-marketplace",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-id-type",
    "key": "product-id-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "zshop-shipping-fee",
    "key": "zshop-shipping-fee",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-note",
    "key": "item-note",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item-condition",
    "key": "item-condition",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "zshop-category1",
    "key": "zshop-category1",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "zshop-browse-path",
    "key": "zshop-browse-path",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "zshop-storefront-feature",
    "key": "zshop-storefront-feature",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin1",
    "key": "asin1",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin2",
    "key": "asin2",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin3",
    "key": "asin3",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "will-ship-internationally",
    "key": "will-ship-internationally",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "expedited-shipping",
    "key": "expedited-shipping",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "zshop-boldface",
    "key": "zshop-boldface",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product-id",
    "key": "product-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "bid-for-featured-placement",
    "key": "bid-for-featured-placement",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "add-delete",
    "key": "add-delete",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "pending-quantity",
    "key": "pending-quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "fulfillment-channel",
    "key": "fulfillment-channel",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "merchant-shipping-group",
    "key": "merchant-shipping-group",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "status",
    "key": "status",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "seller-sku",
    "item-name",
    "listing-id",
    "asin1"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "seller-sku",
   "asin1",
   "asin2",
   "asin3",
   "product-id"
  ]
 },
 {
  "id": "sales_tax_us",
  "reportType": "GET_FLAT_FILE_SALES_TAX_DATA",
  "alsoReportTypes": [],
  "label": "Sales Tax Report (US)",
  "status": "current",
  "relevance": "adjacent",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-tax",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Store availability: US"
   }
  ],
  "requiredColumns": [
   "order-id",
   "sku",
   "currency"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "Order_ID",
    "key": "order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Order_Date",
    "key": "order-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Shipment_ID",
    "key": "shipment-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Shipment_Date",
    "key": "shipment-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax_Calculated_Date",
    "key": "tax-calculated-date",
    "type": "date",
    "typeVerified": false,
    "availabilityNote": "(UTC)",
    "nullable": "unverified"
   },
   {
    "name": "Posted_Date",
    "key": "posted-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Marketplace",
    "key": "marketplace",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Merchant_ID",
    "key": "merchant-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Fulfillment",
    "key": "fulfillment",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ASIN",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "SKU",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Transaction_Type",
    "key": "transaction-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax_Collection_Model",
    "key": "tax-collection-model",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax_Collection_Responsible_Party",
    "key": "tax-collection-responsible-party",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Product_Tax_Code",
    "key": "product-tax-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Quantity",
    "key": "quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Buyer_Exemption_Code",
    "key": "buyer-exemption-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Buyer_Exemption_Domain",
    "key": "buyer-exemption-domain",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Buyer_Exemption_Certificate_Id",
    "key": "buyer-exemption-certificate-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Display_Price",
    "key": "display-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Display_Price_Tax_Inclusive",
    "key": "display-price-tax-inclusive",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "TaxExclusive_Selling_Price",
    "key": "taxexclusive-selling-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Total_Tax",
    "key": "total-tax",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "Total_Tax_Collected_By_Amazon",
    "key": "total-tax-collected-by-amazon",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "Financial_Component",
    "key": "financial-component",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_From_City",
    "key": "ship-from-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_From_State",
    "key": "ship-from-state",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_From_Country",
    "key": "ship-from-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_From_Postal_Code",
    "key": "ship-from-postal-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_From_Tax_Location_Code",
    "key": "ship-from-tax-location-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_To_City",
    "key": "ship-to-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_To_State",
    "key": "ship-to-state",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_To_Country",
    "key": "ship-to-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_To_Postal_Code",
    "key": "ship-to-postal-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship_To_Location_Code",
    "key": "ship-to-location-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Taxed_Location_Code",
    "key": "taxed-location-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax_Address_Role",
    "key": "tax-address-role",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Jurisdiction_Level",
    "key": "jurisdiction-level",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Jurisdiction_Name",
    "key": "jurisdiction-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Display_Promo_Amount",
    "key": "display-promo-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Display_Promo_Tax_Inclusive",
    "key": "display-promo-tax-inclusive",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "isPromoApplied",
    "key": "ispromoapplied",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "postPromoTaxableBasis",
    "key": "postpromotaxablebasis",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "prePromoTaxableBasis",
    "key": "prepromotaxablebasis",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Promo_Amount_Basis",
    "key": "promo-amount-basis",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Promo_ID_Domain",
    "key": "promo-id-domain",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "promoAmountTax",
    "key": "promoamounttax",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Promotion_Identifier",
    "key": "promotion-identifier",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Promo_Rule_Reason_Code",
    "key": "promo-rule-reason-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Promo_Tax_Price_Type",
    "key": "promo-tax-price-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax_Amount",
    "key": "tax-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Tax_Amount_Collected_By_Amazon",
    "key": "tax-amount-collected-by-amazon",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Taxed_Jurisdiction_Tax_Rate",
    "key": "taxed-jurisdiction-tax-rate",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax_Category",
    "key": "tax-category",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax_Type",
    "key": "tax-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax_Calculation_Reason_Code",
    "key": "tax-calculation-reason-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "NonTaxable_Amount",
    "key": "nontaxable-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Taxable_Amount",
    "key": "taxable-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "tax-calculated-date",
    "tax-collection-model",
    "financial-component"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "order-id",
   "asin",
   "sku"
  ]
 },
 {
  "id": "vat_calculation",
  "reportType": "SC_VAT_TAX_REPORT",
  "alsoReportTypes": [],
  "label": "Amazon VAT Calculation Report (comma-separated)",
  "status": "current",
  "relevance": "adjacent",
  "format": "comma-separated",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-tax",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Store availability: Ireland, Spain, United Kingdom, France, Belgium, Netherlands, Germany, Italy, Sweden, and Poland"
   }
  ],
  "requiredColumns": [
   "order-id",
   "sku",
   "currency"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "Marketplace ID",
    "key": "marketplace-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Merchant ID",
    "key": "merchant-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Order Date",
    "key": "order-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Transaction Type",
    "key": "transaction-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Is Invoice Corrected",
    "key": "is-invoice-corrected",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Order ID",
    "key": "order-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Shipment Date",
    "key": "shipment-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Shipment ID",
    "key": "shipment-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Transaction ID",
    "key": "transaction-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Buyer NIP",
    "key": "buyer-nip",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Seller NIP",
    "key": "seller-nip",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "ASIN",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "SKU",
    "key": "sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Quantity",
    "key": "quantity",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax Calculation Date",
    "key": "tax-calculation-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax Rate",
    "key": "tax-rate",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Product Tax Code",
    "key": "product-tax-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Currency",
    "key": "currency",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax Type",
    "key": "tax-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax Calculation Reason Code",
    "key": "tax-calculation-reason-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax Reporting Scheme",
    "key": "tax-reporting-scheme",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Tax Collection Responsibility",
    "key": "tax-collection-responsibility",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Tax Address Role",
    "key": "tax-address-role",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Jurisdiction Level",
    "key": "jurisdiction-level",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Jurisdiction Name",
    "key": "jurisdiction-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "OUR_PRICE Tax Inclusive Selling Price",
    "key": "our-price-tax-inclusive-selling-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "OUR_PRICE Tax Amount",
    "key": "our-price-tax-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "OUR_PRICE Tax Exclusive Selling Price",
    "key": "our-price-tax-exclusive-selling-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "OUR_PRICE Tax Inclusive Promo Amount",
    "key": "our-price-tax-inclusive-promo-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "OUR_PRICE Tax Amount Promo",
    "key": "our-price-tax-amount-promo",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "OUR_PRICE Tax Exclusive Promo Amount",
    "key": "our-price-tax-exclusive-promo-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "SHIPPING Tax Inclusive Selling Price",
    "key": "shipping-tax-inclusive-selling-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "SHIPPING Tax Amount",
    "key": "shipping-tax-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "SHIPPING Tax Exclusive Selling Price",
    "key": "shipping-tax-exclusive-selling-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "SHIPPING Tax Inclusive Promo Amount",
    "key": "shipping-tax-inclusive-promo-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "SHIPPING Tax Amount Promo",
    "key": "shipping-tax-amount-promo",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "SHIPPING Tax Exclusive Promo Amount",
    "key": "shipping-tax-exclusive-promo-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "GIFTWRAP Tax Inclusive Selling Price",
    "key": "giftwrap-tax-inclusive-selling-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "GIFTWRAP Tax Amount",
    "key": "giftwrap-tax-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "GIFTWRAP Tax Exclusive Selling Price",
    "key": "giftwrap-tax-exclusive-selling-price",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "GIFTWRAP Tax Inclusive Promo Amount",
    "key": "giftwrap-tax-inclusive-promo-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "GIFTWRAP Tax Amount Promo",
    "key": "giftwrap-tax-amount-promo",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "GIFTWRAP Tax Exclusive Promo Amount",
    "key": "giftwrap-tax-exclusive-promo-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Seller Tax Registration",
    "key": "seller-tax-registration",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Seller Tax Registration Jurisdiction",
    "key": "seller-tax-registration-jurisdiction",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Buyer Tax Registration",
    "key": "buyer-tax-registration",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "Buyer Tax Registration Jurisdiction",
    "key": "buyer-tax-registration-jurisdiction",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Buyer Tax Registration Type",
    "key": "buyer-tax-registration-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Buyer E Invoice Account Id",
    "key": "buyer-e-invoice-account-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Invoice Level Currency Code",
    "key": "invoice-level-currency-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Invoice Level Exchange Rate",
    "key": "invoice-level-exchange-rate",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Invoice Level Exchange Rate Date",
    "key": "invoice-level-exchange-rate-date",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Converted Tax Amount",
    "key": "converted-tax-amount",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "currency",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "VAT Invoice Number",
    "key": "vat-invoice-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "KSeF Number",
    "key": "ksef-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Invoice Url",
    "key": "invoice-url",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Export Outside EU",
    "key": "export-outside-eu",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship From City",
    "key": "ship-from-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship From State",
    "key": "ship-from-state",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship From Country",
    "key": "ship-from-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship From Postal Code",
    "key": "ship-from-postal-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship From Tax Location Code",
    "key": "ship-from-tax-location-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship To City",
    "key": "ship-to-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship To State",
    "key": "ship-to-state",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship To Country",
    "key": "ship-to-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship To Postal Code",
    "key": "ship-to-postal-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Ship To Location Code",
    "key": "ship-to-location-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Return Fc Country",
    "key": "return-fc-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Is Amazon Invoiced",
    "key": "is-amazon-invoiced",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Original VAT Invoice Number",
    "key": "original-vat-invoice-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Invoice Correction Details",
    "key": "invoice-correction-details",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "E-Invoice Delivery Status",
    "key": "e-invoice-delivery-status",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "E-Invoice Error Code",
    "key": "e-invoice-error-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "E-Invoice Error Description",
    "key": "e-invoice-error-description",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "E-Invoice Status Last Updated Date",
    "key": "e-invoice-status-last-updated-date",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "EInvoice URL",
    "key": "einvoice-url",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "tax-reporting-scheme",
    "tax-collection-responsibility",
    "jurisdiction-level"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "order-id",
   "asin",
   "sku"
  ]
 },
 {
  "id": "vat_transactions",
  "reportType": "GET_VAT_TRANSACTION_DATA",
  "alsoReportTypes": [],
  "label": "Amazon VAT Transactions Report",
  "status": "current",
  "relevance": "adjacent",
  "format": "tab-delimited",
  "containsPII": false,
  "provenance": [
   {
    "url": "https://developer-docs.amazon.com/sp-api/docs/report-type-values-tax",
    "accessed": "2026-11-29",
    "publisher": "Amazon (developer-docs.amazon.com)",
    "note": "Store availability: Germany, Spain, Italy, France, and UK."
   }
  ],
  "requiredColumns": [
   "seller-sku",
   "asin",
   "transaction-currency-code"
  ],
  "requiredBasis": "sfa-operational-minimum (not Amazon-published)",
  "columns": [
   {
    "name": "unique_account_identifier",
    "key": "unique-account-identifier",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "activity_period",
    "key": "activity-period",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sales_channel",
    "key": "sales-channel",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "Marketplace",
    "key": "marketplace",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "program_type",
    "key": "program-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "transaction_type",
    "key": "transaction-type",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "transaction_event_id",
    "key": "transaction-event-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "activity_transaction_id",
    "key": "activity-transaction-id",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "tax_calculation_date",
    "key": "tax-calculation-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "transaction_depart_date",
    "key": "transaction-depart-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "transaction_arrival_date",
    "key": "transaction-arrival-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "transaction_complete_date",
    "key": "transaction-complete-date",
    "type": "date",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "seller_sku",
    "key": "seller-sku",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "asin",
    "key": "asin",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item_description",
    "key": "item-description",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item_manufacture_country",
    "key": "item-manufacture-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "qty",
    "key": "qty",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item_weight",
    "key": "item-weight",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total_activity_weight",
    "key": "total-activity-weight",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "cost_price_of_items",
    "key": "cost-price-of-items",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "price_of_items_amt_vat_excl",
    "key": "price-of-items-amt-vat-excl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "promo_price_of_items_amt_vat_excl",
    "key": "promo-price-of-items-amt-vat-excl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "total_price_of_items_amt_vat_excl",
    "key": "total-price-of-items-amt-vat-excl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "ship_charge_amt_vat_excl",
    "key": "ship-charge-amt-vat-excl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "promo_ship_charge_amt_vat_excl",
    "key": "promo-ship-charge-amt-vat-excl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "total_ship_charge_amt_vat_excl",
    "key": "total-ship-charge-amt-vat-excl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "gift_wrap_amt_vat_excl",
    "key": "gift-wrap-amt-vat-excl",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "promo_gift_wrap_amt_vat_excl",
    "key": "promo-gift-wrap-amt-vat-excl",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total_gift_wrap_amt_vat_excl",
    "key": "total-gift-wrap-amt-vat-excl",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total_activity_value_amt_vat_excl",
    "key": "total-activity-value-amt-vat-excl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "price_of_items_vat_rate_percent",
    "key": "price-of-items-vat-rate-percent",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "price_of_items_vat_amt",
    "key": "price-of-items-vat-amt",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "promo_price_of_items_vat_amt",
    "key": "promo-price-of-items-vat-amt",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "total_price_of_items_vat_amt",
    "key": "total-price-of-items-vat-amt",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "ship_charge_vat_rate_percent",
    "key": "ship-charge-vat-rate-percent",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "ship_charge_vat_amt",
    "key": "ship-charge-vat-amt",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "promo_ship_charge_vat_amt",
    "key": "promo-ship-charge-vat-amt",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "total_ship_charge_vat_amt",
    "key": "total-ship-charge-vat-amt",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "gift_wrap_vat_rate_percent",
    "key": "gift-wrap-vat-rate-percent",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "gift_wrap_vat_amt",
    "key": "gift-wrap-vat-amt",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "promo_gift_wrap_vat_amt",
    "key": "promo-gift-wrap-vat-amt",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total_gift_wrap_vat_amt",
    "key": "total-gift-wrap-vat-amt",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total_activity_value_vat_amt",
    "key": "total-activity-value-vat-amt",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "price_of_items_amt_vat_incl",
    "key": "price-of-items-amt-vat-incl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "promo_price_of_items_amt_vat_incl",
    "key": "promo-price-of-items-amt-vat-incl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "total_price_of_items_amt_vat_incl",
    "key": "total-price-of-items-amt-vat-incl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "ship_charge_amt_vat_incl",
    "key": "ship-charge-amt-vat-incl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "promo_ship_charge_amt_vat_incl",
    "key": "promo-ship-charge-amt-vat-incl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   },
   {
    "name": "total_ship_charge_amt_vat_incl",
    "key": "total-ship-charge-amt-vat-incl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "gift_wrap_amt_vat_incl",
    "key": "gift-wrap-amt-vat-incl",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "promo_gift_wrap_amt_vat_incl",
    "key": "promo-gift-wrap-amt-vat-incl",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total_gift_wrap_amt_vat_incl",
    "key": "total-gift-wrap-amt-vat-incl",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total_activity_value_amt_vat_incl",
    "key": "total-activity-value-amt-vat-incl",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "total",
    "nullable": "unverified"
   },
   {
    "name": "transaction_currency_code",
    "key": "transaction-currency-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "commodity_code",
    "key": "commodity-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "statistical_code_depart",
    "key": "statistical-code-depart",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "statistical_code_arrival",
    "key": "statistical-code-arrival",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "commodity_code_supplementary_unit",
    "key": "commodity-code-supplementary-unit",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "item_qty_supplementary_unit",
    "key": "item-qty-supplementary-unit",
    "type": "integer",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "total_activity_supplementary_unit",
    "key": "total-activity-supplementary-unit",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "product_tax_code",
    "key": "product-tax-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "depature_city",
    "key": "depature-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "departure_country",
    "key": "departure-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "departure_post_code",
    "key": "departure-post-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "arrival_city",
    "key": "arrival-city",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "arrival_country",
    "key": "arrival-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "arrival_post_code",
    "key": "arrival-post-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sale_depart_country",
    "key": "sale-depart-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "sale_arrival_country",
    "key": "sale-arrival-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "transportation_mode",
    "key": "transportation-mode",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "delivery_conditions",
    "key": "delivery-conditions",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "seller_depart_vat_number_country",
    "key": "seller-depart-vat-number-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "seller_depart_country_vat_number",
    "key": "seller-depart-country-vat-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "seller_arrival_vat_number_country",
    "key": "seller-arrival-vat-number-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "seller_arrival_country_vat_number",
    "key": "seller-arrival-country-vat-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "transaction_seller_vat_number_country",
    "key": "transaction-seller-vat-number-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "transaction_seller_vat_number",
    "key": "transaction-seller-vat-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "buyer_vat_number_country",
    "key": "buyer-vat-number-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "buyer_vat_number",
    "key": "buyer-vat-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "vat_calculation_imputation_country",
    "key": "vat-calculation-imputation-country",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "taxable_jurisdiction",
    "key": "taxable-jurisdiction",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "taxable_jurisdiction_level",
    "key": "taxable-jurisdiction-level",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "vat_inv_number",
    "key": "vat-inv-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "vat_inv_converted_amt",
    "key": "vat-inv-converted-amt",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "vat_inv_currency_code",
    "key": "vat-inv-currency-code",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "vat_inv_exchange_rate",
    "key": "vat-inv-exchange-rate",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "vat_inv_exchange_rate_date",
    "key": "vat-inv-exchange-rate-date",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "export_outside_eu",
    "key": "export-outside-eu",
    "type": "decimal",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "invoice_url",
    "key": "invoice-url",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "buyer_name",
    "key": "buyer-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "arrival_address",
    "key": "arrival-address",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "supplier_name",
    "key": "supplier-name",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "supplier_vat_number",
    "key": "supplier-vat-number",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "tax_reporting_scheme",
    "key": "tax-reporting-scheme",
    "type": "string",
    "typeVerified": false,
    "nullable": "unverified"
   },
   {
    "name": "tax_collection_responsibility",
    "key": "tax-collection-responsibility",
    "type": "decimal",
    "typeVerified": false,
    "unit": "currency",
    "unitFrom": "transaction-currency-code",
    "unitVerified": false,
    "basis": "unspecified",
    "nullable": "unverified"
   }
  ],
  "detect": {
   "all": [
    "activity-period",
    "transaction-event-id",
    "total-activity-value-amt-vat-excl"
   ],
   "any": [],
   "none": []
  },
  "joinKeys": [
   "seller-sku",
   "asin",
   "activity-transaction-id"
  ]
 }
];

/** Normalise one header cell: strip BOM and quotes, trim, lowercase, spaces and underscores become hyphens. */
export function normalizeHeaderCell(s) { return String(s ?? '').replace(/^\uFEFF/, '').trim().replace(/^"+|"+$/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-'); }

/** Split a header line on the delimiter with the most hits (tab, comma, semicolon). Returns { cells, delimiter }. Quote-unaware on purpose: detection only. */
export function splitHeader(line) {
  const first = String(line ?? '').replace(/^\uFEFF/, '');
  const counts = { tab: (first.match(/\t/g) || []).length, comma: (first.match(/,/g) || []).length, semicolon: (first.match(/;/g) || []).length };
  const delimiter = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] === 0 ? null : Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const ch = { tab: '\t', comma: ',', semicolon: ';' }[delimiter];
  return { cells: ch ? first.split(ch) : [first], delimiter };
}

/**
 * Identify the report type from a header row (array of cells or a raw header line).
 * Returns { status, ids, unknownColumns, duplicateColumns, note }.
 *  status 'match'     : exactly one schema's signature is fully present
 *  status 'ambiguous' : more than one signature matches (ids lists them): HOLD, do not pick one
 *  status 'none'      : no signature matches: refuse, do not guess a type
 *  status 'refuse'    : a known removed or unsupported format (settlement V1 or XML)
 * unknownColumns are header cells the matched schema does not list (surface them; Amazon adds columns without notice).
 */
export function matchSchemaByHeader(header) {
  const raw = Array.isArray(header) ? header : splitHeader(header).cells;
  const keys = raw.map(normalizeHeaderCell);
  const set = new Set(keys);
  const duplicateColumns = keys.filter((k, i) => k && keys.indexOf(k) !== i);
  const hits = [];
  for (const s of REPORT_SCHEMAS) {
    const d = s.detect; if (!d) continue;
    if (!d.all.every((k) => set.has(k))) continue;
    if (d.any && d.any.length && !d.any.some((k) => set.has(k))) continue;
    if (d.none && d.none.some((k) => set.has(k))) continue;
    hits.push(s);
  }
  const refuse = hits.filter((s) => s.relevance === 'refuse');
  if (refuse.length) return { status: 'refuse', ids: refuse.map((s) => s.id), unknownColumns: [], duplicateColumns, note: refuse[0].action };
  if (hits.length === 1) {
    const known = new Set(hits[0].columns.map((c) => c.key));
    return { status: 'match', ids: [hits[0].id], unknownColumns: keys.filter((k) => k && !known.has(k)), duplicateColumns, note: '' };
  }
  if (hits.length > 1) return { status: 'ambiguous', ids: hits.map((s) => s.id), unknownColumns: [], duplicateColumns, note: 'More than one signature matches. Hold and ask; do not pick one.' };
  return { status: 'none', ids: [], unknownColumns: [], duplicateColumns, note: 'No known signature matched. Refuse; do not guess a report type.' };
}

/** Missing required columns for a schema id, given a header. Required means SFA operational minimum, not Amazon-published. */
export function missingRequired(id, header) {
  const s = REPORT_SCHEMAS.find((x) => x.id === id); if (!s) return null;
  const raw = Array.isArray(header) ? header : splitHeader(header).cells;
  const set = new Set(raw.map(normalizeHeaderCell));
  return s.requiredColumns.filter((k) => !set.has(k));
}

export const getSchema = (id) => REPORT_SCHEMAS.find((s) => s.id === id) ?? null;
