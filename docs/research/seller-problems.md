# Seller-problem database (v0.1)

Built 2026-11-29 from public sources. 23 problems: 15 invoice and 8 fee. 12 are already covered by a rule InvoiceGuard has, 2 are partly covered, 9 are uncovered.

Machine-readable version: `docs/research/seller-problems.json` in the same folder. Every entry carries the seller's own words, the source URL, the marketplace, the money involved where the seller stated it, how many independent mentions this pass found, and the rule that does or does not cover it.

## Why this exists

The QA workstream built its 30 test scenarios from our own documentation, so it is testing our assumptions against our assumptions. This file is the outside input: real problems, in sellers' words, from public forums, Reddit and vendor blogs. Each covered entry is a scenario seed. Each uncovered entry is roadmap evidence.

## The corpus at a glance

| ID | Problem | Market | Money stated | Coverage | Rules |
|---|---|---|---|---|---|
| SP-001 | Inbound placement fee lands as an unplanned per-unit cost after the shipment split | US | $0.42 per unit on a $9.50 landed cost, described as about 4% of landed cost | uncovered | none |
| SP-002 | Fulfilment fees charged on units that were still in transit and not checked in | US | about $214 across 40 units; 12 charges unexplained | uncovered | none |
| SP-003 | Fee overcharge after a re-measurement is corrected going forward but never refunded for past orders | US, EU | not stated | uncovered | none |
| SP-004 | Listings silently re-categorised, referral fee jumps from 8% to 15% | US, EU | 8% to 15% on about $4,200 of monthly sales through three ASINs | uncovered | none |
| SP-005 | Referral fee charged at the wrong category rate for years; the offer to make it good is token | IN | 18% charged instead of 6.5% for 3.5 years over 4,000+ units; $25 offered | uncovered | none |
| SP-006 | Reimbursement claim windows compressed to 60 days, so an unaudited account loses money silently | US, EU | not stated | uncovered | none |
| SP-007 | Storage and aged-inventory surcharges compound on slow movers until removal is the only exit | US, EU | 'over $1k in storage fees' in one thread; the other describes 180 to 270 day surcharge tiers without a figure | uncovered | none |
| SP-008 | Lost-shipment reimbursement refused on a proof-of-delivery technicality | US | not stated | uncovered | none |
| SP-009 | Invoice Defect Rate over the 5% threshold, and the seller does not know that FBA sellers still owe invoices | UK, EU | not stated | covered | IG-F4, IG-E2 |
| SP-010 | 100% invoice defect rate with no idea what an invoice defect is | US, EU | not stated | covered | IG-F4, IG-E2 |
| SP-011 | Amazon does not tell the seller when a business order arrives, so the 24-hour upload is missed | UK, EU | not stated | covered | IG-F4, IG-E2 |
| SP-012 | Seller cannot find where to upload an invoice, or whether Amazon is already invoicing for them | CA, US, UK | not stated | covered | IG-F4, IG-E2, IG-E3 |
| SP-013 | Account flagged for conflicting with the Amazon Business invoicing policy while not VAT registered | UK | not stated | partial | IG-E3, IG-E2 |
| SP-014 | VCS stops generating invoices for a country, and Amazon refuses to create the missing ones afterwards | DE, EU | not stated | covered | IG-F4, IG-E2, IG-E5 |
| SP-015 | VCS Lite stops creating invoices after a connector update | DE | not stated | covered | IG-F4, IG-E2 |
| SP-016 | Amazon issues the invoice but the seller's accounting never receives the data | DE | not stated | covered | IG-F5, IG-F2 |
| SP-017 | A return after invoicing needs a rectificativa, not an edited invoice | ES | worked example: 1 unit returned, -49.50 EUR net, -10.40 EUR VAT at 21%, -59.90 EUR total | covered | IG-F7, IG-E4, ES-RECT-WHEN, ES-RECT-CONTENT |
| SP-018 | Buyer asks the seller to change an invoice already issued | ES | not stated | partial | IG-F7, IG-E4 |
| SP-019 | The 24-hour obligation applies whether or not the buyer asks | UK, EU | not stated | covered | IG-E2, IG-F4 |
| SP-020 | No invoice generator in Seller Central; sellers are told to make one themselves | UK, EU | not stated | covered | IG-E3, ES-INV-CONTENT |
| SP-021 | Accountants cannot tell whether an Amazon marketplace invoice is intra-community, domestic or third-country | ES | not stated | uncovered | none |
| SP-022 | Amazon changes the VAT invoice number format and every downstream system has to follow | EU | not stated | covered | IG-E6, ES-INV-NUMBERING |
| SP-023 | IDR high enough that the seller fears losing the Buy Box | US, EU | not stated | covered | IG-F4, IG-E2 |

