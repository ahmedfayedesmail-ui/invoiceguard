# C-BM benchmark harness: notes

Run (from `sfa/`):
```
node bench/make-set.mjs --seed 20261202 --out bench/out/shared      # shared set (100 clients, ES/DE/UK, 6 periods): inputs/ and truth/
node bench/make-t6.mjs ; node bench/make-t5.mjs --rows 350000 --out bench/out/t5-350k
for a in product excel excel-diligent checker; do node bench/run.mjs --arm $a; node bench/run-t6.mjs --arm $a; node bench/run-t7.mjs --arm $a; done
node bench/score/cli.mjs --results bench/out/results/product.json --results ... --out bench/out/scores.json ; node bench/report.mjs
node --test bench/test/*.test.js
```
Blindness: arms receive only `inputs/` paths; `run*.mjs` never open `truth/`. This is by convention in one process, not by sandboxing. For the held-out set the oracle author produces only `inputs/` (same layout, `manifest.json` schema as `make-set.mjs`) and keeps `truth/truth.json` (schema below); builders never see the truth file. `node bench/run.mjs --set <heldout>` and `node bench/score/cli.mjs --set <heldout> --truth <truth.json>` need no code change.
truth.json: `{setId, clients:{CID:{kind:'clean'|'decoy'|'issues', markets:[...], decoys:[{sku,market,currency,kind}], issues:[{id,class,market,currency,sku|null,firstDay,onsetPeriod,periods[],money,moneyByPeriod{period:money},rows:[{period,line}]}]}}}` with classes unit_fee_step, referral_rate, duplicate, unexplained_charge. Period index = 0-based file index; line = 1-based file line with header = 1.
Limits of the shared set: authored with the same generator family the product was developed against, so it is not independent of product assumptions; decoys are easy (a legitimate price band, a +0.05 fee step); no global or surcharge or dimension issues; one currency per market.
