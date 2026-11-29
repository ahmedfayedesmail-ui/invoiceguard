# Engine rules derived from the research

One line per rule: RULE | pack or data file | source. Packs are under sfa/src/rulepack/packs/. Status words: VERIFIED (two readings of one Amazon document, rules out transcription error only), SINGLE_SOURCE, INTERPRETATION (flagged), UNAUDITABLE (the engine must refuse and say why).
Rate Card Europe = https://m.media-amazon.com/images/G/02/sell/images/261014-FBA-Rate-Card-EN.pdf (effective 2026-11-02, accessed 2026-11-29).

## Peak fee (festive, 2026-10-15 to 2027-01-14)
1. Peak applies to UK and DE only. | uk/fba-fulfilment-standard-uk-peak, de/fba-fulfilment-standard-{cep,deonly}-peak | Rate Card Europe p7; forum https://sellercentral.amazon.co.uk/seller-forums/discussions/t/d8c34b0b-86ed-4aec-9b0a-8be6eabb8fb0 (2026-07-14)
2. Peak applies to small and standard parcels, plus UK large and extra-large envelopes. | same packs | Rate Card Europe p7; same forum post
3. Peak never applies to oversize. Page 7 peak oversize figures equal non-peak. | data/eu-oversize-and-selected-categories.json | Rate Card Europe p7
4. Peak never applies to Low-Price FBA. | uk/fba-fulfilment-low-price, de/fba-fulfilment-low-price-* | Rate Card Europe p5, p7; forum d8c34b0b
5. In DE, peak never applies to cross-border delivery. SINGLE_SOURCE (forum post only). | de packs | forum d8c34b0b
6. FR, IT and ES have no peak fee. Use fr|it|es/fba-fulfilment-standard for the whole period. | fr, it, es packs | Rate Card Europe p7 (UK/CEP/DE columns only); forum https://sellercentral.amazon.co.uk/seller-forums/discussions/t/5f50cc38-57e9-46cf-9115-56f03fc62873
7. Peak start 2026-10-15, end 2027-01-14. A step on 2026-10-15 is a published change, not an overcharge, only when the new amount equals the peak pack rate. | data/fee-change-events.json 2026-10-15-0, 2027-01-15-1 | Rate Card Europe p7

## Fuel and logistics surcharge
8. EU: 1.5% of fulfilment fees from 2026-04-17; 2% from 2026-11-02. UK, FR, DE, IT, ES, PL, SE, NL, IE, BE. | */fuel-logistics-surcharge | forum https://sellercentral.amazon.co.uk/seller-forums/discussions/t/cb3452e9-3803-435b-bfc2-e3b6a10a9e42 (2026-04-02); https://sellercentral.amazon.co.uk/seller-forums/discussions/t/7273b612-67c1-44db-bfba-24eb6f3a46d9 (2026-10-19); Rate Card Europe
9. The surcharge is on fulfilment fees, not the sale price, and sits on top of peak fees. | same | same
10. US: 3.5% from 2026-04-17 (FBA) and 2026-05-02 (MCF, Buy with Prime). | us/fuel-logistics-surcharge | https://sellercentral.amazon.com/seller-forums/discussions/t/7cbc0233-ee5b-4359-978a-dee7cad5c6f4

## Weight basis (EU)
11. Unit weight for envelopes, special oversize and Low-Price. Greater of unit weight and dimensional weight for parcels and oversize. Selected categories use unit weight only. Dimensional divisor 5000 (EU), 139 (US). | fulfilment packs | Rate Card Europe p5 to p9; US size-tier-definitions

## Aged inventory
12. EU aged day 365 belongs to the LOWER band. INTERPRETATION (flagged, the card does not say). | */aged-inventory-surcharge | Rate Card Europe p21
13. US aged boundary Jan 15 vs Jan 16 is not reliable to a day. Do not flag a charge that differs only by that boundary. | us/aged-inventory-surcharge | staff post https://sellercentral.amazon.com/seller-forums/discussions/t/85f60e98-f93c-48fe-bee7-07917616f827 (2026-02-09)
14. US storage utilization surcharge and aged surcharge end 2027-02-01 (merged into one age-based rate). Amounts not read. | data/fee-change-events.json 2027-02-01-0 | https://sellingpartners.aboutamazon.com