## What is covered, and by which rule

- **ES-INV-CONTENT**: SP-020
- **ES-INV-NUMBERING**: SP-022
- **ES-RECT-CONTENT**: SP-017
- **ES-RECT-WHEN**: SP-017
- **IG-E2**: SP-009, SP-010, SP-011, SP-012, SP-013, SP-014, SP-015, SP-019, SP-023
- **IG-E3**: SP-012, SP-013, SP-020
- **IG-E4**: SP-017, SP-018
- **IG-E5**: SP-014
- **IG-E6**: SP-022
- **IG-F2**: SP-016
- **IG-F4**: SP-009, SP-010, SP-011, SP-012, SP-014, SP-015, SP-019, SP-023
- **IG-F5**: SP-016
- **IG-F7**: SP-017, SP-018

The covered cluster is the one the product was built for: a business order that needs the seller's own invoice, the one-business-day deadline, Amazon's verdict on the upload, and the correction pair after a return. Sellers describe this cluster constantly and in almost the same words (SP-009 to SP-020).

## The uncovered list, which is the roadmap

9 entries have no rule behind them. All 8 fee problems are in this group, plus one accounting-side case.

- **SP-001** Inbound placement fee lands as an unplanned per-unit cost after the shipment split (US). Seller budgets a landed cost, then the placement fee for a multi-location split eats margin. The complaint is not that the fee exists but that the amount is only visible after the split is chosen, and the 'free' option needs carton counts the seller cannot meet. _InvoiceGuard has no fee layer. Nothing in the rules engine reads the fee report or Send to Amazon options._
- **SP-002** Fulfilment fees charged on units that were still in transit and not checked in (US). A 43-unit inbound shipment had not been checked in, yet 40 fulfilment charges appeared. The seller reconciled twice; 28 charges later tied to real orders (reporting lag) and 12 tied to nothing. _Fee report is not a source InvoiceGuard reads. No fee-to-order reconciliation exists._
- **SP-003** Fee overcharge after a re-measurement is corrected going forward but never refunded for past orders (US, EU). Seller wins the re-measurement, loses the refund. Support treats a corrected fee preview as closing the past overcharge. Replies describe it as hit or miss and say borderline size tiers are refused. _No fee audit. The pattern (a corrected measurement implies a past overcharge) is exactly the kind of arithmetic rule the engine could hold, but no fee source is read._
- **SP-004** Listings silently re-categorised, referral fee jumps from 8% to 15% (US, EU). Category drives the referral rate. A silent category change doubles the fee on every sale until someone notices. Seller Support is the only route and it moves slowly. _No referral-fee tracking. Would need the fee/preview report per ASIN over time._
- **SP-005** Referral fee charged at the wrong category rate for years; the offer to make it good is token (IN). A long-running wrong rate. The seller's own estimate of the loss is thousands; the reimbursement offered was $25. Replies discuss hiring a firm for 10-15% of the recovered value. _Same gap as SP-004._
- **SP-006** Reimbursement claim windows compressed to 60 days, so an unaudited account loses money silently (US, EU). The claim window is the deadline that makes every other fee problem expensive. A seller who does not reconcile monthly loses the right to claim. Reimbursement is now on manufacturing cost, which Amazon estimates low when the seller has not submitted a cost. _InvoiceGuard's deadline machinery (IG-E2) is document deadlines. It has no fee-claim deadline concept, although the same countdown and hold logic would fit._
- **SP-007** Storage and aged-inventory surcharges compound on slow movers until removal is the only exit (US, EU). Storage cost against turnover: the seller is choosing between Prime eligibility and surcharges. The related thread is a seller asking for advice after being charged over $1k in storage fees in a month. _No inventory-age or storage-fee tracking._
- **SP-008** Lost-shipment reimbursement refused on a proof-of-delivery technicality (US). Amazon loses or damages stock, then refuses the claim because the seller's proof of delivery does not match the required form. The seller carries the loss. _No shipment or reimbursement tracking._
- **SP-021** Accountants cannot tell whether an Amazon marketplace invoice is intra-community, domestic or third-country (ES). The accountant receiving an Amazon seller invoice cannot classify it: Chinese issuer, VAT charged, no EU establishment shown. A second thread asks whether an Amazon Business invoice from Luxembourg is reverse charge, 349 or 303. _This is the buyer/accountant side of the document. InvoiceGuard issues and checks the seller's own documents; it does not read documents a seller receives. Adjacent rather than in scope, but it shows why the issuer fields matter._

The fee problems share one shape: a number Amazon publishes that nobody reconciles against the seller's own expectations, with a claim window that closes. The engine already has the two pieces this needs, a comparison that produces a finding and a deadline that holds work. What is missing is a fee source and fee rule ids.

