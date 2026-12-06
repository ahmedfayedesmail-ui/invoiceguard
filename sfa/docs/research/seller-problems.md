# Seller-problem database (v1.0)

Built 2026-12-03 from public sources. 42 problems (31 invoice, 8 fee, one books case, two risk cases). 18 covered by a rule InvoiceGuard has today, 7 partly covered, 16 uncovered, 1 recorded as a conflict that needs a decision. Eight fee rule specs are in this version, each written so the engine could act on it.

Three duty maps answer a legal question per order: the Spanish B2C simplified-invoice map, the Italian SDI transmission state and the German invoice duty. They sit after the reference artifacts.

Machine-readable version: `docs/research/seller-problems.json`. Every entry carries the seller's own words, the source URL, the marketplace, the money where stated, how many independent mentions this pass found, and the rule that does or does not cover it.

## What is new in v1.0

Three problems from the 2026-12-01 to 2026-12-03 monitoring passes, all snippet_only because the forum pages cannot be opened from the research account, plus one market signal. All three new problems are documents Amazon issued, not documents the seller issued.

- **SP-040.** Spain forum: VCS invoices have carried the wrong address since August, Amazon acknowledged the error, and it is unfixed. Uncovered: the engine can flag an address mismatch on an Amazon-issued invoice as evidence about Amazon, never as a seller error.
- **SP-041.** JTL forum: how to correct a VCS Lite invoice when the recipient changed after issue. Uncovered: correction rules cover seller-issued corrections; who corrects an Amazon-issued VCS Lite invoice is open.
- **SP-042.** A buyer-side complaint (ReclaBox, 2026-12-02): a wrong invoice from Amazon, documented, no correction. Evidence the failure is visible to buyers, not only sellers.
- **CS-007.** AVASK reports Amazon's own VAT Services program has closed and publishes 2026 options for affected sellers. Demand-side context only.

What they change, in one line: a growing share of the evidence is about Amazon-issued documents, so the engine's job there is detection and careful wording, not correction.

## What is new in v0.9

Two entries from a German trade-association report of a July 2026 incident, which is the first evidence in this file that Amazon's own invoice state can be wrong. Plus one competitor price point.

- **SP-038.** Invoices Amazon had confirmed as uploaded were displayed as missing. One seller crossed the invoice defect threshold and received a policy warning naming possible account deactivation. Amazon's own statement to the association says a change to an invoice service caused it, that it was fixed, and that there was no effect on seller or account status. Both statements are recorded, because they do not fit together.
- **SP-039.** A seller whose invoice showed as missing tried to re-upload it and was refused because the invoice number was not accepted. Changing the number to 123456 made the PDF go through. The workaround repairs Amazon's state and breaks the numbering.
- **CS-006.** Amainvoice publishes flat 43 EUR per month, or 0.24 EUR per document capped at 153 EUR per month, or 0.16 EUR capped at 279 EUR. That is the price anchor for a later comparison, not a current one.

What SP-038 changes for the product, in one line: an Amazon state is evidence about Amazon, not about whether the document exists. The engine must never say "you never issued this invoice" on the strength of an Amazon status, and must never suggest the 123456 workaround.

## What is new in v0.8

A correction that changes the roadmap, made after the ingest workstream read the actual column list of the FBA Fee Preview report.

- The report has no referral rate column and no referral fee category. It has `estimated-referral-fee-per-unit`, an amount, next to `your-price`. `product-group` is Amazon's catalog grouping and nothing establishes that it equals the referral-fee category.
- So FR-004 and FR-005 are not zero-seller-input rules. They need one small ASIN-to-category CSV from the seller, or a derived rate (amount divided by price) that is an inference rather than a fact. Both entries are rewritten with that requirement, and the difference between a small CSV and handing over the books is stated rather than blurred.
- FR-002 survives and improves: it needs no new reader at all, only settlement rows that already exist, so it is the first new fee rule and it is buildable today.

## What is new in v0.7

The category question answered. Amazon's FBA Fee Preview report carries a `product-group` column per SKU, so FR-004 and FR-005 keep their zero-seller-input classification. The two conditions are stated: map `product-group` to the referral-fee schedule, and keep our own snapshots so there is a history to compare against.

## What is new in v0.6

Two things the parent asked for. Competitor mining done properly through the review platforms, which produced one specific and useful finding rather than a score. And the fee specs checked against the report schemas, which produced a hard answer: none of the eight can run today, and one reader unblocks six of them.

## What is new in v0.5

Evidence direction for the eight fee specs: which side of the market holds the proof for each, what Amazon's own files prove on their own, what only the seller can supply, what a claim has to show, and where a claim would be refused. Three of the eight can produce a defensible number from Amazon's files with nothing typed by the seller; two can never be a claim.

## What is new in v0.4

Germany, read from primary law: para. 14 UStG in full, para. 14a UStG in full, and para. 33 UStDV in full, all fetched from gesetze-im-internet.de today. Twelve cases, the small-invoice content list against the full one, the numbering shape, and what a seller registered outside Germany is actually told to do.

The finding that matters: Germany has the same defect class as Spain, in the second market. `DE-INV-CONTENT` requires a number, an operation date, a buyer name, a buyer address and split totals unconditionally, and a compliant Kleinbetragsrechnung omits four of those five. Germany also inverts the Spanish duty: a consumer sale carries no invoice obligation at all.

## What is new in v0.3

Two duty maps, read from primary law rather than from advisers, because the parent asked for the B2C half of the Spanish duty and then the Italian transmission state.

1. **Spain, which B2C sale needs which document.** Read from the BOE consolidated text of RD 1619/2012 (arts. 4, 5, 6 and 7) and the AEAT 2026 VAT manual. Nine cases, the content difference between the two document types, the series separation, and the eight things the product would have to hold. The finding that matters: our content and numbering rules, applied to a compliant simplified invoice, would report failures that do not exist.
2. **Italy, the SDI transmission state.** The scope is already right in the pack. What is missing is the receipt: delivery, failed delivery or rejection with an error code, which is a state the engine has no field for and Amazon's verdict does not carry.
3. **One Amazon field worth knowing about.** The VIDR has `recommended-invoice-format` and `buyer-e-invoice-account-id`. Both are empty or single-valued in the public sample, so they are recorded as candidates, not as inputs.

Nothing in v0.2 was withdrawn. The problem corpus stays at 37 entries.

## What is new in v0.2

1. Spain and Italy mined for the invoice duty as sellers and their advisers state it in their own languages. Spain is the pilot market, so this section is the one to read first.
2. The eight fee problems turned into rule specs FR-001 to FR-008, with the data each needs, what it computes, what evidence a claim would carry, and which machinery it reuses.
3. A public VIDR sample found and checked against our parser, plus a VCS change dated 1 June 2026.
4. Competitor signals, including one that is explicitly unverified.

## The corpus at a glance

