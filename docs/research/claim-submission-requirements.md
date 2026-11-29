# Claim submission requirements (what Amazon asks for, per claim type)

Accessed 2026-11-29. Read-only public research. Machine-readable copy: `data/claim-checklists.json` (same content, one object per claim type, for the report layer).

## How this was read, and how far to trust it

- Seller Central help pages need JavaScript and return an empty shell to a plain fetch. Their text was read from search excerpts of the live pages (full sections, not paraphrase). The pages carry no date. Every page is tagged "United States".
- "Amazon forum post" means a post on Amazon's Seller Forums by an Amazon-labelled account (names ending `_Amazon`) or a moderated Amazon series. Authorship is not shown for a few of them. They are Amazon statements but not policy text, and they sometimes disagree with each other.
- Posts by ordinary seller accounts are quoted only as "seller report" and carry no weight for any rule.
- Nothing here was verified by filing a claim. No account was used.

## What this means for the evidence pack (design consequences)

1. **A claim covers one charge, order, shipment or removal order.** Amazon states "one claim per fee charge" (FBA fee and referral fee), "one claim per Order ID" (SAFE-T) and "one claim per shipment" (UK post). No source states a limit on SKUs or on period length per claim, so the pack must be built per charge: a period roll-up is not something Amazon says it will accept. The pack can bundle many per-charge rows in one export, but each row must stand alone.
2. **Every claim needs an Amazon-side identifier we can pull from the seller's own reports**: Transaction Item ID (Inventory Ledger), Order ID, shipment ID, removal order ID, fee charge date and fee type. A settlement file alone does not give all of them. Missing identifiers must show as held-with-reason.
3. **Our evidence is the seller's own data, not proof Amazon is wrong.** For fee claims Amazon decides on its own measurement ("our measurement will govern"). The pack should say what to check, not that a refund is owed.
4. **The seller must attach what only the seller has**: invoices (ownership, sourcing cost), photos, tracking, measurements. The pack can list them as "to attach", never fill them.
5. **Windows conflict on four claim types** (lost/damaged, removal, SAFE-T, UK/EU). Those windows must not drive a hard "expired" verdict. Show "window unconfirmed" with the sources.
6. **Duplicate-claim risk:** Amazon says do not file the same issue through SAFE-T and FBA, and check the Reimbursements report first. The pack must include a "not already reimbursed" check.

## Reasons for rejection that the pack can pre-check
Already reimbursed; filed too early (customer return before 60 days, SAFE-T RMA before 15 days, lost units before reconciliation); outside window; second claim on the same charge; account not in normal status; seller-issued refund; seller's own measurements offered as proof; missing required documents.

## Checklists

### FBA fee discrepancy (wrong weight or dimensions)

- ID: `us-fba-fee-weight-dimensions`  Marketplace: US (Amazon.com help page); EU/UK equivalent not read
- Claim type to open: Selling Partner Support research request. Type 'remeasure' in the Selling Partner Support search box and follow the widget (remeasurement). Fee refund is requested as a 'Fee Correction' / 'Fees Charged in Error' case (Help > Contact Us > Shipping & FBA > FBA Issue > Fees Charged in Error, per Amazon staff post).
- Window: Within 90 days of the date the fee was charged (help page, undated, and Amazon staff post 2026-04-17). Non-itemised FBA fee errors (removal/disposal, prep and labeling): 18 months (staff post).
- Scope: One claim per fee charge. Extra claims for the same fee charge are declined. Number of SKUs or length of period per claim: NOT STATED. Evidence pack must be one row per fee charge.
- Confidence: high for the 90 days and one claim per charge; medium for the case path (forum post)

Evidence checklist (required):
- [ ] The weight and dimensions used in the fee calculation, taken from the corresponding fee report (for example the Monthly Storage Fees report or the Aged Inventory Surcharge report)
- [ ] The fee charge identified by date, ASIN/FNSKU, fee type and amount
- [ ] Which value you believe is wrong, and the review you did of the dimensions

