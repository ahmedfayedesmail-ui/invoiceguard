# Rule alignment experiment

Baseline: d1ba099 archive, sha256 cdb948621069fa2cb3533c064143929991df0b99ffca5d69744044637d68f396.

- `before-above.json` / `after-above.json`: five samples, MIN_ABOVE 2 versus 3. Identical finding keys, counts, rules and sentences.
- `fx-above2.json` / `fx-above3.json`: thirteen peer fixtures. Ignore runtime (`ms`). Identical judged outputs: found 10, wrong size 0, missed 1, extras 0. Concentration and variant difference are not built, not scored as misses.
- `median-upper.json` / `median-mean.json`: baseline versus one-line arithmetic-median experiment. No sample findings gained or lost. Procure-to-pay printed multiple 6.9 to 7, accounts-payable 8.2 to 8.3. Other sentences unchanged.
- `median-upper-fx.json` / `median-mean-fx.json`: thirteen peer fixtures, results unchanged excluding runtime.
- `contracts.txt`: full named contract output, not a selected count. The final archive is rerun separately.

The baseline code chose the upper middle for even connection counts, while the step median averaged both middle values. The deliberate fix uses the arithmetic median in both places. FG-17 uses medians 1h, 2h, 6h, 18h: reference 4h, printed multiple 4.5. The former calculation prints 3, and fails the test.

FG-12 now exercises the purpose of each floor: body one below fails, slow group one below fails, both at the floor pass. Ratio gates remain exercised and the growing-group reference assertions remain intact.

RU-10 marks hidden populations and limits Not built. RU-11 asserts every population/limit per rule and exercises corresponding populations and limits. RU-12 checks every documented constant citation against its actual definition and value. RU-13 keeps unbuilt designs out of implemented rules and the shipped set.

No finding ranking change. No upstream process engine imported. No main merge, production action or customer data.
