// Generated from docs/research/data/claim-checklists.json (branch feat/sfa-v2-rules, commit 06d61bd).
// The JSON is the research artifact; this module is the copy the exports use so the browser bundle
// needs no JSON loader. test/d-report/d-claim-data.test.js asserts the two stay identical.
export const CLAIM_CHECKLISTS_ACCESSED_ON = "2026-11-29";
export const CLAIM_CHECKLISTS_NOTE = "Observed from public Amazon help pages (via search excerpts, because Seller Central help pages need JavaScript) and Amazon staff forum posts. Where sources conflict the window is not an active value.";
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
      "Request is outside 90 days of the charge",
      "Seller account exceeded the monthly remeasurement request limit (limit value not published)",
      "No available units for the listing in the fulfillment center",
      "Already remeasured twice in the past 60 days",
      "Second claim for the same fee charge",
      "Seller's own measurements: Amazon's verified measurement governs; staff reply says only fulfillment-center measurements can contest dimensions"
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
    ]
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
      "Check of the Reimbursements report that it was not already reimbursed"
    ],
    "recommended": [
      "Sourcing cost on the Manage Your Sourcing Cost page (Amazon otherwise uses its own estimate; maximum US$5,000 per unit)",
      "Invoices proving ownership"
    ],
    "rejection": [
      "Account not in normal status (blocked, terminated, fraud) at filing, review or appeal",
      "Item defective or damaged by a customer",
      "Item pending disposal or disposed at your request",
      "Shipment canceled or deleted",
      "Item not registered in FBA when lost",
      "ASIN restricted, prohibited or suppressed (staff posts)",
      "Filed too early or already reimbursed automatically",
      "Carrier damage before reaching the fulfillment center",
      "Many premature or insufficiently researched requests in a short time (policy warns of delayed support or action)"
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
    ]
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
      "Evidence you checked the Manage FBA Returns report (Amazon issued the refund or replacement)"
    ],
    "recommended": [
      "Be ready to give additional item details when the tool asks"
    ],
    "rejection": [
      "Refund issued by the seller directly",
      "Item came back within 60 days and was sellable (returned to inventory, no reimbursement)",
      "Item returned unsellable because of customer damage, defect, recall or policy violation",
      "Refunded items that cannot be returned, unless Amazon is responsible",
      "Filed before 60 days"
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
    ]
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
      "The fee category guidelines that place the product in a different category (or the category you believe applies and your rationale if the guidelines do not name the product)",
      "The referral fee amount you believe is correct for each transaction, with rationale",
      "The transactions concerned and the referral fee amounts charged",
      "The date of each transaction"
    ],
    "recommended": [
      "Verify against the Selling on Amazon fee schedule first (the policy says to)"
    ],
    "rejection": [
      "Dispute contrary to the fee category guidelines in effect at the time of the transaction",
      "Insufficient documentation (declined and closed)",
      "Second claim for the same fee charge",
      "A pattern of invalid claims can cause further claims to be refused"
    ],
    "sources": [
      "https://sellercentral.amazon.com/help/hub/reference/external/GRRJCFXD6474GRLY?locale=en-US",
      "https://sellercentral.amazon.com/help/hub/reference/external/QHQGBTD7XB7EECN?locale=en-US",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/ce0bea71-dd81-4a08-808a-893ecc1572dd"
    ],
    "confidence": "high",
    "unverified": [
      "Whether the category guidelines document is machine-readable per SKU (not read)"
    ]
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
      "Classification of each discrepancy (units not shipped, research missing, extra shipped, research extra)"
    ],
    "recommended": [
      "Proof of delivery and tracking IDs",
      "Description of shipping boxes, product codes (UPC/EAN/JAN), missed prep",
      "PDF or JPEG invoices (staff-style post)"
    ],
    "rejection": [
      "Status 'Investigation completed - shipment contents counted and confirmed': units deemed short-shipped, no reimbursement",
      "Claim window expired",
      "Shipment canceled or deleted",
      "Seller did not ship the exact items and quantities in the shipping plan",
      "Filed before reconciliation finishes",
      "Seller-reported denial text: 'we didn't receive all expected quantities' (seller post, not Amazon)"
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
    ]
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
      "Not eligible under the FBA inventory reimbursement policy (account status, canceled shipment, item pending disposal and so on)",
      "Filed too early for a lost-in-transit claim (2024 rule)",
      "Filed outside the window"
    ],
    "sources": [
      "https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04",
      "https://sellercentral.amazon.com/seller-forums/discussions/t/81c3235d-4c44-47ba-96c5-883cecab3244",
      "https://sellercentral.amazon.com/help/hub/reference/external/200213130?locale=en-US"
    ],
    "confidence": "medium for fields (staff post), low for the window",
    "unverified": [
      "Window; whether the 2024 short windows were replaced"
    ]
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
      "Issue is carrier-related, insufficient proof, or invalid evidence submitted repeatedly (staff tips post)",
      "No reply within 7 days",
      "Refund issued by the seller, or return refused",
      "Order lost or damaged in return transit",
      "FBA orders, chargebacks, A-to-z claims, recalled products",
      "Returnless refund enabled by the seller's settings",
      "Refund not yet debited, or filed outside the window",
      "A second appeal or an appeal after the 7-day window (UK post)",
      "Claim for a non-eligible program"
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
    ]
  }
];
