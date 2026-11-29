# What the claim form asks for, per engine rule (D1 to D9)

Accessed 2026-11-29. Source for every row: docs/research/data/claim-checklists.json (US pages) and eu-claim-checklists.json (EU forum posts). Not re-read live for this note.

The eight generic IDs (Transaction Item ID, Order ID, Shipment ID, Removal Order ID, RMA ID, Tracking ID, FNSKU, ASIN) belong to lost or damaged, customer return, inbound, removal and SAFE-T claims. None of D1 to D9 files one of those.

| Rule | Is it a claim? | What the cited form asks for | IDs to print |
|---|---|---|---|
| D1 unit fee step | Only if the cause is a wrong weight or dimension. A published fee change is not a claim. | US (us-fba-fee-weight-dimensions): the fee report weight and dimensions; the charge by date, ASIN or FNSKU, fee type and amount; which value is wrong. Shipment IDs and FNSKUs are recommended, not required. EU: NOT_PUBLISHED_OR_NOT_FOUND. | None as a requirement. Name "ASIN or FNSKU" only for US, from the checklist rows. |
| D2 account-wide change | No. Likely a published schedule change. | Nothing. | None. |
| D3 dimensions | Yes, a US research request ("remeasure"). | Same US list as D1. DE (seller registered outside DE): certified dimensions, re-measurement request, no ID list read. ES: nothing published. | None. |
| D4 charged vs Fee Preview | No cited claim path. Fee Preview is an estimate up to 72 hours old. If size is the cause, treat as D3. | Undocumented for "charge differs from preview". | None. |
| D5 referral rate | US: yes (us-referral-fee-overcharge), but D5 is held (HELD_REFERRAL_CATEGORY) so no finding reaches this. | Custom Unified Transaction report, guideline entry, category and rationale, correct fee per transaction, transactions and amounts, dates. No ID type is named. EU: not researched. | None. |
| D6 surcharge | No cited claim path. | Undocumented. Amazon publishes the rate; no page says how to dispute a surcharge line. | None. |
| D7 unclassified lines | No. Our classification gap. | Nothing. | None. |
| D8 duplicate lines | No cited claim path. First check for a double upload. | Undocumented. | None. |
| D9 tier crossing | Only as D3. Estimate. | Same as D3. | None. |

Conclusion: no pack needs per-ID data. Where the form is documented (D1, D3, D9 US, D5 US) it names items to supply, not ID types. Where nothing is documented (D4, D6, D8, EU for all), the report should say the requirement is not stated for that rule.

## Live check of the US weight and dimensions form (2026-11-29)

Page: https://sellercentral.amazon.com/help/hub/reference/external/GL7U4JFSDXUTQAJ?locale=en-US ("FBA fees reimbursement policy: Weight and dimensions"). The page has no publication date. The page fetch returns only a shell, so the text below is the search excerpt of that page, read 2026-11-29. Excerpt, not the full page.

Confirmed on the page:
- Submit within 90 days of the date the fee was charged.
- Contact Selling Partner Support, open a research request; type "remeasure" in the search box and follow the widget.
- Before submitting: review the dimensions against what you expected, and get the weight and dimension data used in the fee calculation from the corresponding fee report (for example Monthly Storage Fees or Aged Inventory Surcharge).
- One claim per fee charge. Further claims for the same charge are declined.
- Not eligible for remeasurement if: the monthly remeasurement request limit is exceeded, no units are available in a fulfillment center, or the product was already remeasured twice in the past 60 days.
- Where seller and Amazon measurements differ, Amazon's measurement governs. Amazon reimburses only fees it confirms were charged on inaccurate weight or dimensions.

NOT on that page (come from the forum posts cited in claim-checklists.json, not this page): "the charge by date, ASIN or FNSKU, fee type and amount", "which value you believe is wrong", shipment IDs, FNSKUs, photos. Show these as evidence a seller may present, from forum posts of the dates in the data, not as a form requirement.

## Evidence to present versus IDs to obtain

Everything listed for D1, D3 and D9 (US) is EVIDENCE to present. The engine finding already carries order ID, SKU and the rows. None of it is an ID the seller must go and find. No D1 to D9 finding requires the seller to obtain any ID.

## UNDOCUMENTED rows are findings

For D4, D6, D8 and all EU stores, the finding is: "We could not find a documented claim path for this line." That is a true statement about what Amazon publishes, not a gap to fill.
