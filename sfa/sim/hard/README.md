# sfa/sim/hard: red team catalogue

SYNTHETIC. `node sim/hard/build.mjs` regenerates catalogue.json, catalogue-big.json (git-ignored), pairs.json and CATALOGUE.md (id, input, one-line expected outcome). `node sim/hard/run.mjs [regex]` runs every case through the product job path (bytes in, report out, plus the CSV export) and writes results.json (git-ignored) and RESULTS.md (each divergence with evidence). TRIAGE.md classifies the divergences. lib.mjs builds files from first principles and imports nothing from src/; exec.mjs and run.mjs call the product.