| ID | Problem | Market | Money stated | Coverage | Rules |
|---|---|---|---|---|---|
| SP-001 | Inbound placement fee lands as an unplanned per-unit cost after the shipment split | US | $0.42 per unit on a $9.50 landed cost, described as about 4% of landed | uncovered | none |
| SP-002 | Fulfilment fees charged on units that were still in transit and not checked in | US | about $214 across 40 units; 12 charges unexplained | uncovered | none |
| SP-003 | Fee overcharge after a re-measurement is corrected going forward but never refunded for past or | US, EU | not stated | uncovered | none |
| SP-004 | Listings silently re-categorised, referral fee jumps from 8% to 15% | US, EU | 8% to 15% on about $4,200 of monthly sales through three ASINs | uncovered | none |
| SP-005 | Referral fee charged at the wrong category rate for years; the offer to make it good is token | IN | 18% charged instead of 6.5% for 3.5 years over 4,000+ units; $25 offer | uncovered | none |
| SP-006 | Reimbursement claim windows compressed to 60 days, so an unaudited account loses money silently | US, EU | not stated | uncovered | none |
| SP-007 | Storage and aged-inventory surcharges compound on slow movers until removal is the only exit | US, EU | 'over $1k in storage fees' in one thread; the other describes 180 to 2 | uncovered | none |
| SP-008 | Lost-shipment reimbursement refused on a proof-of-delivery technicality | US | not stated | uncovered | none |
| SP-009 | Invoice Defect Rate over the 5% threshold, and the seller does not know that FBA sellers still  | UK, EU | not stated | covered | IG-F4, IG-E2 |
| SP-010 | 100% invoice defect rate with no idea what an invoice defect is | US, EU | not stated | covered | IG-F4, IG-E2 |
| SP-011 | Amazon does not tell the seller when a business order arrives, so the 24-hour upload is missed | UK, EU | not stated | covered | IG-F4, IG-E2 |
| SP-012 | Seller cannot find where to upload an invoice, or whether Amazon is already invoicing for them | CA, US, UK | not stated | covered | IG-F4, IG-E2, IG-E3 |
| SP-013 | Account flagged for conflicting with the Amazon Business invoicing policy while not VAT registe | UK | not stated | partial | IG-E3, IG-E2 |
| SP-014 | VCS stops generating invoices for a country, and Amazon refuses to create the missing ones afte | DE, EU | not stated | covered | IG-F4, IG-E2, IG-E5 |
| SP-015 | VCS Lite stops creating invoices after a connector update | DE | not stated | covered | IG-F4, IG-E2 |
| SP-016 | Amazon issues the invoice but the seller's accounting never receives the data | DE | not stated | covered | IG-F5, IG-F2 |
| SP-017 | A return after invoicing needs a rectificativa, not an edited invoice | ES | worked example: 1 unit returned, -49.50 EUR net, -10.40 EUR VAT at 21% | covered | IG-F7, IG-E4, ES-RECT-WHEN, ES-RECT-CONTENT |
| SP-018 | Buyer asks the seller to change an invoice already issued | ES | not stated | partial | IG-F7, IG-E4 |
| SP-019 | The 24-hour obligation applies whether or not the buyer asks | UK, EU | not stated | covered | IG-E2, IG-F4 |
| SP-020 | No invoice generator in Seller Central; sellers are told to make one themselves | UK, EU | not stated | covered | IG-E3, ES-INV-CONTENT |
| SP-021 | Accountants cannot tell whether an Amazon marketplace invoice is intra-community, domestic or t | ES | not stated | uncovered | none |
| SP-022 | Amazon changes the VAT invoice number format and every downstream system has to follow | EU | not stated | covered | IG-E6, ES-INV-NUMBERING |
| SP-023 | IDR high enough that the seller fears losing the Buy Box | US, EU | not stated | covered | IG-F4, IG-E2 |
| SP-024 | The 24-hour upload deadline as Spanish advisers state it | ES | not stated | covered | IG-E2, IG-F4 |
| SP-025 | In Spain every sale needs an invoice, but B2C may be a simplified invoice while B2B and intra-E | ES | simplified invoice threshold quoted as 3.000 EUR VAT included for reta | partial | IG-E3, ES-INV-CONTENT |
| SP-026 | VCS may issue the invoice in the seller's name, but the seller stays the obligor | ES, EU | not stated | covered | IG-F4, IG-F5 |
| SP-027 | Accountants do not cross Amazon Business invoices with the ledger or the SII | ES | not stated | uncovered | none |
| SP-028 | Two Spanish advisers disagree on how a refund is documented | ES | not stated | partial | ES-RECT-WHEN, IG-F7 |
| SP-029 | Sellers report Amazon issuing customer invoices without VAT | ES | not stated | partial | IG-F4, IG-E3 |
| SP-030 | How to invoice a non-business buyer who has no tax id | ES | not stated | partial | IG-E3 |
| SP-031 | Seller cannot obtain the buyer's data needed to issue the invoice | ES | not stated | covered | IG-E3, IG-F4 |
| SP-032 | An intra-community invoice issued with 21% VAT included | ES | not stated | covered | IG-E1, IG-E3 |
| SP-033 | Spanish sellers fear a Hacienda inspection over Amazon invoicing | ES | not stated | uncovered | none |
| SP-034 | VCS changes from per-unit to per-shipment VAT calculation from 1 June 2026 | IT, EU | not stated | covered | IG-E6, IG-F4 |
| SP-035 | Italian invoices never reach the SDI | IT | not stated | uncovered | IT-SDI-SCOPE |
| SP-036 | Seller removed from the VAT calculation service | IT | not stated | covered | IG-F4, IG-E2 |
| SP-037 | Two different Verifactu deadlines are circulating for Spanish sellers | ES | not stated | conflict | ES-VERIFACTU, IG-E6 |
| SP-038 | Amazon showed an uploaded invoice as missing and a seller crossed the defect threshold on it | DE, EU | no amount; a policy warning naming possible deactivation | partial | IG-F4 |
| SP-039 | Re-upload refused on the invoice number, and a dummy number got it through | DE, EU | not stated | uncovered | none |

## Spain and Italy, the pilot market first

Spain is where the product launches, so these are the entries that should shape the first market's copy, rules and defaults.

- **The deadline is the same everywhere.** Spanish advisers state it exactly as the UK and DE forums do: business customers, 24 working hours from shipment (SP-024). No separate Spanish deadline logic is needed. What is needed is Spanish content rules, which the pack already has.
- **The Spanish obligation is wider than the Amazon duty.** Every sale needs an invoice; B2C may be a simplified invoice up to 3.000 EUR VAT included; B2B and intra-EU always need the full invoice (SP-025). The product models only the full invoice, so the B2C half of the Spanish duty is invisible to it.
- **VCS issuing does not move the obligation.** 'El VCS puede expedirlas en tu nombre, pero tú sigues siendo el obligado y quien declara' (SP-026). This is the sentence the Spanish market needs to hear, and it is already the product's premise.
- **The accountant is the buyer in Spain, not the seller.** A Spanish firm lists the Amazon Business invoice block as the most forgotten of its eight problem areas, and says almost nobody crosses those invoices with the libro registro or the SII (SP-027). That is the strongest argument yet for an accountant-facing view later, and it is out of today's scope.
- **Buyer data and document type are the two Spanish frictions.** Sellers cannot find the buyer's fiscal data (SP-031, covered: the VIDR carries billing data), and they do not know which document a consumer without a NIF gets (SP-030, partial: no simplified invoice type).
- **Intra-EU VAT errors are the covered case.** 'Factura intracomunitaria con IVA 21% incluido' (SP-032) is exactly what the VIES check and the exemption note prevent.
- **Italy brings a channel we do not track.** Invoices that never reach the SDI (SP-035) are a second delivery obligation with its own acceptance state, and we track only Amazon's. The IT pack has an SDI scope rule but no transmission check.
- **Italy also confirms our grouping.** VCS moves from per-unit to per-shipment VAT calculation on 1 June 2026 (SP-034, RA-002). InvoiceGuard already groups per shipment.

### The two conflicts, which are decisions and not code

- **How a Spanish refund is documented.** One adviser says a refund is not a rectificativa and is imputed to the refund period; another says a returned sale is documented by a rectificativa, declared in boxes 14 and 15 of the rectification period or a later one within a year, citing art. 89.Cinco LIVA (SP-028). Our engine implements the rectificativa route. Both readings are from 2026 Spanish advisers. This needs a decision, and until then the correction card should not assert a period.
- **The Verifactu date.** A 2026 adviser page says January and July 2027; our own research recorded 6 October 2028 from RDL 43/2026 (BOE-A-2026-24701, pending convalidation) (SP-037). Neither should be published or used to hold documents until the BOE text is read. The pack entry is marked roadmap, which is the right state for it.

## What is covered, and by which rule

- **ES-INV-CONTENT**: SP-020, SP-025
- **ES-INV-NUMBERING**: SP-022
- **ES-RECT-CONTENT**: SP-017
- **ES-RECT-WHEN**: SP-017, SP-028
- **ES-VERIFACTU**: SP-037
- **IG-E1**: SP-032
- **IG-E2**: SP-009, SP-010, SP-011, SP-012, SP-013, SP-014, SP-015, SP-019, SP-023, SP-024, SP-036
- **IG-E3**: SP-012, SP-013, SP-020, SP-025, SP-029, SP-030, SP-031, SP-032
- **IG-E4**: SP-017, SP-018
- **IG-E5**: SP-014
- **IG-E6**: SP-022, SP-034, SP-037
- **IG-F2**: SP-016
- **IG-F4**: SP-009, SP-010, SP-011, SP-012, SP-014, SP-015, SP-019, SP-023, SP-024, SP-026, SP-029, SP-031, SP-034, SP-036
- **IG-F5**: SP-016, SP-026
- **IG-F7**: SP-017, SP-018, SP-028
- **IT-SDI-SCOPE**: SP-035