## Partly covered, and exactly what is missing

- **SP-013** Account flagged for conflicting with the Amazon Business invoicing policy while not VAT registered. The country content rules require VAT invoice fields, and a seller with no VAT number would be held rather than guessed (the engine holds instead of inventing). What is missing is the receipt path: a rule that says 'no VAT registration, so the correct document is a receipt with these fields' does not exist.
- **SP-018** Buyer asks the seller to change an invoice already issued. The repair engine handles Amazon billing-data corrections (CorrectionReversal pairs) and can issue a rectificativa on approval. It does not have an entry point for 'buyer asked me, there is no Amazon correction row'.

## How QA should use it

Each entry carries a `qa_hint`: the input shape and what the engine should produce today. The three highest-value scenario groups:

1. **The deadline and the missing document** (SP-009, SP-011, SP-014, SP-015, SP-019). A VIDR with business orders the seller never invoiced, across a month boundary. Expected: every one listed with its due date, the blown ones marked as defects already, nothing invented.
2. **The correction after a return** (SP-017, SP-018). One correction pair with one side accepted, one with both, one where Amazon never recorded a correction at all. Expected: CORRECTION_PAIR_OPEN until both sides are accepted, and an honest 'nothing to repair' for the third.
3. **Books against Amazon** (SP-016). An accepted invoice at Amazon that the accounting export does not contain. Expected: one BOOKS_GAP with the period stated, and no closure from a declaration.

## Method

- Sources: Amazon Seller Forums threads (through the seller-forum.com mirror and, where the forum itself could not be opened, from search result titles), Reddit threads read through the public JSON endpoint, German ERP vendor forums, a German e-commerce tax blog, a Spanish accounting publication, and Spanish accountant forums.
- Discovery: targeted searches per problem family, then the thread itself. Quotes are copied from the page, trimmed with an ellipsis where cut. Non-English quotes are kept in the original language.
- No seller was contacted. No account was created. Nothing in this file identifies a seller: the quotes are the public text of public posts.

## Limitations, stated so nobody over-reads this

- **Frequency is not measured.** `mentions_found` is how many independent threads one bounded search surfaced, not a rate. Treat it as a floor, not a share.
- **Amazon Seller Forums cannot be opened in this browser.** Amazon domains are blocked for this account, so Seller Central threads are either read through the seller-forum.com mirror or recorded as `snippet_only` (title and search excerpt). The snippet-only entries are marked in the JSON.
- **The mirror is a secondary source.** Announcement reposts on seller-forum.com say 'reposted from Amazon Europe' but they are not an Amazon channel. They are recorded as mirror content, and no policy claim in this file should be quoted as if it came from Amazon.
- **Some Reddit posts read as marketing-seeded** (a well-formatted complaint followed by a vendor-shaped reply). They are included because the complaint itself is stated publicly, but they are weak evidence of frequency and are not used to support any product claim.
- **Competitor reviews are thin in this pass.** easybill's Trustpilot page returned mostly positive content and Amainvoice's OMR score is 4.6 from 26 reviews, so no complaint cluster was extracted from either. YouTube was not mined: video pages do not fetch as text and I did not want to guess at content from titles alone.
- **Marketplace mix is US-heavy on the fee side and UK/DE/ES on the invoice side.** The fee sources are English-language Reddit. Fee problems in the EU marketplaces are likely the same but are not separately evidenced here.

## Next pass, in priority order

1. Fee sources with real numbers: the FBA fee report and the reimbursement policy pages, so the fee problems become testable rules rather than a list.
2. ES and IT seller forums for invoice problems, since Spain is the pilot market and the ES evidence so far is mostly accounting-side.
3. Competitor complaint mining done properly: Trustpilot and OMR review text for Amainvoice, easybill, Taxdoo and Hellotax, filtered for invoice and correction complaints.
4. A VIDR sample with real correction pairs, to check SP-017 and SP-018 against data rather than description.

## Sources