Recommended:
- [ ] Shipment IDs and FNSKUs, product measurements and photos (staff post 2026-04-17 lists these)
- [ ] Previous case ID if a remeasure was already done (staff forum reply)

Stated reasons for rejection (check before filing):
- Request is outside 90 days of the charge
- Seller account exceeded the monthly remeasurement request limit (limit value not published)
- No available units for the listing in the fulfillment center
- Already remeasured twice in the past 60 days
- Second claim for the same fee charge
- Seller's own measurements: Amazon's verified measurement governs; staff reply says only fulfillment-center measurements can contest dimensions

Still unverified: Monthly remeasurement request limit value; EU/UK window and path for fee weight/dimension claims (not read from a primary page)

Sources: https://sellercentral.amazon.com/help/hub/reference/external/GL7U4JFSDXUTQAJ?locale=en-US  https://sellercentral.amazon.com/seller-forums/discussions/t/ce0bea71-dd81-4a08-808a-893ecc1572dd  https://sellercentral.amazon.com/seller-forums/discussions/t/c05a1c88-2c4d-456f-9849-bf8c282660f6

### Lost or damaged inventory in the fulfillment center

- ID: `us-fba-warehouse-lost-damaged`  Marketplace: US (UK: see conflict)
- Claim type to open: Fulfillment center operations claim. Damaged: Check warehouse damaged reimbursement status tool with the Transaction Item ID. Lost: case via Help > Get Support > Fulfillment by Amazon > FBA issue > Inventory Lost in Warehouse (staff post 2026-08-13).
- Window: CONFLICT. Amazon staff post 2026-08-13 (US): within 60 days of the date the loss or damage appears in reports. Staff post 2026-04-09 (US): 61 days. Staff post 2024-07-24: 60 days. Staff post 2026-04-06 (UK): 18 months. A post by a seller-handle author 2026-07-16 says 18 months. No primary help page text read gives the window. Not shipped as a deadline.
- Scope: One claim per event / per shipment. Advice (non-Amazon-staff author): one issue per case, do not bundle shipments or issue types. SKU count or period per claim: NOT STATED.
- Confidence: high for eligibility and rejection reasons (help page); low for the window (sources conflict)

Evidence checklist (required):
- [ ] Transaction Item ID from the Inventory Ledger report (or the FNSKU)
- [ ] Date and location of the loss or damage
- [ ] Disposition shown as Warehouse Damaged / Missing (M) in the ledger
- [ ] Check of the Reimbursements report that it was not already reimbursed

Recommended:
- [ ] Sourcing cost on the Manage Your Sourcing Cost page (Amazon otherwise uses its own estimate; maximum US$5,000 per unit)
- [ ] Invoices proving ownership

Stated reasons for rejection (check before filing):
- Account not in normal status (blocked, terminated, fraud) at filing, review or appeal
- Item defective or damaged by a customer
- Item pending disposal or disposed at your request
- Shipment canceled or deleted
- Item not registered in FBA when lost
- ASIN restricted, prohibited or suppressed (staff posts)
- Filed too early or already reimbursed automatically
- Carrier damage before reaching the fulfillment center
- Many premature or insufficiently researched requests in a short time (policy warns of delayed support or action)

Still unverified: The window for this claim in every marketplace

Sources: https://sellercentral.amazon.com/help/hub/reference/external/200213130?locale=en-US  https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04  https://sellercentral.amazon.com/seller-forums/discussions/t/969ce6b1-2baf-445a-830a-9ebcbdecf14e  https://sellercentral.amazon.com/seller-forums/discussions/t/81c3235d-4c44-47ba-96c5-883cecab3244  https://sellercentral.amazon.co.uk/seller-forums/discussions/t/2f44617d-9e1c-413e-94b0-d427524ceb82

### Customer return not received (refunded, item never came back)