The covered cluster is the invoice duty: a business order that needs the seller's own invoice, the one-business-day deadline, Amazon's verdict on the upload, the correction pair after a return, and the buyer VAT check. Sellers describe it in almost identical words in English, German, Spanish and Italian.

## The uncovered list, which is the roadmap

12 entries have no rule behind them: all eight fee problems, the Italian SDI gap, and three cases that are outside the product's scope by design (the Spanish accountant view, the Hacienda inspection risk, and the buyer-side classification problem).

- **SP-001** Inbound placement fee lands as an unplanned per-unit cost after the shipment split (US). _InvoiceGuard has no fee layer. Nothing in the rules engine reads the fee report or Send to Amazon options._
- **SP-002** Fulfilment fees charged on units that were still in transit and not checked in (US). _Fee report is not a source InvoiceGuard reads. No fee-to-order reconciliation exists._
- **SP-003** Fee overcharge after a re-measurement is corrected going forward but never refunded for past orders (US, EU). _No fee audit. The pattern (a corrected measurement implies a past overcharge) is exactly the kind of arithmetic rule the engine could hold, but no fee source is read._
- **SP-004** Listings silently re-categorised, referral fee jumps from 8% to 15% (US, EU). _No referral-fee tracking. Would need the fee/preview report per ASIN over time._
- **SP-005** Referral fee charged at the wrong category rate for years; the offer to make it good is token (IN). _Same gap as SP-004._
- **SP-006** Reimbursement claim windows compressed to 60 days, so an unaudited account loses money silently (US, EU). _InvoiceGuard's deadline machinery (IG-E2) is document deadlines. It has no fee-claim deadline concept, although the same countdown and hold logic would fit._
- **SP-007** Storage and aged-inventory surcharges compound on slow movers until removal is the only exit (US, EU). _No inventory-age or storage-fee tracking._
- **SP-008** Lost-shipment reimbursement refused on a proof-of-delivery technicality (US). _No shipment or reimbursement tracking._
- **SP-021** Accountants cannot tell whether an Amazon marketplace invoice is intra-community, domestic or third-country (ES). _This is the buyer/accountant side of the document. InvoiceGuard issues and checks the seller's own documents; it does not read documents a seller receives. Adjacent rather than in scope, but it shows why the issuer fields matter._
- **SP-027** Accountants do not cross Amazon Business invoices with the ledger or the SII (ES). _BOOKS_GAP exists in the design but only against an accounting export the seller supplies; there is no SII or libro registro reading, and no accountant-facing surface. Out of the current product's reach._
- **SP-033** Spanish sellers fear a Hacienda inspection over Amazon invoicing (ES). _Out of product scope: the product does not give tax advice or represent anyone before Hacienda, by design._
- **SP-035** Italian invoices never reach the SDI (IT). _The IT pack has an SDI scope rule, but there is no transmission check and no acceptance tracking for SDI. The product tracks Amazon's verdict, not the tax authority's._

## Partly covered, and exactly what is missing

- **SP-013** Account flagged for conflicting with the Amazon Business invoicing policy while not VAT registered. The country content rules require VAT invoice fields, and a seller with no VAT number would be held rather than guessed (the engine holds instead of inventing). What is missing is the receipt path: a rule that says 'no VAT registration, so the correct document is a receipt with these fields' does not exist.
- **SP-018** Buyer asks the seller to change an invoice already issued. The repair engine handles Amazon billing-data corrections (CorrectionReversal pairs) and can issue a rectificativa on approval. It does not have an entry point for 'buyer asked me, there is no Amazon correction row'.
- **SP-025** In Spain every sale needs an invoice, but B2C may be a simplified invoice while B2B and intra-EU always need the full one. The content rule models the full invoice. There is no simplified-invoice document type, no 3.000 EUR threshold, and no rule that says which type applies to which buyer. The Amazon duty (B2B) is covered; the general Spanish duty is not.
- **SP-028** Two Spanish advisers disagree on how a refund is documented. The engine implements the rectificativa route (ES-RECT-WHEN) and holds when a rule is unverified. It has no 'impute to the refund period' route and no way to represent two adviser readings. Decision needed, not code.
- **SP-029** Sellers report Amazon issuing customer invoices without VAT. The VIDR would show an Amazon-issued invoice, and the product can flag the state, but it cannot read the customer-facing PDF Amazon issued, so it cannot check its VAT content.
- **SP-030** How to invoice a non-business buyer who has no tax id. The content rule requires a buyer VAT number only where it is legally required (intra-EU exempt supplies), so a consumer invoice would not be blocked. What is missing is the simplified-invoice type and the explicit 'no NIF, so this document type' decision.

## Fee rule specs

Each spec is written for the engine, not for a pitch. `new_family` names the issue family it would need; IG-F9, IG-F10 and IG-F11 are proposals, not existing code.

| Spec | Rule | From | New family |
|---|---|---|---|
| FR-001 | Placement fee against a landed-cost expectation | SP-001 | IG-F9 FEE_DISCREPANCY |
| FR-002 | Fulfilment fee with no matching order | SP-002 | IG-F9 FEE_DISCREPANCY |
| FR-003 | Fee corrected after remeasurement but the past overcharge never refunded | SP-003 | IG-F10 CLAIM_DEADLINE |
| FR-004 | Referral rate changed without a listing change | SP-004, SP-005 | IG-F9 FEE_DISCREPANCY |
| FR-005 | Referral rate wrong for the whole history of a listing | SP-005 | IG-F10 CLAIM_DEADLINE |
| FR-006 | Claim window closing on a recoverable amount | SP-006 | IG-F10 CLAIM_DEADLINE |
| FR-007 | Storage and aged-inventory cost against turnover | SP-007 | IG-F11 INVENTORY_COST |
| FR-008 | Reimbursement refused on a documentation technicality | SP-008 | IG-F10 CLAIM_DEADLINE |

### FR-001 Placement fee against a landed-cost expectation

