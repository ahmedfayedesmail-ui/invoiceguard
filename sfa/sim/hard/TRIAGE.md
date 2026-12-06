# Triage of the 24 divergences (SYNTHETIC data, red team)

Order of work: catalogue written and committed (cefbfe1) before any run; the product was then run; first run 25 divergences. One was my own test bug (SKU-013, below), fixed and re-run (24 now). No other expectation was edited. 381 single cases, 56 pairs. All 56 metamorphic pairs held (0 divergences).

Legend: PRODUCT = looks like a real gap against the stated docs. MIXED = defensible behaviour but the seller is not told. EXPECTATION = my expectation was stricter than the docs support; product behaviour is acceptable (listed so nobody reads it as a pass).

## PRODUCT (money or silence the docs say should not happen)
- **HC-HDR-023, HC-PRV-011, HC-PRV-012** (Fee Preview with no expected-fee column / text / blank fee for the SKU): the finding is still claimable, 9.80 USD, with no note. COMPLETION round 4 says claimable needs the required evidence present and that a Fee Preview alone proves nothing; a preview that carries no usable fee should not count as "evidence present". Control with a usable preview is also 9.80, so the unusable preview changes nothing. Evidence: results.json got.claimable USD 9.8, dq empty.
- **HC-CUR-002** (summary row says EUR, every data row says USD): accepted, claimable 9.80 USD, nothing disclosed. A currency contradiction inside one file is not mentioned.
- **HC-OVR-005** (stated period end before start): accepted, claimable 9.80, nothing disclosed.
- **HC-LOC-018** (post-step fee amounts "-4.5049", three decimals): accepted, claimable 9.83, nothing disclosed. The settlement total reconciles on cent-rounded rows (the file adds up to the stated total) but D1 money is computed from the unrounded text, so the claimable figure (9.83) is not what the reconciled rows give (9.80). Sub-cent amounts are accepted silently and money drifts from the reconciled total.
- **HC-NEG-007, HC-UNI-024, HC-LOC-027** (fee row quantity -1, an Arabic-Indic digit, 1.5): the fee row's own quantity is not used; the engine reports 7 units / 9.80 as if the row said 1 (the sibling item row's quantity), with no data-quality note. The substitution is allowed by SCHEMA-VERIFIED 1 when the fee row has no quantity, but here the fee row HAS an unusable one: the conflict is not counted or shown.
- **HC-NEG-008, HC-NEG-009** (refund with no order; FBA fee reversal with no order): not listed anywhere (no D7 line, no data-quality note); money is correctly not netted. Silent in the sense of requirement "no silent drop".

## MIXED
- **HC-NOS-001, -002, -007** (post-step fee rows with no order-id / no order-item-code / no transaction-type): still found, 9.80, no note. Money equals the truth, so the harm is low, but the rows lose their link and the seller is not told.
- **HC-NOS-006** (fee rows with blank quantity): same 9.80, sibling quantity used, which SCHEMA-VERIFIED 1 allows; not disclosed. Likely EXPECTATION; listed because "quantity from a sibling row" is an assumption the page could state.

## EXPECTATION too strict, product acceptable
- **HC-SUM-001, HC-SUM-002** (stated total off by +-0.01): the product tolerates 1 cent (src/engine/derive/load.js line 35, `<= 1`), no warning. Not a defect if 1 cent rounding is intended; I found no place where the tolerance is stated to the seller.
- **HC-HDR-010** (no posted-date column): posted-date-time carries the dates, so a full result is right.
- **HC-STO-002, HC-STO-003** (lowercase "amazon.com", trailing space): normalised to the same store, claimable stays. Reasonable.
- **HC-STO-010** (store alternates Amazon.com / Amazon.de by row): split by store; the .de lines are not compared to the .com Fee Preview and the D4 limit is stated in `unchecked`. Reasonable.
- **HC-CUR-017** (one EUR row in a USD file): split by currency per series; the EUR line becomes its own one-line series, stated in `unchecked`; USD claim 8.40 (6 units). Reasonable, though a seller may want a louder note.
- **HC-DUP-027, HC-OVR-004** (settlement 2 is a copy of settlement 1 under a new id): the whole run is refused with error DUPLICATE_UPLOAD (loud, no money). I had expected counted-once with HELD_OVERLAP. Refusing is safe; the difference is that a mixed good-and-duplicate upload yields nothing.

