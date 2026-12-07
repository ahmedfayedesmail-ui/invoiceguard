# US fee gaps: what was tried and what is still unverified

Accessed 2026-11-29. Read-only public research. Nothing here is shipped as active pack data.

## Status per item
| Item | Status | Why |
|---|---|---|
| US FBA fulfilment fee, 2026 per-size table | UNVERIFIED, UNAUDITABLE for amount | No Amazon-primary page with a dated 2026 table could be read. The 2026 change page (help G201411300) returned its text only in a search excerpt, with prose and no table. Excerpts of the fulfilment fee help page carry tables with no date, and an earlier read of them gave 2024 figures. |
| US Low-Price FBA, 2026 | UNVERIFIED for amounts, rule verified | Amazon help GJTAVU7P2W2VE8Q9: products priced under $10 get Low-Price rates, which are "$0.77 less than standard FBA rates". The page's Table 1 (small standard 2 oz or less $2.29, 2+ to 4 oz $2.38, ...) is undated in the excerpt, so it is not loaded. The under-$10 test uses the list or sale price the forum thread 3b2b8c4c discusses; which price is not settled. |
| US peak per-size rates 2026 | UNVERIFIED for per-size amounts | Staff post 2026-07-07 (https://sellercentral.amazon.com/seller-forums/discussions/t/3e31fbb7-04e0-4ed4-873e-f74b1052e2ff): peak 2026-10-15 to 2027-01-14 for FBA, Remote Fulfilment with FBA, MCF and Buy with Prime, "the same per unit increase over non-peak rates as last year, averaging $0.32 per unit", and the 3.5% surcharge applies on top. The per-size table was not read. A staff reply of 2026-06 in thread ce87be89 says peak rates are communicated separately. An average is not a rate: the engine cannot audit a peak charge. |
| US storage utilization surcharge | PARTIAL, existing pack us/storage-monthly plus event | Ends 2027-02-01 (merged into one age-based rate), see data/fee-change-events.json. Amounts and the exact utilization bands in force now were taken from the sources listed in the pack; second sources are in the pack verification block. |

## Facts that ARE sourced (use these)
- 2026 US changes took effect 2026-01-15; average +$0.08 per unit; no new fee types. Source: https://sellingpartners.aboutamazon.com/update-to-u-s-referral-and-fulfillment-by-amazon-fees-for-2026 (2025-10-15) and forum https://sellercentral.amazon.com/seller-forums/discussions/t/f3fa3211-820b-4e2e-a023-158a9cf55f99.
- Forum 53badbe4 (2026-02-08), quoting Amazon's change page: standard-size priced $10 to $50 +$0.08 average, small standard in that range +$0.25, below $10 +$0.05, above $50 +$0.31. Averages only.
- 3.5% surcharge on top of peak: same staff post 3e31fbb7.

## Engine effect
The engine may classify a US item's size tier from dimensions and weight (size-tier-definitions pack) but must NOT compute an expected US FBA fulfilment, Low-Price or peak fee amount. It must tell the seller that these US fees were not audited and why. The surcharge percentage check (3.5% of the fulfilment fee) is auditable only as a ratio of two charged lines.

## What would close it
The Fee and Economics Preview report (the seller's own file, columns expected-fulfillment-fee-per-unit and product-size-tier) is Amazon's own per-SKU 2026 figure. The engine can compare the charge to that file when the seller uploads it. That needs no table from us.