- Data needed: FBA fee report (CSV/TSV) with the placement fee per shipment; the seller's declared landed cost per SKU (one number, entered once); Send to Amazon split choice, if the seller has it (optional)
- Computes: placement fee per unit divided by declared landed cost per SKU; flag above a declared threshold (the seller's own, not ours). Show the fee as a share of contribution margin when the seller has entered a price.
- Claim evidence: the fee report row, the declared landed cost, and the split shown in the report. A claim is only worth filing if the split contradicts what the seller selected, so the split is the evidence that matters.
- Reuses: the comparison finding (as IG-F6 does for currency and buyer VAT); minor-unit arithmetic with both values shown; the 'not compared' honesty field: no conclusion when landed cost is missing
- Which way the evidence points: The complaint says the fee is unexpected, not that it is wrong. The rule must not call a correctly applied fee an error; it reports cost, not fault.
- Band rule: None. This is a ratio against the seller's own number, so a tolerance band would only hide the cost.
- Risks: The seller's landed cost is self-declared and stale. The finding is advisory, never a claim.

### FR-002 Fulfilment fee with no matching order

- Data needed: FBA fee report for the period; the order report for the same period; inbound shipment list with check-in status (optional, improves the explanation)
- Computes: every fulfilment fee row must tie to an order id in the order report, an adjustment, or a reimbursement. Unmatched rows are the finding, with the amount and the age of the charge.
- Claim evidence: the unmatched fee rows plus the order report covering the same period. A claim needs the period to be complete on both sides, which is exactly the SOURCE_INCOMPLETE condition.
- Reuses: IG-F1 SOURCE_INCOMPLETE for a partial period; the identity and matching discipline of IG-F2; the minor-unit comparison of IG-F6
- Which way the evidence points: Sellers describe a reporting lag that resolves itself and a residue that never does. The rule must re-check after the lag before calling anything a claim, so the finding is 'unmatched after N days', not 'unmatched'.
- Band rule: A time band, not a value band: the same row is expected to match within the lag window and must not be reported before it.
- Risks: A missing order report makes everything unmatched. The engine must refuse to conclude without a complete pair of files.

### FR-003 Fee corrected after remeasurement but the past overcharge never refunded

- Data needed: two fee reports or fee previews for the same SKUs at different dates; reimbursement history (or the absence of it); the reimbursement policy page and its claim window
- Computes: for each SKU whose size tier or fee changed, take the orders before the change at the higher fee, sum the difference, and attach the claim deadline. Output is an amount with a closing date.
- Claim evidence: the two reports showing the tier change plus the order list at the old fee. That is the arithmetic a support case needs and the seller rarely assembles.
- Reuses: the deadline machinery of IG-E2, with a hold when the date passes; the comparison finding; the evidence bundle per issue
- Which way the evidence points: The complaint is that a correction going forward was treated as closing the past. The rule encodes the opposite: a change implies a past delta.
- Band rule: The tier change itself must be read from the fee report's own tier field, not inferred from a fee difference inside a tolerance, or a legitimate price change becomes a claim.
- Risks: Amazon's own reimbursement may already have been paid. The rule must show the amount and the window, and leave the claim to the seller.

### FR-004 Referral rate changed without a listing change

- Data needed: fee preview or fee report per ASIN over time, including the category and the rate; the category history per ASIN (browse node or product type as reported); the referral rate schedule per category
- Computes: for each ASIN, compare the referral rate and the category between two periods. A rate change with no category change is a finding. A rate change with a category change is checked against the schedule: if the new category's rate matches the new rate, the change is consistent, and the question becomes whether the category change was legitimate.
- Claim evidence: the two fee rows, the category value in each, and the schedule entry that maps category to rate. That is what distinguishes a wrong rate from a correct rate on a wrong category.
- Reuses: IG-F6 comparison and 'not compared' discipline; the rule-pack source pattern (the schedule is a sourced rule, reviewed and dated)
- Which way the evidence points: This is the case the main agent flagged. Sellers genuinely report 8% to 15% on a silent category change and 18% instead of 6.5% for years. A tolerance band would accept both as legitimate band crossings. The evidence points to a category map, not a tolerance.
- Band rule: The category map is mandatory. Without it the rule cannot tell a legitimate band or category crossing from a silent re-categorisation, and both a false positive (seller really did change category) and a false negative (silent change at a plausible rate) are possible. Do not ship this rule with a value tolerance alone.
- Risks: Category history is only visible if the seller keeps the older reports. First run needs two periods; the product must say so instead of guessing.

### FR-005 Referral rate wrong for the whole history of a listing

- Data needed: historical fee reports back to the start of the window; the category and the schedule; the claim window per fee type
- Computes: the same comparison as FR-004 across the full history, summed into one amount per ASIN with the earliest and latest affected order and the claim deadline for each part.
- Claim evidence: the rate actually charged, the rate the schedule gives for the ASIN's category, and the count of units. The seller in SP-005 had to argue this for years and was offered a token sum.
- Reuses: FR-004's comparison; IG-E2's deadline and hold; the evidence bundle
- Which way the evidence points: Long-run wrong rate, not a band crossing. The rule reports the delta per order, so the size of the claim comes from arithmetic rather than from an estimate.
- Band rule: Same requirement as FR-004: category map first, then rate comparison.
- Risks: Refunds already given change the net amount. The rule must show gross and net separately rather than a single number.

### FR-006 Claim window closing on a recoverable amount

- Data needed: the reimbursement policy page per fee type, with its window; the findings from FR-001 to FR-005 and their dates; the seller's claim history
- Computes: every finding carries the date the claim window closes, computed from the rule pack. The card sorts by closing date, not by amount.
- Claim evidence: the policy text with its source and review date, plus the order dates the window runs from.
- Reuses: IG-E2's deadline and hold pattern exactly; the rule-pack source, verified_on and review interval machinery of IG-E6
- Which way the evidence points: Sellers describe windows shrinking from 18 months to 60 days, some removal claims to 15 days. That makes the deadline the product, not the amount.
- Band rule: None; it is a date.
- Risks: Policy windows change. A stale window is worse than none, so this rule must gate on an unverified source exactly as the invoice rules do.

### FR-007 Storage and aged-inventory cost against turnover

- Data needed: monthly inventory storage fee report; aged inventory surcharge rows; inventory age and sell-through per SKU (from the inventory report)
- Computes: cost per SKU per month against units sold, with the month the SKU crosses into the surcharge tier. Output is a per-SKU cost line, not a finding of error.
- Claim evidence: the storage and surcharge rows for the SKU. A claim only exists if a measurement or an age is wrong, which needs the inventory ledger.
- Reuses: the fee report reader from FR-002; the deadline card for the removal decision
- Which way the evidence points: A cost problem, not an error. Sellers are choosing between Prime and surcharges, so the useful output is a number and a date, not a defect.
- Band rule: None for cost. For the 'wrong measurement' variant, the same tier-field requirement as FR-003.
- Risks: Easy to produce noise. Keep it behind the seller's own threshold.

### FR-008 Reimbursement refused on a documentation technicality

- Data needed: reimbursement case history (the seller's own log); the shipment and POD records; the policy text for the claim type
- Computes: for each refused claim, check the refusal reason against the policy's own requirements and the seller's documents. Output: the missing document, or 'refusal not supported by the policy text'.
- Claim evidence: the policy clause and the document the seller holds. This is the only one of the fee rules that can argue a refusal is wrong.
- Reuses: the rule-pack source pattern; the evidence bundle and the closure predicate: a claim closes only when a reimbursement row appears
- Which way the evidence points: The seller's documents are adequate and the refusal is procedural. That needs the policy text as a rule, which is the same shape as the invoice rules.
- Band rule: None.
- Risks: Weakest of the set: needs case data the product cannot read today. Keep as a design note, not a build.

The one design requirement that runs through FR-004 and FR-005 is the category map. A referral rate that moves from 8% to 15% looks exactly like a legitimate band or category crossing if the only thing you compare is the rate. 15% is a correct rate for a different category, so a tolerance band would accept the silent re-categorisation the sellers in SP-004 and SP-005 describe. The rule needs ASIN to category to scheduled rate, kept over time, before it can tell a seller who really changed category from a seller whose category changed under them. That is a data requirement, not a threshold to tune.

## Fee rule specs: which side holds the evidence (v0.5)

Eight specs, not nine; the file has FR-001 to FR-008, one per fee problem in the corpus. If a ninth was intended, it is not in v0.2 to v0.4 and it needs a name before it can have a spec.

The question this section answers is not what each rule computes, which the specs already say, but which side of the market holds the proof, and whether a finding can be stated without asking the seller for anything.

| Spec | Direction | What Amazon's own files prove | What only the seller can give | What a claim has to show | Refusal risk |
|---|---|---|---|---|---|
| FR-001 placement fee | seller side | the fee charged, and the split Amazon chose | declared landed cost; the split the seller selected | the report's split contradicts the seller's choice | high: a correct fee is not claimable |
| FR-002 orphan fulfilment fee | Amazon side | every fee row, and whether an order id exists for it | nothing, once both files are complete | a complete pair of files, stated as unmatched after N days | medium: a lag looks like an orphan |
| FR-003 corrected then never refunded | joined | the fee before and after, and whether a reimbursement was paid | the older report, which only the seller's archive holds | both reports, the orders at the old fee, no reimbursement covering them | medium: a paid reimbursement makes it wrong |
| FR-004 rate moved without a listing change | joined, small seller input | the charged amount and the price per order | one small ASIN-to-category CSV, and the older report | the amount, the price, the category from the CSV, the schedule entry | low on arithmetic, high on argument |
| FR-005 rate wrong for the whole history | joined, small seller input | the charged amount and the price on every order | the ASIN-to-category CSV, the historical reports, claim history | amount and price per order, category from the CSV, schedule rate, delta summed | low on the number, medium on the window |
| FR-006 claim window closing | policy side | the dates the window runs from | claim history, so a closed claim is not re-reported | the policy text quoted, with source and review date | high if the window is stale |
| FR-007 storage and surcharge cost | seller side | the amounts charged per SKU per month | units sold and the seller's own threshold | none: this is a cost line, not a claim | not applicable to the cost view |
| FR-008 refused reimbursement | policy side | nothing on its own | case history, shipment and POD records | the policy clause the refusal cites, against the document held | high: needs case data we cannot read |

**What the direction tells us about build order.**

1. One rule can produce a defensible number from Amazon's own files with nothing typed by the seller: FR-002, and it is the first to build. FR-004 and FR-005, corrected in v0.8, need one small seller CSV for the category, which is a much smaller ask than the books but is not nothing.
2. Two rules rest on the seller's own number and can never become a claim: FR-001 and FR-007. Advisory by construction, and they must never be presented as a recoverable amount.
3. One rule joins both sides: FR-003 needs a report Amazon no longer shows, so it can only work for a seller who has been with us across the change.
4. Two rules rest on a policy page as the evidence: FR-006 and FR-008. For those the freshness of the source is the rule, which is exactly the gating the invoice pack already does. FR-008 additionally needs case data the product cannot read today, so it stays a design note.

**One caution on names.** The report and field names in the specs are described by what they contain, not by exact title. Confirm both against the report schemas before anyone builds against them.

## Can the fee specs actually read their inputs (v0.6)

Checked against the repo and against Amazon's own report type list, read today at https://developer-docs.amazon/sp-api/docs/report-type-values-fba.

Readers that exist today: the VIDR (`src/vidr.js`), a seller-uploaded order report (`parseOrderReport` in `src/manual.js`), and the seller's own accounting export (`src/loop/ledger.js`). That is all.

Confirmed report type names for what the specs need: `GET_FBA_ESTIMATED_FBA_FEES_TXT_DATA` for estimated fees per SKU, `GET_FBA_STORAGE_FEE_CHARGES_DATA` for monthly storage, `GET_FBA_FULFILLMENT_LONGTERM_STORAGE_FEE_CHARGES_DATA` for long-term storage, `GET_FBA_OVERAGE_FEE_CHARGES_DATA` for the aged-inventory surcharge, `GET_FBA_REIMBURSEMENTS_DATA` for reimbursements, `GET_LEDGER_DETAIL_VIEW_DATA` and `GET_LEDGER_SUMMARY_VIEW_DATA` for the inventory ledger, `GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA` for returns, `GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL` for orders.

| Spec | What it needs | Named report | Readable today | Verdict |
|---|---|---|---|---|
| FR-001 | the charged placement fee, and the split chosen | none in the FBA list read; the charge sits in payments data | no | waits |
| FR-002 | charged fulfilment fee rows, order ids for the same period | settlement rows already ingested, plus the order report reader | yes, per the ingest workstream | buildable today |
| FR-003 | two fee reports at different dates, reimbursement history | `GET_FBA_REIMBURSEMENTS_DATA` for half of it | no | waits on the ingest in flight |
| FR-004 | charged referral amount and price per order, category per ASIN | no rate column and no fee category in the Fee Preview report | no | waits on a seller ASIN-to-category CSV |
| FR-005 | the same across the full history | same as FR-004 | no | waits on the same CSV, plus our own snapshots |
| FR-006 | findings from FR-001 to FR-005, policy windows | no new report | not applicable | waits on the others |
| FR-007 | storage, long-term storage, overage, inventory age | three charge reports plus the ledger | no | waits |
| FR-008 | case history, shipment and proof of delivery | no Amazon report at all | no | waits indefinitely, design note |

**Corrected in v0.8: FR-002 is buildable today** from settlement rows that already exist, and it needs no new reader. The rest still name at least one file with no reader, or a seller input. FR-004 and FR-005 need a small ASIN-to-category CSV rather than a reader. One fee reader would still unblock FR-001, FR-003 and FR-007.

One more caution, in the same spirit as the parent's: I did not read the payments report schema, so I will not name a report type for the charged amount. Naming one from memory is exactly the failure the parent asked to avoid.

### Does any seller-available report carry the referral category (v0.7, corrected in v0.8)

**The answer is no.** My first pass read the column names on Amazon's report page, saw `product-group` next to `estimated-referral-fee-per-unit`, and concluded the category was available. The ingest workstream then read the actual column list: the report carries a fee **amount** and a price, with no referral rate column and no referral fee category. `product-group` is Amazon's catalog grouping, and nothing establishes that it equals the category the referral fee schedule is keyed on. The earlier conclusion is withdrawn.

**What FR-004 and FR-005 actually need.** Either the seller supplies one small CSV mapping ASIN to category, or the rate is derived as the fee amount divided by the price and compared against Amazon's published rate table. The second is an inference, not a fact: the amount can carry other components or a minimum fee, so the division is not a rate read from anywhere.

**The ask, stated plainly.** One small CSV of ASIN to category. That is a different thing from handing us the books, and the product should describe it in exactly those words rather than letting "we need your data" stand for both.

**FR-002 needs no new reader.** Settlement rows already exist and the order report reader is in the repo, so the orphan fulfilment fee is the first new fee rule and it is buildable today.

**History, still true.** The Fee Preview report is a snapshot of the present. Whatever the category source ends up being, history for FR-005 has to come from our own periodic snapshots, which cannot reach back before our first one.

## Reference artifacts

### RA-001 Public VIDR sample file

Amazon's own published sample of the VAT Invoice Data Report, 86 columns, hosted on an Amazon media domain.

Finding: The parser in src/vidr.js reads 34 of the 86 columns and all 34 are present in the sample. Three columns the parser reads are absent from the sample: is-invoice-corrected, original-vat-invoice-number and invoice-correction-details. The parser defaults those to null, so it degrades rather than breaks, but a QA fixture built from this sample cannot exercise correction or reversal logic. The sample also carries citation-it, citation-fr, citation-de and buyer-e-invoice-account-id, which the parser ignores and which matter for Italy.

Use: Use it as the base fixture, then add the correction columns from a current report. It is the only public artefact that shows the real column names.
Source: https://m.media-amazon.com/images/G/01/B2B/DeveloperGuide/VIDR_FLAT_FILE_SAMPLE_uienckehfi429fj2iu8gfjldf.csv

### RA-002 VCS per-shipment change, 1 June 2026

Announcement summary of a change in how VCS calculates VAT, from per unit to per shipment, effective 1 June 2026.

Finding: InvoiceGuard already groups documents per shipment, so the change is in our favour. No rule pack entry cites it, so nothing will prompt a review when it takes effect.

Use: Add a dated rule-pack entry so the change is reviewed rather than assumed.
Source: https://amzmanager.it/amazon-vcs-iva-calcolo-2026/

## Duty map A: Spain, which B2C sale needs which document

Read today from the BOE consolidated text of RD 1619/2012 (arts. 4, 5, 6, 7) and the AEAT 2026 VAT manual page on simplified invoices. Both URLs are in Sources.

**The rule in one paragraph.** A Spanish seller may use a simplified invoice instead of a full one in two situations only: the amount does not exceed 400 EUR VAT included, or a rectificativa has to be issued (art. 4.1). For a listed set of operations, retail sales among them, the ceiling is 3.000 EUR VAT included (art. 4.2). A retail sale is one where the buyer is a final consumer and not acting as a business, and the law expressly refuses that label to goods that by their objective characteristics, packaging, presentation or state of preservation are mainly for business or professional use (art. 4.2.a). Above the ceilings the full invoice of art. 6 is required. Four cases are barred from the simplified invoice whatever the amount: intra-EU supplies of goods, the art. 68.Tres.a) supplies named there, operations where the buyer invoices under the reverse charge, and the art. 2.3.b) b') cases (art. 4.4).