- https://www.reddit.com/r/Amazonsellercentral/comments/1x8v76j/inbound_placement_fee_added_042_per_unit_on_my/ (reddit.com, reddit, 2026-10-18)
- https://www.reddit.com/r/AmazonFBA/comments/1wur2w1/amazon_billed_me_fba_fulfillment_fees_on_43_units/ (reddit.com, reddit, 2026-10-01)
- https://www.reddit.com/r/FulfillmentByAmazon/comments/1mev6xq/anyone_having_success_with_fba_fee_reimbursement/ (reddit.com, reddit, 2025-08-01)
- https://www.reddit.com/r/FulfillmentByAmazon/comments/10yw96k/cant_get_reimbursement_for_overcharged_fba_fees/ (reddit.com, reddit, 2023-02-10)
- https://www.reddit.com/r/Amazonsellercentral/comments/1wtyi6o/3_of_my_listings_got_silently_moved_to_a/ (reddit.com, reddit, 2026)
- https://www.reddit.com/r/AmazonFBA/comments/1gmckzz/referral_fees_reimbursement_urgent_help_pls/ (reddit.com, reddit, 2024-11-08)
- https://www.reddit.com/r/AmazonFBA/comments/1t30e5j/amazon_compressed_reimbursement_claim_windows_to/ (reddit.com, reddit, 2026-05-03)
- https://www.reddit.com/r/AmazonSeller/comments/1re54ow/slow_movers_racking_up_aged_inventory_surcharges/ (reddit.com, reddit, 2026)
- https://www.reddit.com/r/Amazonsellercentral/comments/10b2qdx/advice_wanted_charged_over_1k_in_storage_fees/ (reddit.com, reddit, 2023-01-13)
- https://www.reddit.com/r/FulfillmentByAmazon/comments/xjdrqc/reimbursement_for_lost_units_denied_because_pod/ (reddit.com, reddit, unknown)
- https://www.reddit.com/r/FulfillmentByAmazon/comments/ri1fy0/amazon_freight_ltl_lost_my_shipment_support_is/ (reddit.com, reddit, unknown)
- https://seller-forum.com/t/invoice-defect-rate-has-exceeded-the-threshold/7195 (seller-forum.com, forum-mirror, 2025-11-18)
- https://www.reddit.com/r/AmazonFBATips/comments/1jxex7v/does_anyone_know_why_i_have_this/ (reddit.com, reddit, 2025-04-12)
- https://www.reddit.com/r/FulfillmentByAmazon/comments/1h0bvoi/help_uploading_invoices_for_fba_business_customers/ (reddit.com, reddit, 2024-11-26)
- https://seller-forum.com/t/no-invoice-uploaded-note/7835 (seller-forum.com, forum-mirror, 2025-02-25)
- https://www.reddit.com/r/AmazonSeller/comments/1kyhlwa/how_do_i_upload_an_invoice_to_a_business_customer/ (reddit.com, reddit, 2025-05-29)
- https://seller-forum.com/t/your-account-is-in-conflict-with-amazon-business-invoicing-policy/731 (seller-forum.com, forum-mirror, 2023-06-16)
- https://www.lautenbacher.io/en/ecommerce-en/amazon-vcs-is-not-generating-invoices/ (lautenbacher.io, vendor-blog, 2025-04-25)
- https://sellercentral.amazon.co.uk/seller-forums/discussions/t/90a3cb3c-a022-47ca-9bea-87e0ecefcd7b (sellercentral.amazon.co.uk, seller-forum, unknown)
- https://forum.jtl-software.de/threads/amazon-rechnungen-werden-seit-update-nicht-mehr-erstellt-vcs-lite-1-10-10-3-auf-1-10-14-3.241394/ (forum.jtl-software.de, vendor-forum, 2025-10-27)
- https://forum.jtl-software.de/threads/fehlende-vcs-rechnungsdaten-brauchen-dringend-hilfe.208798/ (forum.jtl-software.de, vendor-forum, 2023-07-25)
- https://miross.io/es/blog/factura-rectificativa-marketplace-returns/ (miross.io, vendor-blog, 2026-11-23)
- https://sellercentral.amazon.es/seller-forums/discussions/t/309d90ba-7105-4103-8166-0af730d2e1af (sellercentral.amazon.es, seller-forum, unknown)
- https://sellercentral.amazon.es/seller-forums/discussions/t/38ebd799-d137-4c93-bf7f-f10a48bd8abe (sellercentral.amazon.es, seller-forum, unknown)
- https://seller-forum.com/t/customer-asked-for-invoice/1411 (seller-forum.com, forum-mirror, 2023-07-24)
- https://foros.plangeneralcontable.com/viewtopic.php?f=1&t=78958 (foros.plangeneralcontable.com, accounting-forum, 2021-07-28)
- https://foros.plangeneralcontable.com/viewtopic.php?f=1&t=82579 (foros.plangeneralcontable.com, accounting-forum, 2024-04-15)
- https://seller-forum.com/t/change-to-value-added-tax-vat-invoice-number-format-effective-as-of-january-1-2025/7613 (seller-forum.com, forum-mirror, 2024-12-01)
- https://sellercentral.amazon.com/seller-forums/discussions/t/535c39b9-c5ee-4621-8868-50f14ae83a66 (sellercentral.amazon.com, seller-forum, unknown)
- https://sellercentral.amazon.de/seller-forums/discussions/t/f0b7d30f-3158-4431-a7d4-956efd20e46a (sellercentral.amazon.de, seller-forum, unknown)
