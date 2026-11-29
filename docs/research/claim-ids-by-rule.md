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