| ID | Case | Document | Basis |
|---|---|---|---|
| ESD-01 | Any operation, 400 EUR VAT included or less | simplified allowed | art. 4.1.a |
| ESD-02 | Retail sale to a consumer, above 400 and up to 3.000 EUR | simplified allowed | art. 4.2.a |
| ESD-03 | Retail sale to a consumer above 3.000 EUR | full invoice | art. 4.2 with art. 6 |
| ESD-04 | Sale to a business above 400 EUR | full invoice | art. 4.1.a, 4.2.a |
| ESD-05 | Goods mainly for business use by characteristics, packaging, presentation or preservation | not retail, so full invoice above 400 EUR even to a consumer | art. 4.2.a |
| ESD-06 | Intra-EU supply of goods | full invoice, simplified barred | art. 4.4.a with art. 25 LIVA |
| ESD-07 | art. 68.Tres.a) supplies, reverse charge invoiced by the buyer, art. 2.3.b) b') | full invoice, simplified barred | art. 4.4.b, c, d |
| ESD-08 | A rectificativa | simplified permitted, no amount cap in the text | art. 4.1.b |
| ESD-09 | Any rectificativa, simplified or not | express reference to the rectified invoice and to what changed | art. 7, AEAT list |

**What a simplified invoice must show, and what it may leave out.** It must show: consecutive number and series; issue date; the operation date or advance-payment date when different; the issuer's tax id and name; identification of the goods or services; the rate applied and optionally the words "IVA incluido"; the total consideration; on a rectificativa the express and unambiguous reference to the rectified invoice and the specifications changed; and the mentions that special regimes, exempt operations or reverse charge require. It does not need the buyer's name, the buyer's tax id, either address, or the unit price per line excluding tax. Those four are exactly what art. 6 requires on a full invoice. A simplified invoice is not a defective full invoice.