## Fee types the engine must REFUSE (UNAUDITABLE), and say so
A refusal must name the fee type, the reason and the table. Never skip silently.
15. EU oversize fulfilment (UK, CEP, DE, FR, IT, ES, NL, SE, PL, BE). Numbers are verified (126 rows, two extractors) but base-plus-per-kg bands start above 0 and the per-kg rounding is not stated by the card. UNAUDITABLE until schema 2.7 supports base-plus-step bands and rounding is sourced. | data/eu-oversize-and-selected-categories.json
16. EU selected-category parcel tables (card p8, p9, p14). Numbers verified; tier is chosen by UNIT weight and band by shipping weight, with base-per-first-100 g plus per-additional-100 g. Not loadable in schema 2.7. UNAUDITABLE. Remote Fulfilment UK-EU columns (p14) and p15 are not read. | same file
17. Any US FBA fulfilment fee for 2026 and Low-Price: no 2026 table was read from an Amazon-primary source. UNAUDITABLE for amount, see 'US gaps' in docs/research/us-fee-gaps.md. Classification (size tier) checks still work.
18. Referral fee: category is unknown to the engine (no category column in a settlement). Expected fee needs a seller-supplied SKU to category map; without it, the engine may only test whether the charged rate is a valid rate for some category. | */referral-fee

## Referral bands
19. Models: flat, marginal, threshold_whole_price (one rate on the whole price), threshold_bands_whole_price. Bands compare TOTAL price (item, shipping, gift wrap). The engine computes expected fee from the pack per order. A price-move guard is not a substitute. | */referral-fee | Rate Card Europe p28 to p30; US help table TG4BAWSY39Z98Z3

## Claims
20. Claim windows with conflicting sources are shown as every candidate with its source, never one deadline. | data/claim-checklists.json windowCandidates | per item
21. The settlement shipment-id is the customer shipment. It never satisfies an inbound or removal shipment ID. | data/claim-checklists.json | parse.js SETTLEMENT_COLUMNS

## EU claims (product-critical rules)
22. From 2026-12-10, FBM orders in UK, DE, FR, IT, ES with a prepaid return label (APRL): Amazon refunds the customer automatically when the return is lost in transit or refused at delivery. NEVER suggest a SAFE-T claim for such a return on or after that date. The only exception is loss by an Amazon-operated or Amazon-contracted carrier. Damaged, materially different or fraudulent returns: SAFE-T within 60 days still applies. | data/eu-claim-checklists.json safet DE changeOn2026-12-10 | DE staff post 2026-11-25 https://sellercentral.amazon.de/seller-forums/discussions/t/8f829e3d-093b-44a3-ae69-5ea9d23d6d55 (excerpt). Whether the same post applies to a return marked delivered on or before 2026-12-09 is not stated: show nothing for returns before that date.
23. Amazon.de, seller registered outside Germany (includes Spanish sellers): FBA fees use the seller's CERTIFIED package dimensions (EU measuring instruments directive, e.g. a tape measure). A wrong dimension is disputed by a re-measurement request. Certified measurement is correct evidence for Amazon.de only. | data/eu-claim-checklists.json fba-fee-weight-dimensions DE | DE staff post 2026-02-19 https://sellercentral.amazon.de/seller-forums/discussions/t/8ae20661-d863-463a-92af-a6e0ed1a2fc9
24. Claim windows that conflict are rendered as every candidate with marketplace, date, URL. Never pick one. Possibly expired only if past every candidate. | data/claim-windows-eu.json
25. For ES, never show the US checklist. Where the data says NOT_PUBLISHED_OR_NOT_FOUND, say so and name the route (a case in Seller Central). | data/eu-claim-checklists.json