- ID: `us-fba-customer-return-not-received`  Marketplace: US
- Claim type to open: FBA customer return claim. Enter the customer Order ID in the Check FBA order reimbursement status tool.
- Window: No sooner than 60 days and no later than 18 months after the customer refund or replacement (help page G9N934L7Y4SFWPJ4, undated; staff post 2026-08-13 agrees). The 2024-10-23 staff post said 60 to 120 days; the current help page differs.
- Scope: By Order ID. SKU count or period per claim: NOT STATED.
- Confidence: high (help page and staff post agree)

Evidence checklist (required):
- [ ] Customer Order ID
- [ ] Evidence you reconciled the Reimbursements report (not already reimbursed)
- [ ] Evidence you checked the FBA customer returns report (item not returned to inventory)
- [ ] Evidence you checked the Manage FBA Returns report (Amazon issued the refund or replacement)

Recommended:
- [ ] Be ready to give additional item details when the tool asks

Stated reasons for rejection (check before filing):
- Refund issued by the seller directly
- Item came back within 60 days and was sellable (returned to inventory, no reimbursement)
- Item returned unsellable because of customer damage, defect, recall or policy violation
- Refunded items that cannot be returned, unless Amazon is responsible
- Filed before 60 days

Still unverified: UK/EU: 45 days (staff post 2026-04-06) conflicts with 60 days

Sources: https://sellercentral.amazon.com/help/hub/reference/external/G9N934L7Y4SFWPJ4?locale=en-US  https://sellercentral.amazon.com/help/hub/reference/external/200379860?locale=en-US  https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04  https://sellercentral.amazon.com/seller-forums/discussions/t/81c3235d-4c44-47ba-96c5-883cecab3244

### Overcharged referral fee (wrong fee category)

- ID: `us-referral-fee-overcharge`  Marketplace: US (UK Spencer_Amazon post 2024-05-24 repeats the same policy, effective 2023-01-13)
- Claim type to open: Selling Partner Support research request (contact Selling Partner Support and open a research request). Appeal: ask in the same case for a second independent review; Amazon's appeal decision is final.
- Window: No window stated. The 90-day dispute window was removed effective 2021-12-02 (program policy changes page). Any reimbursement uses the referral rate effective on the date of the disputed transaction.
- Scope: One claim per fee charge. SKU count or period per claim: NOT STATED. Evidence pack must be per transaction.
- Confidence: high

Evidence checklist (required):
- [ ] The Custom Unified Transaction report from the Reports Repository for the period in which the wrong fee was charged
- [ ] The fee category guidelines that place the product in a different category (or the category you believe applies and your rationale if the guidelines do not name the product)
- [ ] The referral fee amount you believe is correct for each transaction, with rationale
- [ ] The transactions concerned and the referral fee amounts charged
- [ ] The date of each transaction

Recommended:
- [ ] Verify against the Selling on Amazon fee schedule first (the policy says to)

Stated reasons for rejection (check before filing):
- Dispute contrary to the fee category guidelines in effect at the time of the transaction
- Insufficient documentation (declined and closed)
- Second claim for the same fee charge
- A pattern of invalid claims can cause further claims to be refused

Still unverified: Whether the category guidelines document is machine-readable per SKU (not read)

Sources: https://sellercentral.amazon.com/help/hub/reference/external/GRRJCFXD6474GRLY?locale=en-US  https://sellercentral.amazon.com/help/hub/reference/external/QHQGBTD7XB7EECN?locale=en-US  https://sellercentral.amazon.com/seller-forums/discussions/t/ce0bea71-dd81-4a08-808a-893ecc1572dd

### Inbound (shipment to Amazon) discrepancy: units missing