**Series.** When a seller issues both simplified and full invoices for operations in the same calendar year, separate series are mandatory for the two kinds, and rectificativas go in their own series (art. 7; the AEAT manual states the same duty in the same words).

**What this changes in the engine today.**

- ES-INV-CONTENT is written as "a full invoice must show ..." and its machine list requires `buyer.name` and `buyer.address` unconditionally. Applied to a B2C sale where a simplified invoice is the correct document, it reports a content failure on a compliant invoice.
- ES-INV-NUMBERING knows two series, invoice A and rectificativa R. It has no simplified series, so the separate-series duty is not checked at all.
- Neither rule knows a document type, and the pipeline has no field to carry one.

**What the product would have to hold.**

1. A document type on every document and every requirement set: full or simplified. Without it, content and numbering are checked against the wrong rule set.
2. Buyer status per order, business or consumer. The VIDR carries `is-business-order`.
3. The VAT-included total per document, tested against 400 and 3.000 EUR. Both ceilings are stated on the VAT-included amount, not the net.
4. A transaction gate that bars the simplified invoice on intra-EU supplies, the art. 68.Tres.a) supplies, reverse-charge-by-buyer operations and the art. 2.3.b) b') cases.
5. A "mainly for business use" test, or an explicit cannot-decide. The law puts the test on the goods' objective characteristics, packaging, presentation and preservation, which is product data we do not hold. Defaulting to consumer would be a guess.
6. Series separated by document type per calendar year, rectificativas in their own series, gapless numbering inside each.
7. Per-type content validation, so the full set is not applied to a simplified invoice or the reverse. The two lists differ by four fields.
8. A B2C compliance state that does not come from the IDR, because the IDR covers business orders only.

**One open question, recorded not decided.** art. 4.1.b permits a simplified invoice whenever a rectificativa must be issued, with no amount limit. Read literally, a rectificativa of a full invoice could be simplified. Practice normally mirrors the type of the corrected document. The text and the practice point in different directions and nothing read today settles it.

## Duty map B: Italy, the SDI transmission state

**Scope is already right in the pack.** IT-SDI-SCOPE and IT-NONRESIDENT say the obligation covers taxable persons resident or established in Italy and does not reach a non-resident seller, even one VAT-identified in Italy. Primary confirmation read today: Circolare 14/E of 17 June 2019 records that the reference to subjects identified directly or through a fiscal representative was removed from art. 1(3) d.lgs. 127/2015, so they are not required to e-invoice. Interpello 67/E of 2019 adds that such a subject has no duty to accredit with the SdI, and that the cross-border communication binds only residents and established subjects.

**The transmission state itself.** The SdI checks the file and, if the checks pass, transmits it to the telematic address in the invoice. The Agenzia states the checks and the delivery take from a few minutes up to a maximum of 5 days when the volume being processed is high. Whatever the outcome, the SdI sends a receipt to the transmitting subject, and the receipts are readable in the Fatture e Corrispettivi area of the portal. A rejection carries an error code and a short description of the reason; the file is discarded and has to be corrected and sent again. The provider panel states, as an Italian provider documents them: RC issued and delivered, MC issued and present on Fatture e Corrispettivi but not delivered through the chosen PEC or recipient code, and a rejected file showing its error code.

| ID | Case | What the state says | Coverage |
|---|---|---|---|
| ITD-01 | Seller established in Italy, recipient in Italy | e-invoice through the SdI, mandatory | covered, IT-SDI-SCOPE |
| ITD-02 | Non-resident merely identified in Italy | no SdI duty, no accreditation duty, esterometro does not apply | covered, IT-NONRESIDENT |
| ITD-03 | Any file sent to the SdI | checks then delivery, minutes to a maximum of 5 days | uncovered |
| ITD-04 | Outcome | receipt to the sender: delivery, failed delivery, or rejection with error code | uncovered |
| ITD-05 | Panel states | RC delivered, MC not delivered but on the portal, rejection with code | uncovered |
| ITD-06 | A document accepted by Amazon in Italy | says nothing about the SdI | uncovered |

**What we see, and what we do not.** The engine reads Amazon's IDR verdict, which comes from a different system. A document can be accepted by Amazon and rejected by the SdI, and the reverse. Nothing in the pack models an SdI receipt, so no Italian document can honestly be labelled compliant today. The accurate label is accepted by Amazon.

**What the product would have to hold, if we ever transmit.**

1. A per-seller transmission channel: an accredited intermediary, the seller's own PEC or recipient code, or none.
2. The receipt as a first-class state on the document: delivered, failed delivery, rejected with its error code, plus a retry path, since a rejected file never reached the buyer.
3. A separate axis from the Amazon state, so the two never overwrite each other.
4. The buyer's telematic address where one exists. The VIDR carries `buyer-e-invoice-account-id`, empty in the public sample.
5. A rule that states out loud that a non-established seller has no SdI transmission duty, so a missing receipt is never presented as a defect.

**Two things I could not verify.** Whether Amazon, as deemed supplier for marketplace sales, transmits its own Italian invoices through the SdI: no primary source in this pass, so it is not asserted anywhere in this file. And what an Italian business buyer can do with a document that never went through the SdI for deduction purposes: that friction is inference from the scope rules, not a provision read here.

## Duty map C: Germany, the invoice duty, the small invoice and which law applies

Read today from gesetze-im-internet.de: para. 14 UStG in full, para. 14a UStG in full, para. 33 UStDV in full. URLs in Sources.

**The duty.** Germany puts the invoice obligation on the recipient, not the transaction. An invoice is obligatory, within six months of the supply, for a supply to another entrepreneur for their business, for a supply to a legal person that is not an entrepreneur, and for the real-estate and works supplies named in para. 14(2) sentence 2 no. 3. A supply to a consumer carries no obligation at all: the seller is entitled to invoice, not required (para. 14(2) sentence 1). That is the opposite of Spain, where the duty exists for every operation and only the document type changes.

| ID | Case | Document | Basis |
|---|---|---|---|
| DED-01 | Supply to another entrepreneur for their business | invoice obligatory, within six months | para. 14(2) s.2 no.1 |
| DED-02 | Supply to a legal person that is not an entrepreneur | invoice obligatory, within six months | para. 14(2) s.2 no.2 |
| DED-03 | Supply to a consumer | no obligation, entitlement only | para. 14(2) s.1 |
| DED-04 | Any invoice with a total of 250 EUR or less | Kleinbetragsrechnung allowed, reduced content | para. 33 UStDV |
| DED-05 | A Kleinbetragsrechnung | may omit buyer name and address, seller id, number, time of supply, split by rate, separate tax amount | para. 33 UStDV against para. 14(4) |
| DED-06 | Supplies under paras. 3c, 6a, 13b | small-invoice form unavailable at any amount | para. 33 s.3 UStDV |
| DED-07 | Reverse charge, seller with no German establishment | the seller's home Member State invoicing rules apply | para. 14(7) s.1 |
| DED-08 | OSS participant in another Member State | that Member State's rules for the OSS supplies | para. 14(7) s.3 |
| DED-09 | Distance sale under para. 3c into Germany | invoice duty, unless the seller is in the OSS | para. 14a(2) |
| DED-10 | Numbering | sequential, one or more series, assigned once, unique | para. 14(4) no.4 |
| DED-11 | Identifying the seller | tax number or VAT id; a foreign seller holds the VAT id | para. 14(4) no.2 |
| DED-12 | Domestic B2B, both parties in Germany | electronic invoice, no consent needed | para. 14(2) s.2 no.1 |

