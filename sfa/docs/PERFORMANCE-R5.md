# Round 5 performance measurement (SYNTHETIC data only, a measurement and not a pass)
Machine: Intel Xeon 6975P-C x1 core, 2 GB RAM, Node v22.23.5. Files from sfa/gen/generate.js (one file, periodDays = days, 5 fee-step, 1 referral, 1 duplicate, 1 global fault). 2M rows = the 1M file body repeated (generator itself is killed by 2 GB RAM at 2M).
No claim about real-world or browser speed.
Fixes (output byte-identical on 5 synthetic files x 4 runs each, golden-check OK, mutate --check OK): per-row Date math in the period check, per-row dictionary lookups (memo), repeated size passes and unused cross-file signatures in load.js.
