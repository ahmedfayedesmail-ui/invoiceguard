# F1 financial-logic verification (round 6)

Level: **Financial Logic (synthetic)**. Synthetic data only. Not Commercial Readiness, not Real-world, no accuracy claim on real Amazon files.
Baseline commit measured: 27b288b (before) and the F1 branch head (after). Corpus: bench shared set, seed 20261202, 100 clients, 106 units, 119 findings (`node bench/make-set.mjs --seed 20261202 --out /tmp/shared`).

## Method
`tools/f1/oracle.mjs` parses the raw TSV itself (locale, dates, cents as integers, reversal pool, per-unit excess in exact 1e-4 units, half-up rounding). It imports nothing from `src/`. `tools/f1/run-corpus.mjs` runs the product and compares, per finding: money, grossMoney, reversalAmount, units, D5 money from cited rows, D7 net amount, D8 repeat amount, per-currency totals by state, and the generator truth ledger. `tools/f1/fuzz.mjs` does the same on random series. `tools/f1/mini.mjs` builds small files (JPY, KWD probes).

## Results on the shared set (before fixes, 27b288b)
- D1/D4 money, grossMoney, reversalAmount, units: 74/74 findings equal the oracle (base = the finding's own baselinePerUnit).
- D8 money (extraMoney): 15/15. D7 net amount: 14/14. Per-currency totals: all buckets equal.
- D5: 2/16 differ from the exact oracle by 0.01 (half-cent boundary summed in floats). Defect, fixed.
- Fuzz (300 series): 9 D1 figures 0.01 low on half-cent boundaries (same cause) and 69 formula texts that print the earlier level at 2 decimals while money uses the unrounded median (up to 0.11 off when reproduced from the printed numbers). Defects, fixed.

## Defects fixed (each has a red-first test in test/oracle/f1-financial-logic.test.js)
1. **Half-cent rounding** (`r2` in src/engine/shared.js): sums of cents rounded down at x.xx5 because of float error, and negatives rounded toward +inf. Now half away from zero on the decimal value.
2. **Printed baseline** (D1 formula): earlier per-unit level printed with up to 4 decimals when it is not exact at 2, so the printed figure reproduces the money.
3. **Partial refund netting** (`netExcess`): a credit equal to k whole per-unit fees now removes only the excess on those k units. Before, the whole credited fee (about one unit price) was removed from the line excess, so 1 of 2 units refunded removed 2 units of excess. Any other credit amount is deducted as before (documented rule kept). Full refunds give the same figure as before. Origin: oracle held-out report H004-C003 (26.40 vs 27.20); reproduced here by a hand-built case (5.00 before, 5.50 after).

## Not defects (classified)
- Shared-set D7 differences vs truth (4): the product groups lines with the same description into one finding; the sum equals the sum of the seeded lumps (checked row by row). Truth/matcher artefact.
- Shared-set D5 differences vs truth (12, up to 0.31 on 536): the generator computes the seeded excess against an exact 15% while the file commission is rounded to cents per line; the product uses the observed rate of the first baseline line, which is what the rows say. Oracle recomputation from the stated rate equals the product. Open design question (not changed): the baseline rate is one line, not a pooled rate over the baseline segment; a pooled rate would be less sensitive to cent noise. Would change golden; not done.
- 3-decimal currencies (KWD): ingest reads amounts to the cent, the file total check then fails and the file is held as unreliable. Held loudly, no wrong money asserted. Amazon has no 3-decimal marketplace; limitation only. JPY (0 decimals) totals in minor units are right (270 JPY = minor 270).
- The product emits no per-period money split. Per-period sums exist only in the office trend/compare layers, which sum finding minor units per period; not separately re-derived beyond the totals check.

## Not done
No real-file accuracy; per-period split of a single finding is not a product output; held-out set (oracle's) not re-run here.