**The small invoice, exactly.** Threshold: 250 EUR on the total amount of the invoice, and that is the only condition; there is no consumer or business test. It must show the seller's full name and address, the issue date, the quantity and commercial description of the goods or the scope and nature of the service, and the consideration and tax amount in one sum plus the rate applied or an exemption note. It may omit the recipient's name and address, the seller's tax number or VAT id, the invoice number, the time of supply, the net amount split by rate, the separate tax amount, the retention note and the word Gutschrift. It may always be sent as a non-structured invoice, whatever the domestic e-invoice duty says. It is not available for supplies under paras. 3c, 6a and 13b, at any amount.

**Numbering, and the answer to the separate-series question.** para. 14(4) no. 4 requires a sequential number with one or more numbering series, assigned once by the issuer. German law expressly permits several series and imposes no duty to separate them by document type, so there is no German counterpart to the Spanish separate-series rule. What it does require is uniqueness. And a Kleinbetragsrechnung needs no number at all, so a gapless-numbering check cannot be asserted over any set that contains them.

**A seller registered outside Germany.** para. 14(4) no. 2 accepts either the tax number from the tax office or the VAT id from the Federal Central Tax Office, and a seller without a German establishment holds the VAT id. para. 14(7) sentence 1 then moves the whole invoicing regime: where the recipient owes the tax under para. 13b and the seller has no seat, management or participating branch in Germany, the rules of the Member State where the seller is established apply instead of paras. 14(1) to (6). Sentence 3 does the same for supplies declared in an OSS in another Member State. para. 14a(2) adds an invoice duty for distance sales into Germany under para. 3c, and removes it for OSS participants.

The consequence is a design requirement, not a detail: which law governs a document is a per-document fact, not a per-marketplace default. A German-registered seller can be invoicing a German sale under another Member State's rules.

**What this changes in the engine today.**

- `DE-INV-CONTENT` requires `number`, `operationDate`, `buyer.name`, `buyer.address` and split totals unconditionally. A compliant Kleinbetragsrechnung omits four of those five. Same defect class as the Spanish one, second market.
- `DE-INV-DEADLINE` covers only supplies to a business. The legal person that is not an entrepreneur, and the fact that a consumer sale carries no invoice duty at all, are not in the pack.
- Nothing models the 250 EUR form, its exclusions, the numbering shape, or which Member State's rules govern the document.

**What the product would have to hold.** A document type with a third value for the reduced small invoice; the 250 EUR total test; the para. 3c, 6a and 13b exclusion gate; per-type content so a small invoice is not asked for the five fields it may omit; a numbering check that tolerates a missing number and wants uniqueness rather than type separation; a per-document field naming the governing Member State; and a per-country duty trigger, because Germany has no invoice duty on a consumer sale while Spain does.

**Two open items, recorded not decided.** para. 14(7) sentence 1 points to the Member State where the seller is established, which assumes EU establishment; what governs a seller established outside the EU entirely, our own profile, is unanswered by the text read today. And whether a German FBA sale dispatched from Germany to a German consumer falls outside para. 3c, and so can use the small-invoice form, while a pan-EU shipment into Germany cannot: that follows from para. 3c being about transport between Member States and the VIDR carrying `ship-from-country`, so it is decidable per row once the rule exists. It is marked as inference, not read.

## The two Amazon fields worth knowing about

The VIDR has `recommended-invoice-format` and `buyer-e-invoice-account-id`. In Amazon's public sample every row says PDF and the e-invoice account is empty, and the sample's rows are all consumer orders with no buyer tax registration. So the fields exist, the value set beyond PDF is unobserved, and the e-invoice account has never been seen populated.

If a real file shows values that name a document type, `recommended-invoice-format` is the cleanest input for the Spanish map. Until then nothing may be built on it. Same for the e-invoice account id and the Italian channel question.

## Competitor signals