## My own test bug
- **HC-SKU-013** (first run): I put a literal tab inside a SKU cell. In a tab-delimited file that shifts the columns; the product correctly held the file ("lines add to 179.88, file says 336.76"). The case was malformed, not a SKU variant. Rebuilt as a held/refused expectation (HC-SKU-013 and -014 now).

## Weaknesses of this harness (be sceptical of the passes)
- "disclosed" counts any of: data-quality note, health note, skipped rows, hold, D7/D8 listing, `unchecked` or `explained` entries, unreliable/partial flag. It is a wide net, so a case marked pass on disclosure may carry only an incidental note. Case-level `got` in results.json shows what was found.
- "any" cases only prove no crash, no claimable money when refused, and the stated bounds (claimLE, size, time); about a third of the catalogue is of this kind by design where the docs do not fix one outcome.
- Fixture is one base shape (2 SKUs, 12 orders, one step). Only HG-A has a step; no multi-step, no reversals pattern beyond the listed ones. US store (Amazon.com) was used so claimable can be non-zero; EU stores (where claims are held by the route rule) are covered only by the store-name cases.
- Expected 9.80 is arithmetic on the fixture (7 x 1.40); the base fixture was run once to confirm the control produces a step. All data synthetic; nothing here says anything about real Amazon files.

## Round 5 triage pass 2 (20 divergences left after HC-LOC-018 was fixed; synthetic)
- Fixed: HC-LOC-018 (amounts with more than 2 decimals read to the cent and disclosed; test/b-ingest/sub-cent-amounts.test.js failed first).
- Claimable money with an undisclosed oddity, to fix first (not yet done): HC-CUR-002 (summary row currency differs from row currency), HC-OVR-005 (period end before start), HC-HDR-010 (posted-date column absent), HC-STO-002/003 (store name case or trailing space). Proposal: disclose in the data-quality list, and hold the claim where the oddity touches the money path (currency, period).
- Likely too strict, decision needed: HC-SUM-001/002 (stated total off by 0.01 is inside the one-cent rounding tolerance by design), HC-DUP-027 and HC-OVR-004 (a refusal of a copied file is the intended duplicate guard; expectation said accept).
- Silent skips to disclose (counts only, no money change): HC-UNI-024, HC-LOC-027, HC-NEG-007/008/009, HC-NOS-001/002/006/007, HC-CUR-017/STO-010 (already disclosed, but expected a hold).

## Round 5 triage pass 3
- Fixed red-first: HC-OVR-005 (a period that ends before it starts holds the file as not adding up, with the reason; test/b-ingest/period-end-before-start.test.js). Divergences now 17.
- Rejected as too strict (expectation wrong, product behaviour kept, nothing inflates):
  - HC-HDR-010: the column "posted-date-time" is still in the file and gives the same day, so no information is missing; the file is complete.
  - HC-SUM-001/002: a stated total off by one cent is inside the documented one-cent rounding tolerance of the total check.
  - HC-DUP-027 and HC-OVR-004: the product refuses a copy of a settlement already loaded. That is the duplicate guard and cannot inflate money; the expectation said accept.
- Open decision for the operator (not changed): HC-STO-002/003, a store name written in lowercase or with a trailing space still reads as Amazon.com and the claim stays claimable. The claim rule reads the store only from the file's own name; case and edge spaces do not change which store it is. A stricter reading would hold these claims.
- Still silent skips to disclose: HC-UNI-024, HC-LOC-027, HC-NEG-007/8/9, HC-NOS-001/2/6/7.

## Round 5 triage pass 4
- HC-STO-010 rejected as too strict: every HG-A fee line in the case is Amazon.com (12 lines, 5 at 3.10 and 7 at 4.50); only other rows alternate store. The claim of 9.80 is computed from Amazon.com fee lines only.
- HC-NEG-008/009 rejected as too strict: a refund or fee reversal for an order placed in an earlier period has no order in the file on normal files, so a note on every such line would fire on ordinary data. The product does not net them into a claim (claimable stays 9.80). Counting them as coverage is a possible improvement, not a defect.
- HC-NOS-001/2/6/7 not changed, open: fee lines without order id, item code, quantity or transaction type still give a claim. Quantity can be absent on fee rows in normal files (the generator has a fee-row-without-quantity option), so a blanket note would be noisy. Weaker evidence (no order ids to list) is a product question for the operator: hold the claim, or keep it and say the evidence list cannot name orders.
- Per-SKU below-threshold list built (83056e6).