- ID: `us-inbound-shipment-discrepancy`  Marketplace: US
- Claim type to open: Shipment reconciliation research request: Inventory > Shipments > Shipping Queue > Contents tab (Reconcile). Per product choose 'Research missing units' (or 'Units not shipped' / 'Extra units shipped' / 'Research extra units'), then Preview and Submit. Damaged inbound units: case via Help > Get Support with Shipment ID, proof of ownership and proof of delivery.
- Window: After the shipment is closed and within 9 months (staff post 2026-08-13). Status 'Claim window expired' exists. Reconciliation takes 2 to 30 days, sometimes 60. Shipments auto-close after 45 days (domestic) or 75 days (international) for shipments created after 2024-02-01. A 2024-07-24 staff post gave other numbers. Window value is staff-post only; the help page names the status but not the length.
- Scope: Per shipment and product. 'Only one claim per shipment' is stated in the UK staff post. SKU count per claim: NOT STATED; the Contents tab handles all discrepant products in one request.
- Confidence: high for the document requirement (help page); medium for the 9 months

Evidence checklist (required):
- [ ] Shipment ID
- [ ] Proof of inventory ownership: supplier invoice, receipt from another seller, or signed packing slip, showing quantity, product names matching the missing products, and date of purchase (price may be hidden)
- [ ] Classification of each discrepancy (units not shipped, research missing, extra shipped, research extra)

Recommended:
- [ ] Proof of delivery and tracking IDs
- [ ] Description of shipping boxes, product codes (UPC/EAN/JAN), missed prep
- [ ] PDF or JPEG invoices (staff-style post)

Stated reasons for rejection (check before filing):
- Status 'Investigation completed - shipment contents counted and confirmed': units deemed short-shipped, no reimbursement
- Claim window expired
- Shipment canceled or deleted
- Seller did not ship the exact items and quantities in the shipping plan
- Filed before reconciliation finishes
- Seller-reported denial text: 'we didn't receive all expected quantities' (seller post, not Amazon)

Still unverified: Window length from a primary help page

Sources: https://sellercentral.amazon.com/help/hub/reference/external/201214140?locale=en-US  https://sellercentral.amazon.com/help/hub/reference/external/200213130?locale=en-US  https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04  https://sellercentral.amazon.com/seller-forums/discussions/t/81c3235d-4c44-47ba-96c5-883cecab3244  https://sellercentral.amazon.com/seller-forums/discussions/t/e2abd798-40c8-4ac3-944f-b8b17662c4b0

### Removal order discrepancy (not received or damaged)

- ID: `us-removal-order-discrepancy`  Marketplace: US
- Claim type to open: Removals claim. 'Resolve a removal order issue' tool with the Removal Order ID.
- Window: CONFLICT. Staff post 2026-08-13: within 18 months of the shipment being delivered or lost. Staff post 2024-07-24: 15 to 75 days from shipment creation for items lost in transit, otherwise 60 days after delivery.
- Scope: By removal order. SKU count per claim: NOT STATED.
- Confidence: medium for fields (staff post), low for the window

Evidence checklist (required):
- [ ] Removal Order ID
- [ ] Shipment ID
- [ ] ASINs or FNSKUs
- [ ] Quantities affected

Recommended:
- [ ] Images of affected units when damaged
- [ ] Signature/delivery proof (seller forum threads, not Amazon)

Stated reasons for rejection (check before filing):
- Not eligible under the FBA inventory reimbursement policy (account status, canceled shipment, item pending disposal and so on)
- Filed too early for a lost-in-transit claim (2024 rule)
- Filed outside the window

Still unverified: Window; whether the 2024 short windows were replaced

Sources: https://sellercentral.amazon.com/seller-forums/discussions/t/0e07abc1-9026-4540-a005-153d9e78bf04  https://sellercentral.amazon.com/seller-forums/discussions/t/81c3235d-4c44-47ba-96c5-883cecab3244  https://sellercentral.amazon.com/help/hub/reference/external/200213130?locale=en-US

### SAFE-T reimbursement (seller-fulfilled orders)

