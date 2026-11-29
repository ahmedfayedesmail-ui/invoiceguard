# The invoice duty: document type, governing law, and what the engine refuses to decide

Source: `src/duty.js`, the `document-type` and `numbering` rules in `rules/ES.json` and `rules/DE.json`, and the duty maps in the v0.3/v0.4 seller-problem research. Law read on 2026-11-29 from the BOE consolidated text of RD 1619/2012 (arts. 4, 6, 7) and from gesetze-im-internet.de (UStG para. 14, para. 14a, UStDV para. 33).

## Why this exists

The content and numbering rules were written for one document: a full invoice. Applied to a compliant Spanish simplified invoice they reported failures that do not exist (`buyer.name`, `buyer.address`, `lines[].unitExcl`), and the numbering rule knew only series A and R, so the mandatory separate series for a seller issuing both kinds was never checked. A false defect costs the seller time and credibility, which is the same class of error as a wrong money figure.

## The model

- **Document type is a per-document field** with per-type field sets: `full`, `simplified` (ES art. 7), `kleinbetrag` (DE para. 33 UStDV). A boolean is not enough: the Spanish reduced form still needs a number and the issuer's tax id, the German small-invoice form needs neither.
- **Governing law is a per-document field**, never a per-marketplace default. It defaults to the issuer's Member State, which is also where UStG para. 14(7) s.1 and s.3 send a reverse-charge or OSS supply back to, and an explicit `governingLaw` on the document always wins. An order placed on amazon.de by a Spanish seller is governed by Spanish rules.
- **The duty itself is per-country.** Spain requires an invoice for every operation and only the type changes. Germany has no invoice duty at all on a supply to a consumer.
- **A decision that cannot be made says so.** `documentDuty()` returns `decided: false` with a question, and the caller holds the order and reports no defect. Content checks for a type the pack does not cover report no defect and say they did not check.

## What each pack holds

| Pack | Rule | Machine |
|---|---|---|
| ES | `ES-INV-DOC-TYPE` (art. 4.1, 4.2, 4.4) | ceilings 400 / 3.000 on the VAT-included amount, case ids ESD-01 to ESD-09, the four art. 4.4 bars, series per type |
| ES | `ES-INV-CONTENT` (art. 6.1) | the full-invoice set |
| ES | `ES-INV-CONTENT-SIMPLIFIED` (art. 7.1) | number, issue date, issuer name and tax id, lines with the rate, totals; `mayOmit` records the four fields it may leave out |
| ES | `ES-INV-NUMBERING` (art. 6.1.a, 7.1.a) | separate series per type, rectificativas in R, consecutive inside each |
| DE | `DE-INV-DOC-TYPE` (para. 14(2), 14(7), 33 UStDV) | duty on the recipient, 250 EUR on the invoice total, the 3c/6a/13b gate, case ids DED-01 to DED-08 |
| DE | `DE-INV-CONTENT-KLEINBETRAG` (para. 33 UStDV) | supplier name and address, issue date, quantity and description, one sum plus the rate; `mayOmit` records the nine fields it may leave out |
| DE | `DE-INV-NUMBERING` (para. 14(4) no.4) | one or more series, no separate-series duty, no gapless assertion, `typesWithoutNumber: [kleinbetrag]` |

## Numbering

`numberingFindings(docs, { law })` reports a document in the wrong series for its type and two document types sharing a series in the same year as **defects**. A gap inside a series is a **review** item, never a defect: this engine can burn a number when two runs claim the same upload, and a burned number is not a defective invoice. German documents are checked for uniqueness only, and a Kleinbetragsrechnung is left out of every numbering test because it carries no number.

## The B2C state

`duty_states` records, per order, the state (`invoice_required`, `no_duty`, `cannot_decide`, `not_mapped`), the document type, the governing law, the case id and the article. It is computed from the order and the rule pack only. It never reads Amazon's invoice-status column, because the Invoice Defect Rate covers business orders only and the B2C half of the Spanish duty has no other source. Read it over `GET /api/duty`.

## Where the law left the engine unable to decide

1. **Goods mainly for business use (ES art. 4.2.a).** The test is on objective characteristics, packaging, presentation and state of preservation. That is product data the order does not carry, so a consumer sale between 400 and 3.000 EUR VAT included is `cannot_decide` unless the order says otherwise.
2. **The four art. 4.4 bars.** The intra-EU bar is decided from ship-from and ship-to. The art. 68.Tres.a), reverse-charge and art. 2.3.b) b') bars require a taxable-person recipient, so a final consumer settles them; for a business buyer they stay undecided and are recorded as such, which changes nothing because a business buyer gets the full invoice anyway.
3. **A missing dispatch country** leaves the intra-EU bar open, so the type is undecided rather than guessed.
4. **art. 4.2 has other limbs** (home delivery, hospitality and so on) that the duty map does not model. Only the retail limb is used, so the engine never widens the simplified route on an unread limb.
5. **art. 4.1.b** permits a simplified rectificativa with no amount cap while practice mirrors the corrected document. The engine mirrors the corrected document's type and does not decide the question.

## Deliberately left for the German rule set

- **Issuance policy.** The engine issues a full invoice for a German order even where a Kleinbetragsrechnung would be available; the small form is used only when the order asks for it (`documentType: 'kleinbetrag'`) and the gate clears. No UI or seller setting exposes that choice yet.
- **The OSS and non-EU seller cases.** para. 14(7) s.1 points at the Member State where the seller is established, which assumes EU establishment. What governs a seller established outside the EU is not answered by the text read, and the engine does not guess it.
- **para. 3c inference.** That a German FBA sale dispatched from Germany to a German consumer falls outside para. 3c is inference from the text, not a read holding. The engine tests ship-from against ship-to and says so in the reason.
- **German corrections, e-invoicing format and language** are unchanged and out of this work.