- **CS-001** (primary_thread_fetched) Amainvoice costs rose enough that sellers look for alternatives. Price pressure is real, and the first reply recommends Account One. Relevant to our price point, not to the rule engine. Source: https://www.sellerforum.de/forum/thread/65369-alternative-zu-amainvoice/
- **CS-002** (contradicted_by_vendor) The Taxdoo exit claim is now weaker, not stronger. A forum poster said Taxdoo would cease operations on 30 April 2026, and a competitor now states it publicly on its own comparison page: Amainvoice says Taxdoo is refocusing and discontinuing VAT services and DATEV exports (https://www.amainvoice.de/en/taxdoo-alternative). Taxdoo's own live homepage contradicts the specific claim: it still lists OSS, VAT returns (UStVA) and the EC sales list (ZM) inside its monthly bookkeeping package, and still states that postings go to DATEV (https://www.taxdoo.com/en/). No shutdown notice and no date on the vendor site. Do not repeat the exit as fact, and do not build positioning on a Taxdoo exit. The durable reading is about competitor pages: a rival will make specific public claims about a rival product that the rival's own site contradicts, so a comparison page is not evidence about the competitor.
- **CS-006** (primary_page_fetched) Amainvoice public pricing, read today: flat 43 EUR per month, or 0.24 EUR per document capped at 153 EUR per month, or 0.16 EUR per document capped at 279 EUR per month. A seller at 200 documents a month is paying somewhere in the forties. That is the number our later pricing has to be compared with. Source: https://www.amainvoice.de/en/pricing
- **CS-003** (negative_result) Review mining found no complaint cluster at either competitor. easybill Trustpilot (154 reviews) returned mostly positive content and Amainvoice scores 4.6 from 26 on OMR. Neither yielded an invoice or correction complaint worth an entry. A proper pass needs review text across Capterra, OMR and Trustpilot for four tools, not two. Source: https://www.trustpilot.com/review/www.easybill.de

- **CS-004** (primary_review_fetched) A VAT compliance provider's filing errors are specific, repeated, and found by the seller rather than the provider. A Trustpilot review of 9 November 2026, marked unprompted, from a seller running two businesses: from January 2026 the filings went wrong in four ways - returns filed with the tax office before the seller had signed them off; sales allocated by billing country instead of ship-to country, the wrong basis for place of supply; successive returns filed without deducting customer refunds; input VAT computed by treating net figures as gross. The seller caught every one by checking the returns against their own sales data and moved one business elsewhere. Source: https://www.trustpilot.com/review/hellotax.com
- **CS-005** (platform_summary) The same page carries a support complaint cluster in its own summary: frustrating ticket systems, missing responses, severe delays at peak filing, alongside praise for named staff. The page shows a four-out-of-five badge. A search snippet gave 3.4 from 262 reviews; the fetched page does not print those numbers, so the count and the decimal are snippet-only and must not be quoted. Source: https://www.trustpilot.com/review/hellotax.com

The reading across CS-004 and CS-005 is a service that is strong at registration and weak at the recurring filing, which is exactly where an automated check has an opening. And CS-004 is the closest thing in this file to our own thesis stated by a customer of a competitor: the returns were filed, the tax office accepted them, and the numbers were still wrong. The billing-country versus ship-to-country error is worth remembering for a second reason: the VIDR carries ship-country and bill-country as separate columns, and that distinction is what decides place of supply.

## How QA should use it

Each entry carries a `qa_hint`: the input shape and what the engine should produce today. The highest-value groups:

1. **The deadline and the missing document** (SP-009, SP-011, SP-014, SP-015, SP-019, SP-024). A VIDR with business orders the seller never invoiced, across a month boundary. Expected: each listed with its due date, the blown ones marked, nothing invented.
2. **The correction after a return** (SP-017, SP-018, SP-028). One correction pair with one side accepted, one with both, one where Amazon recorded no correction at all. Expected: CORRECTION_PAIR_OPEN until both sides are accepted, and an honest 'nothing to repair' for the third. The period question in SP-028 stays open.
3. **The buyer and the VAT** (SP-025, SP-030, SP-032). Intra-EU buyer with a valid VAT, an invalid VAT, a consumer with no NIF. Expected: VIES check, exemption note, and a hold rather than a guess.
4. **Books against Amazon** (SP-016, SP-027). An accepted invoice at Amazon that the accounting export does not contain. Expected: one BOOKS_GAP with the period stated.
5. **The fixture** (RA-001). Build it from Amazon's public sample and add the three correction columns, or the correction scenarios cannot run.

## Method and limitations

- Sources: Amazon Seller Forums (through the seller-forum.com mirror, or from search titles where the forum cannot be opened), Reddit through its public JSON endpoint, German ERP and seller forums, Spanish and Italian adviser blogs, a Spanish accounting publication, Spanish accountant forums, and Amazon's own public sample file.
- **Amazon Seller Forums cannot be opened in this browser.** Amazon domains are blocked for this account. Every Seller Central thread is either read through the mirror or recorded as `snippet_only`, and those entries say so. For Spain and Italy this is the main gap: the seller's own words beyond a thread title are not captured.
- **Frequency is a floor.** `mentions_found` is what one bounded search surfaced, not a rate.
- **The mirror is a secondary source.** Announcement reposts on seller-forum.com say 'reposted from Amazon Europe' but they are not an Amazon channel. Nothing here should be quoted as Amazon's own words on that basis.
- **Conflicts are recorded, not resolved.** Two Spanish adviser readings on refunds and two Verifactu dates are in the file as conflicts, because the engine cannot settle them and neither can I from these sources.
- **One competitor claim is unverified.** The Taxdoo exit claim is a single forum post, contradicted by the company's own live site, and is marked as such.
- **Some Reddit threads read as marketing-seeded.** They are kept because the complaint is public, but they are not used to support any product claim.

## Next pass

1. Spanish and Italian seller voice beyond titles: the forums are blocked, so this needs either a different route to the threads or Spanish-speaking seller communities that are public.
2. A current VIDR with real values, to settle `recommended-invoice-format`, `buyer-e-invoice-account-id` and the three missing correction columns in one look.
3. The Spanish refund decision (SP-028), the Verifactu date (SP-037) and the rectificativa-type question (ESD-08) put to whoever owns the rule pack, with the sources attached.
4. Competitor complaint mining done properly across Capterra, OMR and Trustpilot for Amainvoice, easybill, Taxdoo and Hellotax.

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
- https://oceges.com/blog/subir-facturas-amazon/ (oceges.com, adviser-blog, 2026)
- https://www.fiscamazon.com/blog/facturar-ventas-amazon-vcs (fiscamazon.com, adviser-blog, 2026-08-10)
- https://accountali.com/facturacion-automatica-amazon/ (accountali.com, adviser-blog, 2025-05-26)
- https://creafin.es/fiscalidad-amazon-asesorias/ (creafin.es, adviser-blog, 2026-05-25)
- https://www.fiscamazon.com/blog/devoluciones-oss-amazon (fiscamazon.com, adviser-blog, 2026-09-11)
- https://sellercentral.amazon.es/seller-forums/discussions/t/f63f06a9-f0a3-41d2-87d9-5b5247c5c8d8 (sellercentral.amazon.es, seller-forum, unknown)
- https://sellercentral.amazon.es/seller-forums/discussions/t/c57be728-528e-47ca-9574-825e28f6f048 (sellercentral.amazon.es, seller-forum, unknown)
- https://sellercentral.amazon.es/seller-forums/discussions/t/1880bbd2-825d-48ba-b1ba-fdd1631d7d9f (sellercentral.amazon.es, seller-forum, unknown)
- https://sellercentral.amazon.es/seller-forums/discussions/t/fa3861c7-dd56-49d0-9164-eb4a7e4ef78f (sellercentral.amazon.es, seller-forum, unknown)
- https://sellercentral.amazon.es/seller-forums/discussions/t/77fcbbeb-47f3-4b4d-8e86-951b1a0680ee (sellercentral.amazon.es, seller-forum, unknown)
- https://amzmanager.it/amazon-vcs-iva-calcolo-2026/ (amzmanager.it, vendor-blog, 2026-05-01)
- https://sellercentral.amazon.it/seller-forums/discussions/t/aee1e5d2-b6f4-467d-985e-d7983a8d3831 (sellercentral.amazon.it, seller-forum, unknown)
- https://sellercentral.amazon.it/seller-forums/discussions/t/a7a642fe-e4cd-4fa6-924a-400332fbef21 (sellercentral.amazon.it, seller-forum, unknown)
- https://sellercentral.amazon.it/seller-forums/discussions/t/0a1f784d-b883-45c8-90ae-d53b49bc09bc (sellercentral.amazon.it, seller-forum, unknown)
- https://m.media-amazon.com/images/G/01/B2B/DeveloperGuide/VIDR_FLAT_FILE_SAMPLE_uienckehfi429fj2iu8gfjldf.csv (RA-001)
- https://www.sellerforum.de/forum/thread/65369-alternative-zu-amainvoice/ (sellerforum.de, vendor-forum, 2025-04-17)
- https://www.sellerforum.de/forum/thread/66293-taxdoo-h%C3%B6rt-auf-alternative/ (sellerforum.de, vendor-forum, 2025-12-02)
- https://www.trustpilot.com/review/www.easybill.de (trustpilot.com, review-site, 2026-11-29)
- https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696 (boe.es, primary law, RD 1619/2012 arts. 4-7)
- https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/manual-iva-2026/capitulo-10-obligac-formales-suj-registro/obligaciones-materia-facturacion/facturas-simplificadas.html (sede.agenciatributaria.gob.es, tax authority manual, 2026)
- https://www.agenziaentrate.gov.it/portale/aree-tematiche/fatturazione-elettronica/guida-fatturazione-elettronica/come-predisporre-inviare-ricevere-fe/cosa-fa-sistema-interscambio-fe (agenziaentrate.gov.it, tax authority guide)
- https://www.agenziaentrate.gov.it/portale/documents/20143/1547896/Circolare+n.+14_17062019.pdf/5ca1cc20-cd57-c9d3-8c71-9747c430d6f6 (agenziaentrate.gov.it, Circolare 14/E 2019)
- https://www.agenziaentrate.gov.it/portale/documents/20143/307179/Interpello+67+2019_Risposta+n.+67+del+2019.pdf/53eaf6b8-58e5-53db-1228-cde10351f0aa (agenziaentrate.gov.it, interpello 67/E 2019)
- https://www.agenziaentrate.gov.it/portale/schede/comunicazioni/fatture-e-corrispettivi/faq-fe/risposte-alle-domande-piu-frequenti-categoria/modalita-di-trasmissione-delle-fatture-elettroniche-imprese (agenziaentrate.gov.it, FAQ on transmission)
- https://guide.aruba.it/soluzioni-fatturazione-elettronica/fe/fatture-inviate-ricevute-bozze/stati-fatture-elettroniche-inviate-sdi/elenco-stati-restituiti-sdi-dopo-invio-fatture (guide.aruba.it, provider documentation, secondary)
- https://m.media-amazon.com/images/G/01/B2B/DeveloperGuide/VIDR_FLAT_FILE_SAMPLE_uienckehfi429fj2iu8gfjldf.csv (m.media-amazon.com, Amazon public sample)
- https://www.gesetze-im-internet.de/ustg_1980/__14.html (gesetze-im-internet.de, primary law, UStG para. 14)
- https://www.gesetze-im-internet.de/ustg_1980/__14a.html (gesetze-im-internet.de, primary law, UStG para. 14a)
- https://www.gesetze-im-internet.de/ustdv_1980/__33.html (gesetze-im-internet.de, primary law, UStDV para. 33)
- https://ohn.haendlerbund.de/amazon/marktplatz/amazon-seller-berichten-von-neuem-problem-mit-ernsten-konsequenzen (ohn.haendlerbund.de, trade association, 2026-07-28, updated 2026-07-30)
- https://www.amainvoice.de/en/pricing (amainvoice.de, vendor pricing page, 2026-11-30)
- https://sellercentral.amazon.es/seller-forums/discussions/t/d2fbaa75-e196-4afe-b20e-0874fc319e40 (sellercentral.amazon.es, seller-forum, 2026-12-01, snippet only)
- https://forum.jtl-software.de/threads/amazon-vcs-lite-rechnungskorrektur-bei-nachtraeglicher-aenderung-des-rechnungsempfaengers.250254/ (forum.jtl-software.de, vendor-forum, 2026-12-01, snippet only)
- https://de.reclabox.com/beschwerde/255491-amazon-falsche-rechnung-von-amazon-belegt-und-trotzdem-keine-korrektur (de.reclabox.com, complaint portal, 2026-12-02, snippet only)
- https://avask.com/blog/amazon-vat-services/ (avask.com, adviser-blog, 2026-11-30, snippet only)
