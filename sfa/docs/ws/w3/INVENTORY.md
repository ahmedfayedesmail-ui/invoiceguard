# W3 inventory: reference tables under src/rulepack/packs (handoff to the deadlines agent)

Author: integration lead. Facts below are read from the committed JSON only. Nothing here was re-fetched. No source hash is pinned for any of the 46 tables (no such field). Re-fetching and hash pinning must be done by an agent that did not author the tables.

Observed gaps:
- 0 of 46 tables carry a content hash of their source. A source that changes after publishedOn cannot be detected.
- validTo 2027-01-14 on the EU/UK tables is, per the files themselves, "our choice" (end of peak window), not a source end date. Charges after it have no table.
- us/claim-windows.json and us/referral-fee.json have no validFrom; us/claim-windows.json has no source URL.
- us/fuel-logistics-surcharge.json cites a forum post date as published; confirm there is an Amazon-owned source.
- One source document (the Europe rate card PDF) backs most EU/UK values; the files say no second source exists.
- selectPack (src/engine/pack-select.js) is wired to no rule: none of these tables changes any finding today.

| table | validFrom | validTo | published | #urls | checkedAt | caveat |
|---|---|---|---|---|---|---|
| de/aged-inventory-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| de/fba-fulfilment-low-price-cep.json | 2026-02-01 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| de/fba-fulfilment-low-price-deonly.json | 2026-02-01 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| de/fba-fulfilment-standard-cep-nonpeak.json | 2026-01-15 | 2026-10-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| de/fba-fulfilment-standard-cep-peak.json | 2026-10-15 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 2 | yes | no |
| de/fba-fulfilment-standard-deonly-nonpeak.json | 2026-01-15 | 2026-10-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| de/fba-fulfilment-standard-deonly-peak.json | 2026-10-15 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 2 | yes | no |
| de/fuel-logistics-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 3 | yes | no |
| de/referral-fee.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| de/storage-monthly.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| de/storage-utilisation-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| es/aged-inventory-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| es/fba-fulfilment-low-price.json | 2026-02-01 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| es/fba-fulfilment-standard.json | 2026-02-01 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| es/fuel-logistics-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 3 | yes | no |
| es/referral-fee.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| es/storage-monthly.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| es/storage-utilisation-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| fr/aged-inventory-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| fr/fba-fulfilment-low-price.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| fr/fba-fulfilment-standard.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| fr/fuel-logistics-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 3 | yes | no |
| fr/referral-fee.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| fr/storage-monthly.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| fr/storage-utilisation-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| it/aged-inventory-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| it/fba-fulfilment-low-price.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| it/fba-fulfilment-standard.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| it/fuel-logistics-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 3 | yes | no |
| it/referral-fee.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| it/storage-monthly.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| it/storage-utilisation-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| uk/aged-inventory-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| uk/fba-fulfilment-low-price.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| uk/fba-fulfilment-standard-uk-nonpeak.json | 2026-01-15 | 2026-10-14 | 2026-10-14 (PDF creation date 2026-10-15 | 1 | yes | no |
| uk/fba-fulfilment-standard-uk-peak.json | 2026-10-15 | 2027-01-14 | 2026-10-14 (PDF creation date 2026-10-15 | 2 | yes | no |
| uk/fuel-logistics-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 3 | yes | no |
| uk/referral-fee.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| uk/storage-monthly.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| uk/storage-utilisation-surcharge.json | 2026-11-02 | 2027-01-14 | 2026-10-14 (PDF created 2026-10-15; card | 1 | yes | no |
| us/aged-inventory-surcharge-partial.json | 2026-01-15 | None | 2025-10-15 (letter) | 3 | yes | no |
| us/claim-windows.json | None | None | None | 0 | NO | no |
| us/fuel-logistics-surcharge.json | 2026-04-17 | None | 2026-04-02 (forum post date per search i | 4 | yes | no |
| us/referral-fee.json | None | 2027-01-14 | None | 2 | yes | no |
| us/size-tier-definitions.json | 2026-01-15 | None | help pages undated; rate card page dated | 3 | yes | no |
| us/storage-monthly.json | 2026-01-01 | None | 2026-10-15 (card name) | 4 | yes | no |

## Distinct source URLs (18)

- https://m.media-amazon.com/images/G/02/sell/images/261014-FBA-Rate-Card-EN.pdf (used by 40 tables)
- https://sell.amazon.com/pricing (used by 1 tables)
- https://sell.amazon.com/supply-chain (used by 1 tables)
- https://sellercentral.amazon.co.uk/seller-forums/discussions/t/7273b612-67c1-44db-bfba-24eb6f3a46d9 (used by 5 tables)
- https://sellercentral.amazon.co.uk/seller-forums/discussions/t/cb3452e9-3803-435b-bfc2-e3b6a10a9e42 (used by 5 tables)
- https://sellercentral.amazon.co.uk/seller-forums/discussions/t/d8c34b0b-86ed-4aec-9b0a-8be6eabb8fb0 (used by 3 tables)
- https://sellercentral.amazon.com/help/hub/reference/external/201105770 (used by 1 tables)
- https://sellercentral.amazon.com/help/hub/reference/external/202086720?locale=en-US (used by 1 tables)
- https://sellercentral.amazon.com/help/hub/reference/external/G201411300?mons_sel_locale=zh_CN (used by 1 tables)
- https://sellercentral.amazon.com/help/hub/reference/external/GEVWP48HPBLEFJEY?locale=en-US (used by 1 tables)
- https://sellercentral.amazon.com/help/hub/reference/external/TG4BAWSY39Z98Z3?locale=en-US (used by 1 tables)
- https://sellercentral.amazon.com/seller-forums/discussions/t/3e31fbb7-04e0-4ed4-873e-f74b1052e2ff (used by 1 tables)
- https://sellercentral.amazon.com/seller-forums/discussions/t/7cbc0233-ee5b-4359-978a-dee7cad5c6f4 (used by 1 tables)
- https://sellercentral.amazon.com/seller-forums/discussions/t/85f60e98-f93c-48fe-bee7-07917616f827 (used by 1 tables)
- https://sellercentral.amazon.com/seller-forums/discussions/t/f3fa3211-820b-4e2e-a023-158a9cf55f99 (used by 1 tables)
- https://sellingpartners.aboutamazon.com/update-to-us-referral-and-fulfillment-by-amazon-fees-for-2027 (used by 1 tables)
- https://supplychain.amazon.com/docs/2026-peak-card (used by 3 tables)
- https://supplychain.amazon.com/docs/peak-rate-card (used by 1 tables)
