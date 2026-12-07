# Spec adjustments: W2 rules D1-D8 versus what was built

Everything here is a SYNTHETIC-data prototype. Starting spec: section 6.1 of the W2 opportunity ranking. Each line below is a place where the build differs from that spec, and why.

| Rule | W2 spec | As built | Reason |
|---|---|---|---|
| D1 | Modal unit fee changes by max(5%, 0.10), persists N orders or K days | Robust level segmentation: median level per run, minimum run of 3 lines, a window rule (at least 60% of lines near the new level and none near the old), spikes are not steps. Money is units x (new level - earlier level). | A modal rule breaks on mixed lines and one-off spikes. A spike-not-a-step test and a mutation check cover this. |
| D2 | Majority of active SKUs step the same day | At least 3 SKUs and at least 50% of active SKUs with the same percentage, sparse SKUs included. Output is informational: money is null, the extra amount is listed as extraMoney, claimable false. | Avoids calling a general schedule change a SKU error. Never a claim. |
| D3 | Dimensions on file vs declared; tier crossing only with a dated tier table | Compared with unit conversion (cm, mm, in, kg, g, lb, oz) and a plausibility refusal (sides over 300 cm, weight over 100 kg are not checked). No tier table is loaded, so D3 gives no money figure and no tier name. | No verified tier table. Wrong units must not produce a confident answer. |
| D3/D4 columns | Fee Preview column names from W2 | EU and US column variants are both read. `current-fee-category` is NOT an official attribute and is not used. `product-size-tier` is US-only. The expected fee column differs by store, and the column used is stated in each finding. | Official attribute list check, see SCHEMA-VERIFIED.md. |
| D4 | Charged vs preview for the same tier | Charged level (last D1 segment) vs Fee Preview expected fee per unit. Money is estimate-based and labelled so. Cross-border (EFN) fees are not compared. | The preview is an estimate that can be up to 72 hours old. |
| D5 | Rate steps, cross-check fee category from Fee Preview | Rate step with a price-band guard: if the median price moved more than 10% the change is listed as explained, not flagged. Rate decreases are listed, not flagged. There is no fee-category cross-check. | No referral rate column exists in the settlement file, so the rate is derived (commission / principal). No verified category column. |
| D6 | Surcharge recompute from a seller-entered rate | Runs only with a line pattern, a rate, a start date and a source. Cent rounding per line, base lines de-duplicated. The rate is never built in. | The 3.5% vs 4.1% conflict is unresolved. |
| D7 | Classify lines, trend against prior periods | Lists unclassified and unattributable lines only. No trend against prior periods, no money claim. Dictionary is unofficial. | Amazon publishes no amount-description value list. |
| D8 | Same order-id, description, amount repeated | Same as spec. Listing only. | Identical lines can be legitimate. |
| Claim window | Not in D1-D8 | Optional note, computed only from a window and an as-of date the seller types with a source. | 60 days vs 6 months vs 18 months is unverified. |
| Not built | M05 (DD+7), storage fee check (M10, v2), tier table, prior-snapshot diffing, Date Range report cross-check | Held back, listed in README. | Out of scope or unverifiable. |

## Round 2 additions
| Area | Change | Reason |
|---|---|---|
| All rules | Per-settlement reconciliation against the stated total. Findings from a file that does not add up are marked not reliable and left out of totals. | Truncated or partial files gave confident wrong money. |
| D1, D2, D4 | Fee reversals on the same order line are deducted. D1 keeps grossMoney. | Refunded fees must not be claimed. |
| D1 | Baseline under 10% of the new level: confidence "verify baseline first", not claimable. | A near-zero baseline can fake a large overcharge. |
| Parser | Exact duplicate lines removed only when the stated total confirms it. | Whole-row duplication from a bad merge doubled money. |
| D1 | Fee description rename disclosed. Series are not joined. | Joining would invent a link Amazon does not publish. |

## Round 3 additions
| Area | Change | Reason |
|---|---|---|
| D9 (new) | Tier crossing from a seller-loaded rule pack. Estimate only. Held without a valid pack. | G2 spec asks for dated, sourced tier tables with hold-on-expiry. No verified table exists, so none is built in. |
| Deadline | Per-finding date and days left from the seller's window, range 1 to 3650 days. | Window is unverified, so it is only ever a seller input. |
| Naming | G2 calls the dimension check "D2" and the global-versus-SKU split "D4". This build keeps D1-D9 numbering from the W2 file: dimensions are D3, global versus SKU is D2. | Avoids renumbering tests and evidence packs. Behaviour matches the G2 text. |
| Integrity | Reconciliation against stated totals plus unreadable-row counts and encoding checks. | The G2 spec asks for a sensitive file-integrity guard. |
