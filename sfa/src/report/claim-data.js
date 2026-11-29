// Generated from docs/research/data/claim-checklists.json (branch feat/sfa-v2-rules, commit c137b08).
// The JSON is the research artifact; this module is the copy the exports use so the browser bundle
// needs no JSON loader. test/d-report/d-claim-data.test.js asserts the two stay identical.
export const CLAIM_CHECKLISTS_ACCESSED_ON = "2026-11-29";
export const CLAIM_CHECKLISTS_NOTE = "Observed from public Amazon help pages (via search excerpts, because Seller Central help pages need JavaScript) and Amazon staff forum posts. Where sources conflict the window is not an active value.";
export const ROW_DEPENDENCY_NOTE = "Optional per-row fields on requiredProducedBy entries: id (string, unique in the checklist) and appliesOnlyIfAbsent (the id of another row). A row with appliesOnlyIfAbsent is not required, and shows no missing status, while that other row is present; if that other row is absent, this row is required. Rows without these fields are unchanged. Currently used only by us-referral-fee-overcharge.";
export const AMAZON_DECIDES_NOTE = "Subset of each rejection array. Sources are the claim sources. Marketplace: US only, see claim-applicability.md.";
export const WINDOW_STATUS_VALUES = [
  "agreed",
  "single_source",
  "conflict",
  "unassessed",
  "no_window"
];
export const WINDOW_STATUS_SETTLED = [
  "agreed",
  "single_source"
];
export const PRODUCED_BY_VOCABULARY = {
  "rows": "in the settlement rows; present if the finding cites those rows",
  "rows_partial": "part is in the rows; the note says which part is not",
  "rows_computed": "the engine computes it from a pack; present only if the finding carries the computed value",
  "rows_check": "the engine can check it from the bundle; present only if it ran the check over a period that covers the case",
  "fee_preview": "in the Fee Preview file if that file was uploaded and has the SKU",
  "engine_date": "a date comparison the engine can do from posted dates",
  "seller_report": "a named Seller Central report the seller must download: missing",
  "seller_document": "a file or photo only the seller has: missing",
  "seller_statement": "words the seller must write: missing",
  "seller_record": "something only the seller knows or holds (case history, own refund): missing",
  "seller_action": "an ongoing action, not a document: action_required",
  "advice": "a step, not a requirement: no status",
  "amazon_record": "Amazon's own record or decision; no seller file produces it: cannot_supply"
};
export const CLAIM_CHECKLISTS = [
  {
    "id": "us-fba-fee-weight-dimensions",
    "title": "FBA fee discrepancy (wrong weight or dimensions)",
    "marketplace": "US (Amazon.com help page); EU/UK equivalent not read",
    "claimType": "Selling Partner Support research request. Type 'remeasure' in the Selling Partner Support search box and follow the widget (remeasurement). Fee refund is requested as a 'Fee Correction' / 'Fees Charged in Error' case (Help > Contact Us > Shipping & FBA > FBA Issue > Fees Charged in Error, per Amazon staff post).",
    "window": "Within 90 days of the date the fee was charged (help page, undated, and Amazon staff post 2026-04-17). Non-itemised FBA fee errors (removal/disposal, prep and labeling): 18 months (staff post).",
    "scope": "One claim per fee charge. Extra claims for the same fee charge are declined. Number of SKUs or length of period per claim: NOT STATED. Evidence pack must be one row per fee charge.",
    "required": [
      "The weight and dimensions used in the fee calculation, taken from the corresponding fee report (for example the Monthly Storage Fees report or the Aged Inventory Surcharge report)",
      "The fee charge identified by date, ASIN/FNSKU, fee type and amount",
      "Which value you believe is wrong, and the review you did of the dimensions"
    ],
    "recommended": [
      "Shipment IDs and FNSKUs, product measurements and photos (staff post 2026-04-17 lists these)",
      "Previous case ID if a remeasure was already done (staff forum reply)"
    ],
    "rejection": [
      {
        "text": "Request is outside 90 days of the charge",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Seller account exceeded the monthly remeasurement request limit (limit value not published)",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "No available units for the listing in the fulfillment center",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Already remeasured twice in the past 60 days",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Second claim for the same fee charge",
        "tag": "duplicate_fee_claim",
        "amazonDecides": false
      },
      {
        "text": "Seller's own measurements: Amazon's verified measurement governs; staff reply says only fulfillment-center measurements can contest dimensions",
        "tag": null,
        "amazonDecides": true
      }
    ],
    "sources": [
      "https://sellercentral.amazon.com/help/hub/reference/external/GL7U4JFSDXUTQAJ?locale=en-US",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/ce0bea71-dd81-4a08-808a-893ecc1572dd",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/c05a1c88-2c4d-456f-9849-bf8c282660f6"
    ],
    "confidence": "high for the 90 days and one claim per charge; medium for the case path (forum post)",
    "unverified": [
      "Monthly remeasurement request limit value",
      "EU/UK window and path for fee weight/dimension claims (not read from a primary page)"
    ],
    "windowStatus": "agreed",
    "requiredProducedBy": [
      {
        "producedBy": "fee_preview",
        "bundleFields": [
          "longest-side",
          "median-side",
          "shortest-side",
          "item-package-weight",
          "product-size-tier"
        ],
        "note": "Present only when a Fee Preview file is in the bundle and has the SKU row (longest-side, median-side, shortest-side, item-package-weight). Otherwise the seller downloads the Monthly Storage Fees or Fee Preview report."
      },
      {
        "producedBy": "rows_partial",
        "bundleFields": [
          "posted-date",
          "amount-description",
          "amount",
          "sku"
        ],
        "note": "Date, fee type, amount and SKU are in the settlement row. ASIN and FNSKU are NOT in a settlement file; they come from the Fee Preview file if uploaded."
      },
      {
        "producedBy": "seller_statement"
      }
    ],
    "recommendedProducedBy": [
      {
        "producedBy": "seller_document",
        "note": "Photos and measurements are the seller's own. Shipment IDs and FNSKUs are not in a settlement."
      },
      {
        "producedBy": "seller_record",
        "note": "Previous case ID."
      }
    ],
    "amazonDecides": [
      {
        "text": "Seller account exceeded the monthly remeasurement request limit (limit value not published)",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      },
      {
        "text": "No available units for the listing in the fulfillment center",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      },
      {
        "text": "Seller's own measurements: Amazon's verified measurement governs; staff reply says only fulfillment-center measurements can contest dimensions",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      }
    ],
    "windowStatusReason": "Amazon's US help page (undated) and an Amazon staff post of 2026-04-17 both say within 90 days of the date the fee was charged. Non-itemised FBA fee errors (removal, disposal, prep, labelling) have 18 months in a staff post. This is the US store only."
  },
  {
    "id": "us-fba-warehouse-lost-damaged",
    "title": "Lost or damaged inventory in the fulfillment center",
    "marketplace": "US (UK: see conflict)",
    "claimType": "Fulfillment center operations claim. Damaged: Check warehouse damaged reimbursement status tool with the Transaction Item ID. Lost: case via Help > Get Support > Fulfillment by Amazon > FBA issue > Inventory Lost in Warehouse (staff post 2026-08-13).",
    "window": "CONFLICT. Amazon staff post 2026-08-13 (US): within 60 days of the date the loss or damage appears in reports. Staff post 2026-04-09 (US): 61 days. Staff post 2024-07-24: 60 days. Staff post 2026-04-06 (UK): 18 months. A post by a seller-handle author 2026-07-16 says 18 months. No primary help page text read gives the window. Not shipped as a deadline.",
    "scope": "One claim per event / per shipment. Advice (non-Amazon-staff author): one issue per case, do not bundle shipments or issue types. SKU count or period per claim: NOT STATED.",
    "required": [
      "Transaction Item ID from the Inventory Ledger report (or the FNSKU)",
      "Date and location of the loss or damage",
      "Disposition shown as Warehouse Damaged / Missing (M) in the ledger",
      "Check of the Reimbursements report that it was not already reimbursed",
      "Quantity of units lost or damaged",
      "Age of the loss: the loss date must be inside the claim window"
    ],
    "recommended": [
      "Sourcing cost on the Manage Your Sourcing Cost page (Amazon otherwise uses its own estimate; maximum US$5,000 per unit)",
      "Invoices proving ownership"
    ],
    "rejection": [
      {
        "text": "Account not in normal status (blocked, terminated, fraud) at filing, review or appeal",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Item defective or damaged by a customer",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Item pending disposal or disposed at your request",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Shipment canceled or deleted",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Item not registered in FBA when lost",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "ASIN restricted, prohibited or suppressed (staff posts)",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Filed too early or already reimbursed automatically",
        "tag": "already_reimbursed",
        "amazonDecides": false
      },
      {
        "text": "Carrier damage before reaching the fulfillment center",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Many premature or insufficiently researched requests in a short time (policy warns of delayed support or action)",
        "tag": null,
        "amazonDecides": false
      }
    ],
    "sources": [
      "https://sellercentral.amazon.com/help/hub/reference/external/200213130?locale=en-US",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/969ce6b1-2baf-445a-830a-9ebcbdecf14e",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/81c3235d-4c44-47ba-96c5-883cecab3244",
      "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/2f44617d-9e1c-413e-94b0-d427524ceb82"
    ],
    "confidence": "high for eligibility and rejection reasons (help page); low for the window (sources conflict)",
    "unverified": [
      "The window for this claim in every marketplace"
    ],
    "windowStatus": "conflict",
    "windowHeldReason": "HELD_CLAIM_WINDOW_CONFLICT",
    "windowCandidates": "see sfa/src/rulepack/packs/us/claim-windows.json (each candidate with its source)",
    "requiredProducedBy": [
      {
        "producedBy": "seller_report",
        "note": "Inventory Ledger report. Not in a settlement file."
      },
      {
        "producedBy": "seller_report",
        "note": "Event date and fulfillment center come from the Inventory Ledger. A settlement has only the reimbursement posted date, and only if one was paid."
      },
      {
        "producedBy": "seller_report",
        "note": "Inventory Ledger disposition."
      },
      {
        "producedBy": "rows_check",
        "bundleFields": [
          "transaction-type",
          "amount-description",
          "sku",
          "posted-date"
        ],
        "note": "The engine can look for reimbursement rows (WAREHOUSE_LOST, WAREHOUSE_DAMAGE, and similar) for the SKU and order in the bundle. Present only if it searched a period that covers the loss; otherwise the seller checks the Reimbursements report."
      },
      {
        "producedBy": "seller_report",
        "note": "ADDED_BY_RESEARCH: not listed as a requirement in the cited Amazon source; needed to evidence the claim amount or eligibility. Quantity is in the Inventory Ledger; a settlement reimbursement row has quantity-purchased only if one was paid."
      },
      {
        "producedBy": "engine_date",
        "note": "ADDED_BY_RESEARCH: not listed as a requirement in the cited Amazon source; needed to evidence the claim amount or eligibility. WINDOW HELD: sources conflict, see windowCandidates. The engine must show every candidate with its source and never a single deadline. The loss date itself comes from the Inventory Ledger (seller_report)."
      }
    ],
    "recommendedProducedBy": [
      {
        "producedBy": "seller_document",
        "note": "Sourcing cost page value; the seller enters it."
      },
      {
        "producedBy": "seller_document",
        "note": "Invoices proving ownership."
      }
    ],
    "amazonDecides": [
      {
        "text": "Account not in normal status (blocked, terminated, fraud) at filing, review or appeal",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      },
      {
        "text": "Item defective or damaged by a customer",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      },
      {
        "text": "Item not registered in FBA when lost",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      },
      {
        "text": "ASIN restricted, prohibited or suppressed (staff posts)",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      },
      {
        "text": "Carrier damage before reaching the fulfillment center",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      }
    ],
    "windowStatusReason": "Amazon staff posts for the US store disagree: 60 days (2024-07-24), 61 days (2026-04-09), 60 days from the date the loss appears in reports (2026-08-13); the UK store's staff post says 18 months (2026-04-06). No help page text gives the window. We cannot tell which applies. No US statement newer than the 2026-08-13 staff post was among the sources we read (checked 2026-11-29)."
  },
  {
    "id": "us-fba-customer-return-not-received",
    "title": "Customer return not received (refunded, item never came back)",
    "marketplace": "US",
    "claimType": "FBA customer return claim. Enter the customer Order ID in the Check FBA order reimbursement status tool.",
    "window": "No sooner than 60 days and no later than 18 months after the customer refund or replacement (help page G9N934L7Y4SFWPJ4, undated; staff post 2026-08-13 agrees). The 2024-10-23 staff post said 60 to 120 days; the current help page differs.",
    "scope": "By Order ID. SKU count or period per claim: NOT STATED.",
    "required": [
      "Customer Order ID",
      "Evidence you reconciled the Reimbursements report (not already reimbursed)",
      "Evidence you checked the FBA customer returns report (item not returned to inventory)",
      "Evidence you checked the Manage FBA Returns report (Amazon issued the refund or replacement)",
      "Date of the customer refund (the 60-day minimum is counted from it)",
      "Quantity of units refunded and not returned"
    ],
    "recommended": [
      "Be ready to give additional item details when the tool asks"
    ],
    "rejection": [
      {
        "text": "Refund issued by the seller directly",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Item came back within 60 days and was sellable (returned to inventory, no reimbursement)",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Item returned unsellable because of customer damage, defect, recall or policy violation",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Refunded items that cannot be returned, unless Amazon is responsible",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Filed before 60 days",
        "tag": null,
        "amazonDecides": false
      }
    ],
    "sources": [
      "https://sellercentral.amazon.com/help/hub/reference/external/G9N934L7Y4SFWPJ4?locale=en-US",
      "https://sellercentral.amazon.com/help/hub/reference/external/200379860?locale=en-US",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/81c3235d-4c44-47ba-96c5-883cecab3244"
    ],
    "confidence": "high (help page and staff post agree)",
    "unverified": [
      "UK/EU: 45 days (staff post 2026-04-06) conflicts with 60 days"
    ],
    "windowStatus": "agreed",
    "requiredProducedBy": [
      {
        "producedBy": "rows",
        "bundleFields": [
          "order-id"
        ],
        "note": "order-id in the refund row."
      },
      {
        "producedBy": "rows_check",
        "bundleFields": [
          "order-id",
          "transaction-type",
          "amount-description"
        ],
        "note": "Reimbursement rows for the same order in the bundle; otherwise the seller checks the Reimbursements report."
      },
      {
        "producedBy": "seller_report",
        "note": "FBA customer returns report."
      },
      {
        "producedBy": "seller_report",
        "note": "Manage FBA Returns report."
      },
      {
        "producedBy": "rows",
        "bundleFields": [
          "posted-date"
        ],
        "note": "ADDED_BY_RESEARCH: not listed as a requirement in the cited Amazon source; needed to evidence the claim amount or eligibility. Refund posted-date in the settlement row. The 60-day minimum and 18-month maximum are from the help page; check the claim window field for status."
      },
      {
        "producedBy": "rows_partial",
        "bundleFields": [
          "quantity-purchased"
        ],
        "note": "ADDED_BY_RESEARCH: not listed as a requirement in the cited Amazon source; needed to evidence the claim amount or eligibility. quantity-purchased on the refund row is not guaranteed to be populated."
      }
    ],
    "recommendedProducedBy": [
      {
        "producedBy": "seller_statement",
        "note": "Additional item details asked for by the tool."
      }
    ],
    "amazonDecides": [
      {
        "text": "Item came back within 60 days and was sellable (returned to inventory, no reimbursement)",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      },
      {
        "text": "Item returned unsellable because of customer damage, defect, recall or policy violation",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      },
      {
        "text": "Refunded items that cannot be returned, unless Amazon is responsible",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      }
    ],
    "windowStatusReason": "Amazon's US help page (undated) and a US staff post of 2026-08-13 agree: no sooner than 60 days and no later than 18 months after the customer refund or replacement. A US staff post of 2024-10-23 said 60 to 120 days and is older."
  },
  {
    "id": "us-referral-fee-overcharge",
    "title": "Overcharged referral fee (wrong fee category)",
    "marketplace": "US (UK Spencer_Amazon post 2024-05-24 repeats the same policy, effective 2023-01-13)",
    "claimType": "Selling Partner Support research request (contact Selling Partner Support and open a research request). Appeal: ask in the same case for a second independent review; Amazon's appeal decision is final.",
    "window": "No window stated. The 90-day dispute window was removed effective 2021-12-02 (program policy changes page). Any reimbursement uses the referral rate effective on the date of the disputed transaction.",
    "scope": "One claim per fee charge. SKU count or period per claim: NOT STATED. Evidence pack must be per transaction.",
    "required": [
      "The Custom Unified Transaction report from the Reports Repository for the period in which the wrong fee was charged",
      "The fee category guidelines entry that names the product in a different category",
      "The category you believe applies and your rationale (only needed if the guidelines do not name the product)",
      "The referral fee amount you believe is correct for each transaction, with rationale",
      "The transactions concerned and the referral fee amounts charged",
      "The date of each transaction"
    ],
    "recommended": [
      "Verify against the Selling on Amazon fee schedule first (the policy says to)"
    ],
    "rejection": [
      {
        "text": "Dispute contrary to the fee category guidelines in effect at the time of the transaction",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Insufficient documentation (declined and closed)",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Second claim for the same fee charge",
        "tag": "duplicate_fee_claim",
        "amazonDecides": false
      },
      {
        "text": "A pattern of invalid claims can cause further claims to be refused",
        "tag": null,
        "amazonDecides": false
      }
    ],
    "sources": [
      "https://sellercentral.amazon.com/help/hub/reference/external/GRRJCFXD6474GRLY?locale=en-US",
      "https://sellercentral.amazon.com/help/hub/reference/external/QHQGBTD7XB7EECN?locale=en-US",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/ce0bea71-dd81-4a08-808a-893ecc1572dd"
    ],
    "confidence": "high",
    "unverified": [
      "Whether the category guidelines document is machine-readable per SKU (not read)"
    ],
    "windowStatus": "no_window",
    "requiredProducedBy": [
      {
        "producedBy": "seller_report",
        "note": "Custom Unified Transaction report from the Reports Repository. A settlement file is a different report; do not mark this present because the rows hold the same amounts."
      },
      {
        "id": "referral-category-guideline-entry",
        "producedBy": "seller_record",
        "note": "Amazon's public fee category guidelines entry that names the product. The seller finds and cites it; the engine has no category per SKU and does not prefill one. Normally expected to be present for a well-known product type."
      },
      {
        "id": "referral-category-belief",
        "producedBy": "seller_statement",
        "appliesOnlyIfAbsent": "referral-category-guideline-entry",
        "note": "The category the seller believes applies, with the reason. Needed only when the guidelines do not name the product. The engine has no category per SKU, so there is no prefill."
      },
      {
        "producedBy": "rows_computed",
        "bundleFields": [
          "amount",
          "posted-date"
        ],
        "note": "The expected referral fee is computed by the engine from the referral pack for the transaction date. The rationale about category stays with the seller. Present only when the finding carries an expected amount."
      },
      {
        "producedBy": "rows",
        "bundleFields": [
          "order-id",
          "sku",
          "amount-description",
          "amount"
        ],
        "note": "Transactions and referral amounts charged."
      },
      {
        "producedBy": "rows",
        "bundleFields": [
          "posted-date"
        ],
        "note": "Transaction date."
      }
    ],
    "recommendedProducedBy": [
      {
        "producedBy": "advice",
        "note": "A step, not a document: check the fee schedule first."
      }
    ],
    "amazonDecides": [],
    "windowStatusReason": "No window applies. Amazon's US program policy page says the 90-day dispute window was removed on 2021-12-02, and a reimbursement uses the referral rate in force on the date of the disputed charge."
  },
  {
    "id": "us-inbound-shipment-discrepancy",
    "title": "Inbound (shipment to Amazon) discrepancy: units missing",
    "marketplace": "US",
    "claimType": "Shipment reconciliation research request: Inventory > Shipments > Shipping Queue > Contents tab (Reconcile). Per product choose 'Research missing units' (or 'Units not shipped' / 'Extra units shipped' / 'Research extra units'), then Preview and Submit. Damaged inbound units: case via Help > Get Support with Shipment ID, proof of ownership and proof of delivery.",
    "window": "After the shipment is closed and within 9 months (staff post 2026-08-13). Status 'Claim window expired' exists. Reconciliation takes 2 to 30 days, sometimes 60. Shipments auto-close after 45 days (domestic) or 75 days (international) for shipments created after 2024-02-01. A 2024-07-24 staff post gave other numbers. Window value is staff-post only; the help page names the status but not the length.",
    "scope": "Per shipment and product. 'Only one claim per shipment' is stated in the UK staff post. SKU count per claim: NOT STATED; the Contents tab handles all discrepant products in one request.",
    "required": [
      "Shipment ID",
      "Proof of inventory ownership: supplier invoice, receipt from another seller, or signed packing slip, showing quantity, product names matching the missing products, and date of purchase (price may be hidden)",
      "Classification of each discrepancy (units not shipped, research missing, extra shipped, research extra)",
      "Shipped versus received quantity per product in the shipment",
      "Shipment status is closed (reconciliation finished)"
    ],
    "recommended": [
      "Proof of delivery and tracking IDs",
      "Description of shipping boxes, product codes (UPC/EAN/JAN), missed prep",
      "PDF or JPEG invoices (staff-style post)"
    ],
    "rejection": [
      {
        "text": "Status 'Investigation completed - shipment contents counted and confirmed': units deemed short-shipped, no reimbursement",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Claim window expired",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Shipment canceled or deleted",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Seller did not ship the exact items and quantities in the shipping plan",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Filed before reconciliation finishes",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Seller-reported denial text: 'we didn't receive all expected quantities' (seller post, not Amazon)",
        "tag": null,
        "amazonDecides": false
      }
    ],
    "sources": [
      "https://sellercentral.amazon.com/help/hub/reference/external/201214140?locale=en-US",
      "https://sellercentral.amazon.com/help/hub/reference/external/200213130?locale=en-US",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/81c3235d-4c44-47ba-96c5-883cecab3244",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/e2abd798-40c8-4ac3-944f-b8b17662c4b0"
    ],
    "confidence": "high for the document requirement (help page); medium for the 9 months",
    "unverified": [
      "Window length from a primary help page"
    ],
    "windowStatus": "single_source",
    "requiredProducedBy": [
      {
        "producedBy": "seller_report",
        "note": "The inbound shipment ID (FBA...) from Send to Amazon or Shipping Queue. The settlement shipment-id column is a customer shipment and is NOT this. RULE: the settlement shipment-id column is the CUSTOMER shipment and must never satisfy the inbound shipment ID."
      },
      {
        "producedBy": "seller_document",
        "note": "Supplier invoice, receipt or signed packing slip."
      },
      {
        "producedBy": "seller_report",
        "note": "Discrepancy figures from the shipment Contents tab."
      },
      {
        "producedBy": "seller_report",
        "note": "ADDED_BY_RESEARCH: not listed as a requirement in the cited Amazon source; needed to evidence the claim amount or eligibility. From the shipment Contents tab. Not in a settlement."
      },
      {
        "producedBy": "seller_report",
        "note": "ADDED_BY_RESEARCH: not listed as a requirement in the cited Amazon source; needed to evidence the claim amount or eligibility. Shipment status in Shipping Queue. Not in a settlement."
      }
    ],
    "recommendedProducedBy": [
      {
        "producedBy": "seller_document"
      },
      {
        "producedBy": "seller_document"
      },
      {
        "producedBy": "seller_document"
      }
    ],
    "amazonDecides": [
      {
        "text": "Status 'Investigation completed - shipment contents counted and confirmed': units deemed short-shipped, no reimbursement",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      }
    ],
    "windowStatusReason": "One statement from an Amazon staff post for the US store (2026-08-13): after the shipment is closed and within 9 months. The help page names a 'claim window expired' status but not its length, and a 2024-07-24 staff post gave other numbers."
  },
  {
    "id": "us-removal-order-discrepancy",
    "title": "Removal order discrepancy (not received or damaged)",
    "marketplace": "US",
    "claimType": "Removals claim. 'Resolve a removal order issue' tool with the Removal Order ID.",
    "window": "CONFLICT. Staff post 2026-08-13: within 18 months of the shipment being delivered or lost. Staff post 2024-07-24: 15 to 75 days from shipment creation for items lost in transit, otherwise 60 days after delivery.",
    "scope": "By removal order. SKU count per claim: NOT STATED.",
    "required": [
      "Removal Order ID",
      "Shipment ID",
      "ASINs or FNSKUs",
      "Quantities affected"
    ],
    "recommended": [
      "Images of affected units when damaged",
      "Signature/delivery proof (seller forum threads, not Amazon)"
    ],
    "rejection": [
      {
        "text": "Not eligible under the FBA inventory reimbursement policy (account status, canceled shipment, item pending disposal and so on)",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Filed too early for a lost-in-transit claim (2024 rule)",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Filed outside the window",
        "tag": null,
        "amazonDecides": false
      }
    ],
    "sources": [
      "https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/81c3235d-4c44-47ba-96c5-883cecab3244",
      "https://sellercentral.amazon.com/help/hub/reference/external/200213130?locale=en-US"
    ],
    "confidence": "medium for fields (staff post), low for the window",
    "unverified": [
      "Window; whether the 2024 short windows were replaced"
    ],
    "windowStatus": "conflict",
    "windowHeldReason": "HELD_CLAIM_WINDOW_CONFLICT",
    "windowCandidates": "see sfa/src/rulepack/packs/us/claim-windows.json (each candidate with its source)",
    "requiredProducedBy": [
      {
        "producedBy": "seller_report",
        "note": "Removal Order ID from the removal order detail report. Whether settlement order-id carries it on removal fee lines has not been verified, so it is not treated as present. UNVERIFIED: Amazon does not document that order-id on removal fee lines is the removal order ID. Stays missing until verified."
      },
      {
        "producedBy": "seller_report",
        "note": "Removal shipment ID or tracking."
      },
      {
        "producedBy": "seller_report",
        "note": "ASIN/FNSKU from the removal order detail report."
      },
      {
        "producedBy": "seller_report",
        "note": "Quantities requested, shipped, received."
      }
    ],
    "recommendedProducedBy": [
      {
        "producedBy": "seller_document"
      },
      {
        "producedBy": "seller_document"
      }
    ],
    "amazonDecides": [
      {
        "text": "Not eligible under the FBA inventory reimbursement policy (account status, canceled shipment, item pending disposal and so on)",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      }
    ],
    "windowStatusReason": "Amazon staff posts for the US store disagree: 18 months from delivery or loss (2026-08-13) and 15 to 75 days from shipment creation for lost in transit, otherwise 60 days after delivery (2024-07-24). We cannot tell which applies. No US statement newer than the 2026-08-13 staff post was among the sources we read (checked 2026-11-29)."
  },
  {
    "id": "us-safet-seller-fulfilled",
    "title": "SAFE-T reimbursement (seller-fulfilled orders)",
    "marketplace": "US (UK post notes 60 days, same required fields)",
    "claimType": "SAFE-T claim: Orders > Manage SAFE-T Claims > File a new SAFE-T Claim. Select the reason that best describes the case, enter Order ID, RMA ID or Tracking ID, Check Eligibility, then submit.",
    "window": "CONFLICT. Amazon staff post (SAFE-T claims in 2026): 30 days from 2026-02-16, counted from the later of the return delivery scan and the refund date; lost shipments from the last scan. The help page G202188810 (undated) and the UK post (2025-09-25) say 60 calendar days. Use 30 days for US until a primary page confirms. Return-related claims: wait 15 business days after refund (staff tips post 2026-02-25); the help page says 15 days.",
    "scope": "One claim per Order ID. Coverage amounts: damaged return up to 50% of sales price, materially different item up to 100%, late return up to 20% (help page). SFP: US$5,000 cap per order (SFP page). SKU count: NOT STATED.",
    "required": [
      "Order ID, RMA ID or Tracking ID",
      "The reason selected",
      "A statement of why Amazon should compensate you",
      "Photos of damage or of the difference, in jpg, jpeg, png or bmp, maximum 10 MB each",
      "For wrong or different item: images of shipped versus returned item, the return mailing label, and an official document with the original serial number, device identifier or IMEI",
      "Reply to investigator questions within 7 days"
    ],
    "recommended": [
      "Shipping label, tracking ID, delivery proof, signature confirmation or Claims Protected label (for never-received claims)",
      "Invoice from the sale (UK post)"
    ],
    "rejection": [
      {
        "text": "Issue is carrier-related, insufficient proof, or invalid evidence submitted repeatedly (staff tips post)",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "No reply within 7 days",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Refund issued by the seller, or return refused",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Order lost or damaged in return transit",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "FBA orders, chargebacks, A-to-z claims, recalled products",
        "tag": null,
        "amazonDecides": true
      },
      {
        "text": "Returnless refund enabled by the seller's settings",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Refund not yet debited, or filed outside the window",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "A second appeal or an appeal after the 7-day window (UK post)",
        "tag": null,
        "amazonDecides": false
      },
      {
        "text": "Claim for a non-eligible program",
        "tag": null,
        "amazonDecides": true
      }
    ],
    "sources": [
      "https://sellercentral.amazon.com/help/hub/reference/external/G202188810?locale=en-US",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/b8806d8e-99ae-4884-8443-267861dc0e4e",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/4ac20fda-cc75-4d31-8ddb-937eda840215",
      "https://sellercentral.amazon.co.uk/seller-forums/discussions/t/03563348-f2fb-462a-9c89-5b8dcc912505"
    ],
    "confidence": "high for fields and exclusions; low for the window (conflict)",
    "unverified": [
      "Which window is in force today (30 or 60 days)"
    ],
    "windowStatus": "conflict",
    "windowHeldReason": "HELD_CLAIM_WINDOW_CONFLICT",
    "windowCandidates": "see sfa/src/rulepack/packs/us/claim-windows.json (each candidate with its source)",
    "requiredProducedBy": [
      {
        "producedBy": "rows",
        "bundleFields": [
          "order-id"
        ],
        "note": "Any ONE of order ID, RMA ID or tracking ID is enough, so the settlement order-id satisfies it."
      },
      {
        "producedBy": "seller_statement"
      },
      {
        "producedBy": "seller_statement"
      },
      {
        "producedBy": "seller_document"
      },
      {
        "producedBy": "seller_document"
      },
      {
        "producedBy": "seller_action",
        "note": "Ongoing: reply within 7 days of the investigator question. Not a document."
      }
    ],
    "recommendedProducedBy": [
      {
        "producedBy": "seller_document"
      },
      {
        "producedBy": "seller_document"
      }
    ],
    "amazonDecides": [
      {
        "text": "FBA orders, chargebacks, A-to-z claims, recalled products",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      },
      {
        "text": "Claim for a non-eligible program",
        "why": "Amazon-held fact or decision; the seller cannot download or produce it. Render as: Amazon decides this, you cannot supply it."
      }
    ],
    "windowStatusReason": "Amazon's US sources disagree: a US staff post says 30 days from 2026-02-16, counted from the later of the return delivery scan and the refund; the US help page (undated) and a UK post (2025-09-25) say 60 calendar days. We cannot tell which applies. No US statement newer than the 2026-08-13 staff post was among the sources we read (checked 2026-11-29)."
  }
];