- ID: `us-safet-seller-fulfilled`  Marketplace: US (UK post notes 60 days, same required fields)
- Claim type to open: SAFE-T claim: Orders > Manage SAFE-T Claims > File a new SAFE-T Claim. Select the reason that best describes the case, enter Order ID, RMA ID or Tracking ID, Check Eligibility, then submit.
- Window: CONFLICT. Amazon staff post (SAFE-T claims in 2026): 30 days from 2026-02-16, counted from the later of the return delivery scan and the refund date; lost shipments from the last scan. The help page G202188810 (undated) and the UK post (2025-09-25) say 60 calendar days. Use 30 days for US until a primary page confirms. Return-related claims: wait 15 business days after refund (staff tips post 2026-02-25); the help page says 15 days.
- Scope: One claim per Order ID. Coverage amounts: damaged return up to 50% of sales price, materially different item up to 100%, late return up to 20% (help page). SFP: US$5,000 cap per order (SFP page). SKU count: NOT STATED.
- Confidence: high for fields and exclusions; low for the window (conflict)

Evidence checklist (required):
- [ ] Order ID, RMA ID or Tracking ID
- [ ] The reason selected
- [ ] A statement of why Amazon should compensate you
- [ ] Photos of damage or of the difference, in jpg, jpeg, png or bmp, maximum 10 MB each
- [ ] For wrong or different item: images of shipped versus returned item, the return mailing label, and an official document with the original serial number, device identifier or IMEI
- [ ] Reply to investigator questions within 7 days

Recommended:
- [ ] Shipping label, tracking ID, delivery proof, signature confirmation or Claims Protected label (for never-received claims)
- [ ] Invoice from the sale (UK post)

Stated reasons for rejection (check before filing):
- Issue is carrier-related, insufficient proof, or invalid evidence submitted repeatedly (staff tips post)
- No reply within 7 days
- Refund issued by the seller, or return refused
- Order lost or damaged in return transit
- FBA orders, chargebacks, A-to-z claims, recalled products
- Returnless refund enabled by the seller's settings
- Refund not yet debited, or filed outside the window
- A second appeal or an appeal after the 7-day window (UK post)
- Claim for a non-eligible program

Still unverified: Which window is in force today (30 or 60 days)

Sources: https://sellercentral.amazon.com/help/hub/reference/external/G202188810?locale=en-US  https://sellercentral.amazon.com/seller-forums/discussions/t/b8806d8e-99ae-4884-8443-267861dc0e4e  https://sellercentral.amazon.com/seller-forums/discussions/t/4ac20fda-cc75-4d31-8ddb-937eda840215  https://sellercentral.amazon.co.uk/seller-forums/discussions/t/03563348-f2fb-462a-9c89-5b8dcc912505

## Held-with-reason strings (extend section D of rulepack-schema-proposal.md)

| Code | Exact reason string |
|---|---|
| `HELD_CLAIM_WINDOW_CONFLICT` | "Amazon sources disagree on the filing window for this claim: {figure A} ({source A, date}) versus {figure B} ({source B, date}). No deadline was calculated. Check Seller Central before relying on either." Every candidate in `us/claim-windows.json` is listed with its source; never a single deadline. |
| `HELD_CLAIM_ID_MISSING` | "The Amazon identifier this claim needs (Transaction Item ID, shipment ID or removal order ID) is not in the uploaded files, so the evidence row is incomplete." |
| `HELD_CLAIM_ATTACH` | "This claim needs documents only the seller has (invoice, photos or tracking). They are listed, not filled." |

## Not found, so not claimed
- The monthly remeasurement request limit.
- Any limit on SKUs or period length per claim.
- Primary help text for the removals, fulfillment center operations and shipment-to-Amazon claim pages (their names and tools are known from the policy page and forum posts; the pages themselves were not read).
- UK and EU help pages for any of these claim types (only the Amazon UK forum posts and the Dec 2024 policy PDF cited in amazon-fee-rules.md).
- Whether the US 90-day fee-claim window applies in the UK and EU.
